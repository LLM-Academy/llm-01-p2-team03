import standards from "@/data/standards.json";
import { pickCandidates } from "./candidates";
import type { Composer } from "./compose";
import { indexFoods } from "./foods";
import { computeTargets } from "./targets";
import type { AttemptLog, Day, DayMenu, DayResult, Food, FoodDb, GenerateInput, MealTargets } from "./types";
import { DAYS, DEFAULT_RULES } from "./types";
import { dayIssues, validateWeek } from "./validate";

export const MAX_RECOMPOSE = 2;

export type AgentEvent = { type: "step"; message: string };

export interface AgentResult {
  input: GenerateInput;
  targets: MealTargets;
  composer: string;
  foodSource: string;
  foodIsPublic: boolean;
  candidateCount: number;
  days: DayResult[];
  attempts: AttemptLog[];
  /** 재조합을 다 쓰고도 남은 문제 */
  remaining: { day: Day; issues: string[] }[];
}

const describe = (d: DayResult, menu: DayMenu) =>
  menu.items.map((it) => `${d.foods.find((f) => f.id === it.id)?.name ?? "?"}(${it.id})`).join(", ");

export async function runAgent(
  input: GenerateInput,
  db: FoodDb,
  composer: Composer,
  opts: { seed?: number; onEvent?: (e: AgentEvent) => void } = {},
): Promise<AgentResult> {
  const emit = (message: string) => opts.onEvent?.({ type: "step", message });
  const includeAux = standards.assumptions.recompose_on_aux;

  const rules = { ...DEFAULT_RULES, ...input.rules };
  const lastWeek = input.history?.[0];
  emit("한 끼 영양 목표 계산");
  const targets = computeTargets(input);

  emit("메뉴 후보 추리기");
  const candidates: Food[] = pickCandidates(db.foods, opts.seed ?? Date.now());
  const index = indexFoods(candidates);

  emit(`${composer.name}: 월~금 식단 조합`);
  let menus: DayMenu[] = await composer.compose({ targets, candidates, rules, lastWeek });
  // 빠진 요일이 있으면 빈 메뉴로 두고 검증에서 구성 오류로 잡는다
  menus = DAYS.map((day) => menus.find((m) => m.day === day) ?? { day, items: [] });

  const attempts: AttemptLog[] = [];
  const check = () => validateWeek(menus, index, targets, { rules, lastWeek });
  let days = check();
  const issuesOf = () => days.map((d) => ({ day: d.day, issues: dayIssues(d, includeAux) })).filter((x) => x.issues.length);
  let issues = issuesOf();
  attempts.push({ attempt: 0, composedDays: [...DAYS], violations: issues });
  emit(`코드 검증: 문제 있는 요일 ${issues.length}개`);

  for (let i = 1; i <= MAX_RECOMPOSE && issues.length; i++) {
    const redoDays = issues.map((x) => x.day);
    emit(`재조합 ${i}회차: ${redoDays.join("·")}요일`);
    const redo = issues.map((x) => {
      const d = days.find((dd) => dd.day === x.day)!;
      return { day: x.day, current: describe(d, menus.find((m) => m.day === x.day)!), issues: x.issues };
    });
    const keep = days
      .filter((d) => !redoDays.includes(d.day))
      .map((d) => ({ day: d.day, current: describe(d, menus.find((m) => m.day === d.day)!) }));
    const fixed = await composer.compose({ targets, candidates, rules, lastWeek, redo, keep });
    // 다시 짜라고 한 요일만 바꾼다
    menus = menus.map((m) => (redoDays.includes(m.day) ? fixed.find((f) => f.day === m.day) ?? m : m));
    days = check();
    issues = issuesOf();
    attempts.push({ attempt: i, composedDays: redoDays, violations: issues });
    emit(`코드 검증: 문제 있는 요일 ${issues.length}개`);
  }

  return {
    input: { ...input, rules },
    targets,
    composer: composer.name,
    foodSource: db.source,
    foodIsPublic: !!db.isPublic,
    candidateCount: candidates.length,
    days,
    attempts,
    remaining: issues,
  };
}
