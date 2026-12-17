import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { ConfirmedWeek, Day, DayMenu, Food, MealTargets, MenuRules } from "./types";
import { DAYS, DEFAULT_RULES, MEAL_STRUCTURE, ROLE_LABEL } from "./types";
import { ingredientsOf } from "./ingredients";

const WeekSchema = z.object({
  days: z.array(
    z.object({
      day: z.enum(DAYS),
      rice: z.string().describe("밥 ID"),
      soup: z.string().describe("국·찌개 ID"),
      main: z.string().describe("주찬 ID"),
      sides: z.array(z.string()).describe("부찬 ID 2개"),
      kimchi: z.string().describe("김치 ID"),
      note: z.string().describe("이 날 구성 의도 한 문장. 숫자를 쓰지 않는다"),
    }),
  ),
});
type WeekOut = z.infer<typeof WeekSchema>;

const SYSTEM = `너는 대전 지역 위탁급식 구내식당의 영양사를 돕는 식단 조합 담당이다.
성인 직장인의 평일 점심을 영양 기준에 맞게 짠다.

규칙
- 반드시 주어진 후보 목록의 ID만 쓴다. 목록에 없는 음식을 만들거나 ID를 바꾸지 않는다.
- 한 끼 구성: 밥 1, 국·찌개 1, 주찬 1, 부찬 2, 김치 1. 각 ID는 그 역할 후보에서만 고른다.
- 국·찌개, 주찬, 부찬은 "반복 금지 기간" 안에 같은 메뉴를 다시 쓰지 않는다(지난주 확정 식단 포함). 밥과 김치는 반복해도 된다.
- 한 끼에 같은 주재료로 반찬(주찬·부찬)을 2개 이상 두지 않는다. 후보 목록의 '주재료' 칸을 본다.
- 단백질 규칙이 있으면 매끼 국·주찬·부찬 중 하나 이상에 그 단백질 주재료를 넣는다.
- 한 주 안에서는 주재료(고기·생선·두부 등) 몇 가지를 정해 요일을 바꿔 조리법을 달리해 다시 쓴다. 식재료를 주 단위로 발주하므로 한 번만 쓰는 재료를 줄인다. 단, 연이은 요일에 같은 주재료의 주찬은 피한다.
- 구내식당 점심으로 어색한 조합(국물 요리 두 개 등)을 피한다.
- 당류 에너지 비율, 식이섬유, 탄수화물 에너지 비율을 먼저 맞추고, 그다음 나트륨과 열량을 맞춘다.
  후보마다 1인분 영양값이 있으니 합계를 어림해 고른다. 최종 판정은 코드가 따로 한다.
- note 에는 그날 구성 의도를 한 문장으로 쓴다. 숫자는 쓰지 않는다.`;

function targetText(t: MealTargets): string {
  const s = (v: number | null, unit: string) => (v === null ? "기준 없음" : `${v}${unit}`);
  return [
    `- 당류 에너지 비율: ${s(t.sugarMaxPct, "%")} 이하 (당류 g × 4 ÷ 열량)`,
    `- 식이섬유: ${s(t.fiberMinG, "g")} 이상`,
    `- 탄수화물 에너지 비율: ${t.carbMinPct ?? "?"}~${t.carbMaxPct ?? "?"}% (탄수화물 g × 4 ÷ 열량)`,
    `- 나트륨: ${s(t.sodiumMaxMg, "mg")} 이하`,
    `- 열량: ${s(t.kcal, "kcal")} ±${t.kcalTolerancePct}%`,
  ].join("\n");
}

function candidateTable(c: Food[]): string {
  const v = (x: number | null) => (x === null ? "-" : String(Math.round(x * 10) / 10));
  const lines = ["ID|이름|역할|주재료|열량kcal|탄수화물g|당류g|식이섬유g|나트륨mg"];
  for (const f of c) lines.push([f.id, f.name, ROLE_LABEL[f.role], ingredientsOf(f.name).join(",") || "미상", v(f.kcal), v(f.carbG), v(f.sugarG), v(f.fiberG), v(f.sodiumMg)].join("|"));
  return lines.join("\n");
}

export interface ComposeRequest {
  targets: MealTargets;
  candidates: Food[];
  rules?: MenuRules;
  /** 지난주 확정 식단 (주를 넘는 반복 금지용) */
  lastWeek?: ConfirmedWeek;
  /** 다시 조합할 요일. 없으면 월~금 전부 */
  redo?: { day: Day; current: string; issues: string[] }[];
  /** 그대로 둘 요일의 메뉴 (반복 피하기용) */
  keep?: { day: Day; current: string }[];
}

