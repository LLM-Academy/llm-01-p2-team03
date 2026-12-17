// 특식 탭용 로컬 API (2026-12-17). 저장된 레시피 읽기(GET)와 영양사 승인·반려 기록(POST).
// 파일 이름은 아래 목록에서만 고른다. 화면에서 받은 경로로 파일을 열지 않는다. 유료 호출 없음.
// 기록 형식은 scripts/approve-special.mts와 같다: data/special-runs/approvals.jsonl 에 한 줄씩 뒤에 붙인다.
import { appendFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const RUNS = ["2026-12-16T05-56-10.json"] as const;
const dir = () => join(process.cwd(), "data", "special-runs");
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

function loadRun(file: string): Any { return JSON.parse(readFileSync(join(dir(), file), "utf-8")); }
function approvals(): Any[] {
  const p = join(dir(), "approvals.jsonl");
  if (!existsSync(p)) return [];
  return readFileSync(p, "utf-8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

export async function GET() {
  const out = RUNS.map((file) => {
    const run = loadRun(file);
    return {
      run: file,
      candidates: run.candidates.map((c: Any, i: number) => ({
        no: i + 1,
        dishName: c.candidate?.dishName,
        cookType: c.candidate?.cookType,
        baseRecipe: c.candidate?.baseRecipe,
        sources: c.candidate?.sources ?? [],
        regular: c.candidate?.regular ?? [],
        lowSugar: c.candidate?.lowSugar ?? [],
        steps: c.candidate?.stepTargets ?? [],
        result: c.result ? { pass: c.result.pass, checks: c.result.checks, needsReview: c.result.needsReview, swaps: c.result.swaps, regular: c.result.regular, lowSugar: c.result.lowSugar } : null,
      })),
    };
  });
  const all = approvals().filter((a) => RUNS.includes(a.run));
  return Response.json({ runs: out, approvals: all });
}

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Any;
  const file = RUNS.find((f) => f === b.run);
  const no = Number(b.no);
  const decision = b.decision === "승인" ? "승인" : b.decision === "반려" ? "반려" : null;
  if (!file || !Number.isInteger(no) || !decision) return Response.json({ error: "실행 파일·후보 번호·결정(승인/반려)이 필요합니다." }, { status: 400 });
  const cookable = decision === "승인" && b.cookableChecked === true;
  if (decision === "승인" && !cookable) return Response.json({ error: "승인하려면 급식 주방에서 만들 수 있는지 확인(조리 가능 확인)이 필요합니다." }, { status: 400 });
  const run = loadRun(file);
  const c = run.candidates[no - 1];
  if (!c?.candidate || !c.result) return Response.json({ error: `후보 ${no}번이 없거나 레시피가 없습니다.` }, { status: 400 });
  if (decision === "승인" && !c.result.pass) return Response.json({ error: "코드 검사를 통과하지 못한 후보는 승인할 수 없습니다." }, { status: 400 });
  const memo = String(b.memo ?? "").slice(0, 300);
  const rec = { at: new Date().toISOString(), run: file, no, dishName: c.candidate.dishName, decision, cookableChecked: cookable, needsReview: c.result.needsReview ?? null, memo, checkPass: c.result.pass, via: "화면" };
  appendFileSync(join(dir(), "approvals.jsonl"), JSON.stringify(rec) + "\n", "utf-8");
  return Response.json({ ok: true, rec });
}
