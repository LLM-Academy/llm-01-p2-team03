// 저장된 유행 결과를 지금의 판정 코드로 다시 판정해 정답표와 견준다 (무료. 파일을 고치지 않는다).
//   node scripts/rejudge-trends.mts <data/trend-runs 의 시각> [저장된 검색량 파일 이름]
// 검색량 파일을 주면 저장된 값을 함께 본다. 네이버를 다시 조회하지 않는다.
import { readFileSync } from "node:fs";
import { judge, judgeVolume, type Point, type TrendRun } from "../lib/special/trends.ts";
const run = JSON.parse(readFileSync(`data/trend-runs/${process.argv[2]}.json`, "utf-8")) as TrendRun;
const key = new Map((JSON.parse(readFileSync("data/trend_answer_key.json", "utf-8")) as { 정답: { 음식: string; 정답: string }[] }).정답.map((x) => [x.음식, x.정답]));
const saved = process.argv[3] ? (JSON.parse(readFileSync(`data/trend-runs/${process.argv[3]}.json`, "utf-8")) as { today: string; results: { name: string; points?: Point[] }[] }) : null;
let ok = 0;
let total = 0;
for (const r of run.results) {
  const names = [r.name, ...(run.found.find((f) => f.name === r.name)?.aliases ?? [])];
  const points = saved?.results.find((x) => names.includes(x.name))?.points;
  const volume = points ? judgeVolume(points, new Date(saved!.today)) : r.volume;
  const judged = r.report && r.raw ? judge(r.report, r.raw.pages, r.raw.hits, new Date(run.startedAt), volume, names) : null;
  const now = judged?.verdict ?? "실패";
  const want = names.map((n) => key.get(n)).find(Boolean);
  if (want) total++;
  if (want === now) ok++;
  console.log(`${r.name}: 그때 ${r.judged?.verdict ?? "실패"} → 지금 ${now} · 정답 ${want ?? "보류"}${want ? (want === now ? " (맞음)" : " (틀림)") : ""}`);
  console.log(`   근거: ${judged?.basis.join(", ") || "없음"}`);
  for (const x of judged?.reasons ?? []) console.log(`   ${x}`);
  for (const e of judged?.checked ?? []) if (e.why) console.log(`   (${e.why}) ${e.quote.slice(0, 60)}`);
}
console.log(`맞음 ${ok} / ${total}`);
