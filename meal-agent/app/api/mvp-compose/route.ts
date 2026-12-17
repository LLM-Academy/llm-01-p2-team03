// 동료 화면(public/mvp)용 식단 조합: 클로드가 한 주(한 끼니) 식단을 고른다 (2026-12-17).
// 코드가 추린 후보·기준·규칙·고정 칸을 화면에서 받고, 클로드는 후보 이름 안에서만 고른다. 판정과 보정은 화면의 코드가 한다.
// 모의 모드(MOCK_LLM=1)에서는 클로드를 부르지 않고 {mock:true}를 돌려준다(화면이 코드 조합을 씀). 키는 서버에만 있다.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const runtime = "nodejs";
export const maxDuration = 300;
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const SLOT = ["밥", "국", "주찬", "부찬1", "부찬2", "김치"] as const;
const Out = z.object({
  days: z.array(z.object({
    day: z.string().describe("요일 한 글자 (월~일)"),
    menu: z.array(z.string()).describe("6칸: 밥, 국, 주찬, 부찬1, 부찬2, 김치 순서의 메뉴 이름. 쓰지 않는 칸은 —"),
    note: z.string().describe("이 날 구성 의도 한 문장. 숫자를 쓰지 않는다"),
  })),
});

const SYSTEM = `너는 대전 지역 위탁급식 구내식당 영양사를 돕는 식단 조합 담당이다. 성인 직장인의 한 주 급식을 짠다.
반드시 지킬 것
- 메뉴는 주어진 후보 목록의 이름만 그대로 쓴다. 새 음식을 만들거나 이름을 바꾸지 않는다. 각 칸은 그 칸 역할의 후보에서 고른다.
- '고정 칸'에 적힌 메뉴는 그대로 둔다(특식·영양사가 잠근 칸). 쓰지 않는 칸은 — 로 둔다.
- 밥·국·주찬·부찬은 반복 금지 기간 안에 다시 쓰지 않는다(앞 주 포함). 공기밥·밥·흰밥은 이름만 다른 같은 흰밥으로 본다. 같은 주 안에서도 같은 밥·국·주찬·부찬·김치를 되풀이하지 않는다.
- 한 끼 안에서 주재료가 겹치는 반찬을 두지 않는다(후보의 주재료 칸을 본다). 단백질 규칙을 지킨다.
- 영양 판정은 그 주 급식일의 평균(5일 평균)으로 한다. 평균이 기준 안에 들게 날마다 균형을 맞춘다. 하루 식재료비는 한도를 넘지 않는다.
- 나트륨은 판정하지 않지만, 같은 조건이면 나트륨이 낮은 쪽을 고른다.
- 구내식당 한 끼로 어색한 조합(국물 요리 둘, 튀김만 셋 등)을 피한다. 메뉴끼리 맛이 어울리게 한다.
- 최종 판정은 코드가 따로 한다. note에는 숫자를 쓰지 않는다.`;

