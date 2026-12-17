// 특식 레시피 에이전트를 화면 없이 한 번 돌린다 (2026-12-15).
//   실제 키:  node --env-file=.env.local scripts/run-special.mts
//   모의:     MOCK_LLM=1 node scripts/run-special.mts      (클로드를 부르지 않고 흐름만 확인)
//   저장된 음식으로(웹 검색 0회): FOODS_FROM="2026-12-16T05-10-18:닭강정,2026-12-16T05-10-18:간장찜닭" 을 앞에 붙인다
// 결과: data/special-runs/<시각>.json (원자료) + <시각>.md (사람이 읽는 문서)
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ClaudeSpecial, estimateCostUsd, runSpecial, toMarkdown, verdict, type RunResult, type SpecialLLM, type Usage } from "../lib/special/agent.ts";
import type { TrendRun } from "../lib/special/trends.ts";
import { loadCatalog } from "../lib/special/catalog.ts";
import { mockSpecial } from "../lib/special/mock.ts";

const cat = loadCatalog();
// 급식소 기구 (data/kitchen.json). 비워 두면 기구 크기별 계산과 25~50인분 범위로 보여 준다
const k = JSON.parse(readFileSync(join(process.cwd(), "data", "kitchen.json"), "utf-8")) as Record<string, number | null>;
const kitchen = { fryerOilL: k["튀김기 기름 (L)"], stirFryKg: k["볶음솥 1회 양 (kg)"] };
const mock = process.env.MOCK_LLM === "1";
const llm: SpecialLLM = mock ? mockSpecial() : new ClaudeSpecial(cat.cookTypes);
const dir = join(process.cwd(), "data", "special-runs");
mkdirSync(dir, { recursive: true });

// 지난 실행이 찾은 음식과 출처를 그대로 써서 레시피만 다시 쓴다. 검색 요청을 보내지 않는다
if (process.env.FOODS_FROM) {
  const picked = process.env.FOODS_FROM.split(",").map((x) => {
    const [file, name] = x.trim().split(":");
    const old = JSON.parse(readFileSync(join(dir, `${file}.json`), "utf-8")) as RunResult;
    const food = old.candidates.find((c) => c.food.name === name)?.food;
    if (!food) throw new Error(`${file} 에 ${name} 없음`);
    return { food, hits: old.hits };
  });
  llm.searchTrends = async () => ({ foods: picked.map((p) => p.food), hits: [...new Map(picked.flatMap((p) => p.hits).map((h) => [h.url, h])).values()], queries: [] });
}

// 정한 음식으로 조리 틀을 시험한다(웹 검색 0회, 유행 출처 없음): FOODS_FILE=음식목록.json  [{"name","keywords"}]
let maxFoods = 3;
if (process.env.FOODS_FILE) {
  const foods = (JSON.parse(readFileSync(process.env.FOODS_FILE, "utf-8")) as { name: string; keywords: string[] }[]).map((f) => ({ ...f, reason: "조리 틀 시험용으로 정한 음식", feature: "", sources: [] }));
  maxFoods = foods.length;
  llm.searchTrends = async () => ({ foods, hits: [], queries: [] });
}

// 유행 찾기 결과에서 "유행"이고 급식에 맞는 음식만 쓴다(웹 검색 0회): TRENDS_FROM=<data/trend-runs 의 시각>
if (process.env.TRENDS_FROM) {
  const t = JSON.parse(readFileSync(join(process.cwd(), "data", "trend-runs", `${process.env.TRENDS_FROM}.json`), "utf-8")) as TrendRun;
  const ok = t.results.filter((r) => r.judged?.verdict === "유행" && r.report?.fit.ok);
  if (!ok.length) {
    console.log("급식에 맞는 유행 음식이 없어 레시피를 쓰지 않습니다. 유행 결과 문서를 보세요.");
    process.exit(0);
  }
  const hits = ok.flatMap((r) => r.raw?.hits ?? []);
  const title = (url: string) => hits.find((h) => h.url === url)?.title ?? url;
  const foods = ok.map((r) => {
    const good = r.judged!.checked.filter((e) => e.ok);
    return { name: r.name, keywords: r.report!.keywords, reason: good.map((e) => e.quote).join(" "), feature: r.report!.feature, sources: [...new Set(good.map((e) => e.url))].map((url) => ({ url, title: title(url) })) };
  });
  maxFoods = foods.length;
  llm.searchTrends = async () => ({ foods, hits, queries: [] });
}

// 실제 키 실행은 성공·실패 모두 비용기록.csv 에 한 줄씩 쌓는다 (요금표 기준 추정값. 청구서 확인 아님)
function logCost(file: string, outcome: string, u: Usage): void {
  if (mock) return;
  const log = join(dir, "비용기록.csv");
  if (!existsSync(log)) writeFileSync(log, "\uFEFF파일,결과,호출,입력토큰,출력토큰,캐시쓰기,캐시읽기,웹검색,추정달러\n", "utf-8");
  appendFileSync(log, [file, outcome, u.calls, u.inputTokens, u.outputTokens, u.cacheWriteTokens, u.cacheReadTokens, u.webSearches, estimateCostUsd(u).toFixed(3)].join(",") + "\n", "utf-8");
}
const run = await runSpecial(llm, cat, undefined, undefined, maxFoods).catch((e: Error & { raw?: unknown; usage?: unknown }) => {
  // 안 된 실행도 지우지 않고 남긴다
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  writeFileSync(join(dir, `${stamp}-failed.json`), JSON.stringify({ error: e.message, usage: e.usage ?? llm.usage(), raw: e.raw ?? null }, null, 2), "utf-8");
  logCost(`${stamp}-failed.json`, "실패", (e.usage as Usage | undefined) ?? llm.usage());
  console.error(`실패: ${e.message}\n저장: data/special-runs/${stamp}-failed.json`);
  process.exit(1);
});
const stamp = run.startedAt.replace(/[:.]/g, "-").slice(0, 19) + (mock ? "-mock" : "");
writeFileSync(join(dir, `${stamp}.json`), JSON.stringify(run, null, 2), "utf-8");
writeFileSync(join(dir, `${stamp}.md`), toMarkdown(run, kitchen), "utf-8");
logCost(`${stamp}.json`, `후보 ${run.candidates.length}건 중 ${run.passed}건 통과·완료 기준 ${run.meetsGoal ? "충족" : "미충족"}`, run.usage);
console.log(`저장: data/special-runs/${stamp}.md`);
console.log(`후보 ${run.candidates.length}건 · 통과 ${run.passed}건 · 완료 기준 ${run.meetsGoal ? "충족" : "미충족"} · ${run.seconds}초 · 검색 ${run.usage.webSearches}회 · 추정 ${estimateCostUsd(run.usage).toFixed(3)}달러`);
for (const c of run.candidates) {
  console.log(`- ${c.candidate?.dishName ?? c.food.name}: ${c.error ? `작성 실패 (${c.error})` : verdict(c)}${c.firstTry ? " (1회 다시 씀)" : ""}`);
  for (const k of c.result?.checks ?? []) if (k.status !== "통과") console.log(`    ${k.status} · ${k.label}: ${k.detail}`);
}
