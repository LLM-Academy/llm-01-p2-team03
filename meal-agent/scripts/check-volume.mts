// 정답표의 음식을 네이버 검색량만으로 판정해 견준다 (클로드 호출 없음. 음식마다 네이버 조회 1건).
//   node --env-file=.env.local scripts/check-volume.mts [보류]
// 받은 값은 data/trend-runs/volume-<시각>.json 에 남겨 다시 조회하지 않고 기준을 맞춰 볼 수 있게 한다.
import { readFileSync, writeFileSync } from "node:fs";
import { judgeVolume, naverVolume, type Point } from "../lib/special/trends.ts";
const today = new Date();
const all = JSON.parse(readFileSync("data/trend_answer_key.json", "utf-8")) as { 정답: { 음식: string; 정답: string }[]; 보류: { 음식: string }[] };
const key = process.argv[2] === "보류" ? all.보류.flatMap((x) => x.음식.split(", ").map((음식) => ({ 음식, 정답: "보류" }))) : all.정답;
const out: { name: string; want: string; points?: Point[]; state?: string; detail?: string; error?: string }[] = [];
for (const k of key) {
  try {
    const points = await naverVolume([k.음식], today);
    if (!points) throw new Error("키가 없습니다.");
    out.push({ name: k.음식, want: k.정답, points, ...judgeVolume(points, today) });
  } catch (e) {
    out.push({ name: k.음식, want: k.정답, error: e instanceof Error ? e.message : String(e) });
    break; // 같은 까닭으로 또 실패할 조회는 하지 않는다
  }
}
const file = `data/trend-runs/volume-${today.toISOString().replace(/[:.]/g, "-").slice(0, 19)}.json`;
writeFileSync(file, JSON.stringify({ today: today.toISOString(), results: out }, null, 1), "utf-8");
for (const r of out) console.log(`${r.name} | 정답 ${r.want} | ${r.state ?? "실패"} | ${r.detail ?? r.error} | 값 ${r.points?.length ?? 0}개, 마지막 ${r.points?.at(-1)?.period ?? "-"}`);
console.log(file);
