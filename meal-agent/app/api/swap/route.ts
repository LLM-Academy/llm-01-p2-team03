import type { AgentResult } from "@/lib/agent";
import { loadFoodDb } from "@/lib/foods";
import { buildReport } from "@/lib/report";
import { applySwap, swapOptions } from "@/lib/swap";
import { DAYS, type Day } from "@/lib/types";
import { parseExcluded } from "@/lib/exclude";

export const runtime = "nodejs";

/**
 * 영양사가 표시한 메뉴 바꾸기.
 * { result, day, fromId }        → { options }  같은 역할 후보를 문제 적은 순으로
 * { result, day, fromId, toId }  → { result, report }  바꾼 뒤 다시 검증한 결과
 */
export async function POST(req: Request) {
  try {
    const b = await req.json();
    const r0 = b.result as AgentResult;
    // 식단을 만든 뒤에 뺀 메뉴도 후보에서 빠지도록 화면의 최신 목록을 쓴다
    const r: AgentResult = r0 && b.excluded ? { ...r0, input: { ...r0.input, excluded: parseExcluded(b.excluded) } } : r0;
    const day = b.day as Day;
    if (!r?.days || !DAYS.includes(day) || typeof b.fromId !== "string") return Response.json({ error: "입력 형식이 잘못됐습니다." }, { status: 400 });
    const foods = loadFoodDb().foods;
    if (typeof b.toId === "string") {
      const result = applySwap(r, foods, day, b.fromId, b.toId);
      return Response.json({ result, report: buildReport(result) });
    }
    return Response.json({ options: swapOptions(r, foods, day, b.fromId) });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}
