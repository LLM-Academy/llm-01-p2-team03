// 영양사의 승인·반려를 기록한다 (2026-12-15). 화면이 생기기 전까지 쓰는 명령.
//   node scripts/approve-special.mts <실행 파일 이름(.json)> <후보 번호 1~3> 승인 조리확인 ["메모"]
//   node scripts/approve-special.mts <실행 파일 이름(.json)> <후보 번호 1~3> 반려 ["메모"]
// 승인하려면 "조리확인"을 꼭 적는다: 이 급식 주방에서 실제로 만들 수 있는지 사람이 확인했다는 뜻이다 (코드는 조리 가능 여부를 판단하지 못한다).
// 기록: data/special-runs/approvals.jsonl (한 줄에 하나, 지우지 않고 뒤에 붙인다)
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { RunResult } from "../lib/special/agent.ts";

const [file, no, decision, ...rest] = process.argv.slice(2);
const cookable = decision === "승인" && rest[0] === "조리확인";
const memo = (cookable ? rest[1] : rest[0]) ?? "";
if (!file || !no || (decision !== "승인" && decision !== "반려")) {
  console.error('사용법: node scripts/approve-special.mts <실행 파일.json> <후보 번호> 승인 조리확인 ["메모"]  또는  ... 반려 ["메모"]');
  process.exit(1);
}
if (decision === "승인" && !cookable) {
  console.error('승인하려면 급식 주방에서 만들 수 있는지 확인한 뒤 "조리확인"을 적어야 합니다: ... 승인 조리확인 ["메모"]');
  process.exit(1);
}
const dir = join(process.cwd(), "data", "special-runs");
const run = JSON.parse(readFileSync(join(dir, file), "utf-8")) as RunResult;
const c = run.candidates[Number(no) - 1];
if (!c?.candidate || !c.result) {
  console.error(`후보 ${no}번이 없거나 레시피가 없습니다.`);
  process.exit(1);
}
if (decision === "승인" && !c.result.pass) {
  console.error("코드 검사를 통과하지 못한 후보는 승인할 수 없습니다.");
  process.exit(1);
}
const rec = { at: new Date().toISOString(), run: file, no: Number(no), dishName: c.candidate.dishName, decision, cookableChecked: cookable, needsReview: c.result.needsReview ?? null, memo, checkPass: c.result.pass };
appendFileSync(join(dir, "approvals.jsonl"), JSON.stringify(rec) + "\n", "utf-8");
console.log(`기록함: ${rec.dishName} · ${decision}${memo ? ` · ${memo}` : ""}`);
