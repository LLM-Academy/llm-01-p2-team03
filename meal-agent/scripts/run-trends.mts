// 유행 음식을 찾거나 구분한다 (2026-12-16, 실패노트 75번). 레시피는 쓰지 않는다.
//   찾기:     node --env-file=.env.local scripts/run-trends.mts
//   구분하기: TREND_NAMES="음식1,음식2" node --env-file=.env.local scripts/run-trends.mts
// 결과: data/trend-runs/<시각>.json, .md   찾은 것으로 레시피 쓰기: TRENDS_FROM=<시각> scripts/run-special.mts
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { estimateCostUsd } from "../lib/special/agent.ts";
import { ClaudeTrends, runTrends, trendMarkdown } from "../lib/special/trends.ts";

const dir = join(process.cwd(), "data", "trend-runs");
mkdirSync(dir, { recursive: true });
const llm = new ClaudeTrends();
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const log = (outcome: string) => {
  const f = join(dir, "비용기록.csv");
  const u = llm.usage();
  if (!existsSync(f)) writeFileSync(f, "\uFEFF파일,결과,호출,입력토큰,출력토큰,웹검색,추정달러\n", "utf-8");
  appendFileSync(f, [stamp, outcome, u.calls, u.inputTokens, u.outputTokens, u.webSearches, estimateCostUsd(u).toFixed(3)].join(",") + "\n", "utf-8");
};
const names = process.env.TREND_NAMES?.split(",").map((x) => x.trim()).filter(Boolean);
try {
  const run = await runTrends(llm, new Date(), names);
  writeFileSync(join(dir, `${stamp}.json`), JSON.stringify(run, null, 2), "utf-8");
  writeFileSync(join(dir, `${stamp}.md`), trendMarkdown(run), "utf-8");
  log(`${run.mode} ${run.results.length}가지 중 유행 ${run.results.filter((r) => r.judged?.verdict === "유행").length}`);
  for (const r of run.results) console.log(`${r.name}: ${r.judged?.verdict ?? `실패 ${r.error}`}`);
  console.log(`저장: data/trend-runs/${stamp}.md · 추정 ${estimateCostUsd(run.usage).toFixed(3)}달러`);
} catch (e) {
  writeFileSync(join(dir, `${stamp}-failed.json`), JSON.stringify({ error: String(e), raw: (e as { raw?: unknown }).raw ?? null, usage: llm.usage() }, null, 2), "utf-8");
  log("실패");
  console.error(`실패: ${e}`);
  process.exit(1);
}
