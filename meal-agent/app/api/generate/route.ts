import { runAgent } from "@/lib/agent";
import { ClaudeComposer, type Composer } from "@/lib/compose";
import { loadFoodDb } from "@/lib/foods";
import { MockComposer } from "@/lib/mockCompose";
import { buildReport } from "@/lib/report";
import type { ConfirmedWeek, GenerateInput, MenuRules } from "@/lib/types";
import { DEFAULT_RULES } from "@/lib/types";
import Anthropic from "@anthropic-ai/sdk";
import { parseExcluded } from "@/lib/exclude";

/** 화면에서 온 식단 규칙. 이상한 값은 기본값으로 */
function parseRules(x: unknown): MenuRules {
  const r = (x ?? {}) as Partial<MenuRules>;
  const n = Number(r.repeatDays);
  return {
    repeatDays: Number.isInteger(n) && n >= 1 && n <= 10 ? n : DEFAULT_RULES.repeatDays,
    protein: r.protein === "animal" || r.protein === "plant" || r.protein === "off" ? r.protein : DEFAULT_RULES.protein,
  };
}

export const runtime = "nodejs";
export const maxDuration = 300;

/** 진행 단계와 결과를 줄 단위 JSON(NDJSON)으로 흘려보낸다 */
export async function POST(req: Request) {
  let input: GenerateInput;
  try {
    const b = await req.json();
    input = {
      male: Number(b.male), female: Number(b.female), mealRatio: Number(b.mealRatio ?? 0.5),
      ageGroup: b.ageGroup, overrides: b.overrides ?? {},
      rules: parseRules(b.rules),
      history: Array.isArray(b.history) ? (b.history as ConfirmedWeek[]).slice(0, 4) : [],
      excluded: parseExcluded(b.excluded),
    };
  } catch {
    return Response.json({ error: "입력 형식이 잘못됐습니다." }, { status: 400 });
  }

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: unknown) => controller.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      try {
        const all = loadFoodDb();
        const ex = new Set(input.excluded);
        const db = { ...all, foods: all.foods.filter((f) => !ex.has(f.id)) };
        const composer: Composer = process.env.MOCK_LLM === "1" ? new MockComposer(Date.now() & 0xffff) : new ClaudeComposer();
        const result = await runAgent(input, db, composer, { onEvent: (e) => send(e) });
        send({ type: "result", result, report: buildReport(result) });
      } catch (err) {
        let message = err instanceof Error ? err.message : String(err);
        if (err instanceof Anthropic.AuthenticationError) message = "Claude API 인증에 실패했습니다. .env.local 의 ANTHROPIC_API_KEY 를 확인하세요.";
        else if (err instanceof Anthropic.RateLimitError) message = "Claude API 사용량 제한에 걸렸습니다. 잠시 뒤 다시 시도하세요.";
        else if (err instanceof Anthropic.APIError) message = `Claude API 오류 (${err.status}): ${err.message}`;
        send({ type: "error", message });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