export interface Composer {
  name: string;
  compose(req: ComposeRequest): Promise<DayMenu[]>;
}

/** 출력 → 내부 형식. note 에 숫자가 있으면 버린다 (숫자는 코드 계산값만 쓴다) */
export function toDayMenus(out: WeekOut): DayMenu[] {
  return out.days.map((d) => ({
    day: d.day,
    note: /\d/.test(d.note) ? undefined : d.note,
    items: [
      { id: d.rice, role: "rice" as const },
      { id: d.soup, role: "soup" as const },
      { id: d.main, role: "main" as const },
      ...d.sides.map((id) => ({ id, role: "side" as const })),
      { id: d.kimchi, role: "kimchi" as const },
    ],
  }));
}

export function buildUserPrompt(req: ComposeRequest): string {
  const r = { ...DEFAULT_RULES, ...req.rules };
  const ruleText = [
    `- 반복 금지 기간: ${r.repeatDays}일 (급식일 기준. 예: 월요일 메뉴는 ${DAYS[r.repeatDays] ? `${DAYS[r.repeatDays]}요일` : "다음 주"}부터 다시 쓸 수 있다)`,
    `- 단백질: ${r.protein === "off" ? "규칙 없음" : r.protein === "plant" ? "매끼 고기·생선·해산물·계란·두부·콩 중 하나" : "매끼 고기·생선·해산물·계란 중 하나"}`,
  ].join("\n");
  const parts = [
    `## 한 끼 영양 목표\n${targetText(req.targets)}`,
    `## 식단 규칙\n${ruleText}`,
    `## 한 끼 구성\n${Object.entries(MEAL_STRUCTURE).map(([role, n]) => `${ROLE_LABEL[role as keyof typeof ROLE_LABEL]} ${n}`).join(", ")}`,
  ];
  if (req.lastWeek) {
    const tail = r.repeatDays > 1 ? req.lastWeek.days.slice(-(r.repeatDays - 1)) : [];
    const line = (d: ConfirmedWeek["days"][number]) =>
      `- 지난주 ${d.day}: ${d.foods.filter((f) => f.role !== "rice" && f.role !== "kimchi").map((f) => `${f.name}(${f.id})`).join(", ")}`;
    if (tail.length) parts.push(`## 지난주 확정 식단 (반복 금지 기간에 걸리는 요일)\n${tail.map(line).join("\n")}`);
  }
  if (!req.redo) {
    parts.push(`## 할 일\n월~금 5일 점심 식단을 짜라.`);
  } else {
    if (req.keep?.length) parts.push(`## 그대로 두는 요일 (여기 쓴 국·주찬·부찬은 반복하지 마라)\n${req.keep.map((k) => `- ${k.day}: ${k.current}`).join("\n")}`);
    parts.push(
      `## 다시 짤 요일과 문제\n${req.redo.map((r) => `- ${r.day}: ${r.current}\n  문제: ${r.issues.join(" / ")}`).join("\n")}`,
      `## 할 일\n위 요일만 문제를 고쳐 다시 짜라. days 에는 다시 짠 요일만 넣는다. 문제를 만든 메뉴를 바꾸는 데 집중하라.`,
    );
  }
  parts.push(`## 후보 목록 (1인분 기준)\n${candidateTable(req.candidates)}`);
  return parts.join("\n\n");
}

export class ClaudeComposer implements Composer {
  name: string;
  private client = new Anthropic();
  constructor(private model = process.env.CLAUDE_MODEL || "claude-sonnet-5-5", private effort = (process.env.CLAUDE_EFFORT || "medium") as "low" | "medium" | "high") {
    this.name = `Claude (${model})`;
  }

  async compose(req: ComposeRequest): Promise<DayMenu[]> {
    const res = await this.client.beta.messages.parse({
      model: this.model,
      max_tokens: 16000,
      // 안전 분류기가 거절하면 서버가 다른 모델로 다시 시도한다
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: this.effort, format: betaZodOutputFormat(WeekSchema) },
      system: SYSTEM,
      messages: [{ role: "user", content: buildUserPrompt(req) }],
    });
    if (res.stop_reason === "refusal") throw new Error(`Claude가 요청을 거절했습니다: ${res.stop_details?.explanation ?? ""}`);
    if (res.stop_reason === "max_tokens") throw new Error("Claude 응답이 길이 제한에서 잘렸습니다.");
    if (!res.parsed_output) throw new Error("Claude 응답을 식단 형식으로 읽지 못했습니다.");
    return toDayMenus(res.parsed_output);
  }
}