function prompt(b: Any): string {
  const t = b.T, r = (x: number, d = 1) => Math.round(x * 10 ** d) / 10 ** d;
  const lines: string[] = [];
  lines.push(`## 끼니·요일\n${b.mealKo}, 급식일: ${b.days.join(", ")}. 칸: ${b.use.map((s: number) => SLOT[s]).join(", ")}`);
  lines.push(`## 5일 평균 기준 (한 끼)\n- 열량 ${r(t.kcalLo, 0)}~${r(t.kcalHi, 0)} kcal\n- 당류 에너지 비율 ${t.sugarPct}% 이하\n- 식이섬유 ${r(t.fiber)} g 이상\n- 탄수화물 ${t.carb[0]}~${t.carb[1]}%, 단백질 ${t.prot[0]}~${t.prot[1]}%, 지방 ${t.fat[0]}~${t.fat[1]}% (에너지 비율), 포화지방 ${t.sat}% 미만\n- 평균필요량 이상: 비타민A ${r(t.ear.va, 0)} μg, 티아민 ${r(t.ear.b1, 2)} mg, 리보플라빈 ${r(t.ear.b2, 2)} mg, 비타민C ${r(t.ear.vc, 0)} mg, 칼슘 ${r(t.ear.ca, 0)} mg, 철 ${r(t.ear.fe)} mg\n- 하루 1인 식재료비 ${r(t.cost, 0)}원 이하`);
  lines.push(`## 규칙\n- 반복 금지 ${b.rep}일 (급식일 기준)\n- 단백질: ${b.protText}`);
  if (b.past?.length) lines.push(`## 앞 주 마지막 급식일들 (가까운 날부터)\n${b.past.map((p: string[]) => "- " + p.filter((x) => x !== "—").join(", ")).join("\n")}`);
  if (Object.keys(b.fixed || {}).length) lines.push(`## 고정 칸 (그대로 둘 것)\n${Object.entries(b.fixed).map(([k, v]) => { const [d, s] = k.split("-").map(Number); return `- ${b.dayName[d]} ${SLOT[s]}: ${v}`; }).join("\n")}`);
  if (b.avoid?.length) lines.push(`## 특식 날에 피할 메뉴 (지난 특식 날 곁들임)\n${b.avoid.join(", ")}`);
  if (b.prefer?.length) lines.push(`## 자주 넣고 싶은 메뉴\n${b.prefer.join(", ")}`);
  lines.push(`## 후보 목록 (1인분)\n이름|역할|주재료|열량|나트륨mg|당류g|탄수g|식이섬유g|단백질g|지방g|포화지방g|비A|티아민|리보|비C|칼슘|철|원가원\n${b.cand.map((c: Any[]) => c.join("|")).join("\n")}`);
  if (b.revise && Array.isArray(b.revise.prev)) {
    // 다시 짜기(2회차): 코드가 판정한 문제를 알려 주고 고치게 한다
    lines.push(`## 직전에 네가 짠 식단\n${b.revise.prev.map((d: Any) => `- ${d.day}: ${(d.menu || []).join(", ")}`).join("\n")}`);
    lines.push(`## 코드가 우리 기준으로 판정한 문제\n${(b.revise.issues || []).map((x: string) => "- " + x).join("\n")}`);
    if (b.revise.avg) lines.push(`## 직전 식단의 5일 평균 (한 끼)\n${b.revise.avg}`);
    if (b.revise.days) lines.push(`## 직전 식단의 요일별 값\n${b.revise.days}`);
    lines.push(`## 할 일\n위 문제를 모두 고친 한 주 식단을 다시 짜라. 문제와 관계없는 요일·칸은 되도록 그대로 두고, 고친 요일의 note는 새 구성에 맞게 쓴다. 모든 칸은 그 칸 역할의 후보 이름만 쓰고, 쓰는 칸을 비우지 않는다. days에는 급식일만 순서대로 넣는다.`);
  } else lines.push(`## 할 일\n위 급식일마다 6칸 메뉴를 짜라. 쓰는 칸을 비우지 않는다. days에는 급식일만 순서대로 넣는다.`);
  return lines.join("\n\n");
}

export async function POST(req: Request) {
  if (process.env.MOCK_LLM === "1") return Response.json({ mock: true });
  const b = (await req.json().catch(() => null)) as Any;
  if (!b || !Array.isArray(b.cand) || b.cand.length > 600 || !Array.isArray(b.days)) return Response.json({ error: "입력 형식이 잘못됐습니다." }, { status: 400 });
  const model = process.env.CLAUDE_MODEL || "claude-sonnet-5-5";
  const client = new Anthropic();
  const t0 = Date.now();
  try {
    const res = await client.beta.messages.parse({
      model, max_tokens: 16000, // 32000은 SDK가 보내기 전에 '스트리밍 필요'로 막음(2026-12-17, 요금 없음)
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      output_config: { effort: "medium", format: betaZodOutputFormat(Out) },
      system: SYSTEM,
      messages: [{ role: "user", content: prompt(b) }],
    } as Any);
    const u: Any = res.usage;
    const cost = ((u.input_tokens || 0) * 2 + (u.cache_creation_input_tokens || 0) * 2.5 + (u.cache_read_input_tokens || 0) * 0.1 + (u.output_tokens || 0) * 10) / 1e6;
    const log = { at: new Date().toISOString(), model: res.model, seconds: (Date.now() - t0) / 1000, usage: u, costUsd: +cost.toFixed(4), stop: res.stop_reason, input: { round: b.revise ? 2 : 1, issues: b.revise?.issues, mealKo: b.mealKo, week: b.weekLabel, days: b.days, cand: b.cand.length }, out: res.parsed_output };
    try { const dir = join(process.cwd(), "data", "compose-runs"); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, log.at.replace(/[:.]/g, "-") + ".json"), JSON.stringify(log, null, 1)); } catch {}
    if (res.stop_reason === "refusal") return Response.json({ error: "클로드가 요청을 거절했습니다.", log }, { status: 502 });
    if (!res.parsed_output) return Response.json({ error: "클로드 응답을 식단 형식으로 읽지 못했습니다.", log }, { status: 502 });
    return Response.json({ out: res.parsed_output, usage: u, costUsd: log.costUsd, seconds: log.seconds, model: res.model });
  } catch (err) {
    let m = err instanceof Error ? err.message : String(err);
    if (err instanceof Anthropic.AuthenticationError) m = "Claude API 인증 실패(.env.local 키 확인 필요)";
    else if (err instanceof Anthropic.RateLimitError) m = "Claude API 사용량 제한";
    else if (err instanceof Anthropic.APIError) m = `Claude API 오류 (${err.status})`;
    return Response.json({ error: m }, { status: 502 });
  }
}
