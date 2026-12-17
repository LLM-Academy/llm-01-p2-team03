import type { AgentResult } from "./agent";
import { indexFoods } from "./foods";
import { nutritionGap } from "./mockCompose";
import type { Day, DayMenu, DayResult, Food } from "./types";
import { DEFAULT_RULES } from "./types";
import { dayIssues, validateWeek } from "./validate";

/**
 * 영양사가 '바꿀 메뉴'로 표시한 음식 하나를 같은 역할의 다른 음식으로 바꾼다.
 * 후보마다 한 주 전체를 다시 검증해(반복 금지는 다른 요일에도 영향을 준다) 문제가 적은 순으로 보여 준다.
 * 어울림 판단은 하지 않는다. 고르는 것은 영양사다.
 */

export interface SwapOption {
  id: string;
  name: string;
  kcal: number;
  sodiumMg: number;
  /** 바꾼 뒤 그 요일의 문제 (없으면 빈 목록) */
  dayIssues: string[];
  /** 바꾼 뒤 한 주에서 문제 있는 요일 수 */
  weekProblemDays: number;
  /** 바꾸기 전 한 주에서 문제 있는 요일 수 */
  before: number;
}

const menusOf = (days: DayResult[]): DayMenu[] =>
  days.map((d) => ({ day: d.day, note: d.note, items: d.foods.map((f) => ({ id: f.id, role: f.role })) }));

function revalidate(r: AgentResult, menus: DayMenu[], index: Map<string, Food>) {
  return validateWeek(menus, index, r.targets, { rules: { ...DEFAULT_RULES, ...r.input.rules }, lastWeek: r.input.history?.[0] });
}
const problemDays = (days: DayResult[]) => days.filter((d) => dayIssues(d, true).length > 0).length;
const issueCount = (days: DayResult[]) => days.reduce((a, d) => a + dayIssues(d, true).length, 0);

function replaced(menus: DayMenu[], day: Day, fromId: string, toId: string): DayMenu[] {
  return menus.map((m) => (m.day !== day ? m : { ...m, items: m.items.map((it) => (it.id === fromId ? { ...it, id: toId } : it)) }));
}

export function swapOptions(r: AgentResult, foods: Food[], day: Day, fromId: string, limit = 8): SwapOption[] {
  const index = indexFoods(foods);
  const d = r.days.find((x) => x.day === day);
  const from = d?.foods.find((f) => f.id === fromId);
  if (!d || !from) throw new Error("바꿀 메뉴를 찾지 못했습니다.");
  const menus = menusOf(r.days);
  const before = problemDays(revalidate(r, menus, index));
  const inDay = new Set(d.foods.map((f) => f.id));
  const excluded = new Set(r.input.excluded ?? []);

  const scored = foods
    .filter((f) => f.role === from.role && !inDay.has(f.id) && !excluded.has(f.id))
    .map((f) => {
      const days = revalidate(r, replaced(menus, day, fromId, f.id), index);
      const nd = days.find((x) => x.day === day)!;
      return {
        opt: { id: f.id, name: f.name, kcal: Math.round(nd.totals.kcal), sodiumMg: nd.totals.sodiumMg, dayIssues: dayIssues(nd, true), weekProblemDays: problemDays(days), before },
        weekIssues: issueCount(days),
        gap: nutritionGap(nd.foods, r.targets),
      };
    });
  scored.sort((a, b) => a.opt.weekProblemDays - b.opt.weekProblemDays || a.weekIssues - b.weekIssues || a.gap - b.gap);
  return scored.slice(0, limit).map((s) => s.opt);
}

/** 고른 음식으로 바꾸고 한 주를 다시 검증한 결과 */
export function applySwap(r: AgentResult, foods: Food[], day: Day, fromId: string, toId: string): AgentResult {
  const index = indexFoods(foods);
  const from = r.days.find((x) => x.day === day)?.foods.find((f) => f.id === fromId);
  const to = index.get(toId);
  if (!from || !to || to.role !== from.role) throw new Error("바꿀 수 없는 메뉴입니다.");
  if (r.input.excluded?.includes(toId)) throw new Error("뺀 메뉴로는 바꿀 수 없습니다.");
  const days = revalidate(r, replaced(menusOf(r.days), day, fromId, toId), index);
  return { ...r, days, remaining: days.map((x) => ({ day: x.day, issues: dayIssues(x, true) })).filter((x) => x.issues.length) };
}
