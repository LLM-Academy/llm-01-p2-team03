import type { ConfirmedWeek, DayMenu, DayResult, Food, MealTargets, MenuRules, MetricResult, Role, Day } from "./types";
import { DAYS, DEFAULT_RULES, MEAL_STRUCTURE, ROLE_LABEL } from "./types";
import { hasProtein, ingredientsOf } from "./ingredients";

const KCAL_PER_G_CARB = 4; // 탄수화물·당류 1g = 4kcal

const r1 = (v: number) => Math.round(v * 10) / 10;

function sumNullable(foods: Food[], key: "sugarG" | "fiberG"): number | null {
  let s = 0;
  for (const f of foods) {
    const v = f[key];
    if (v === null) return null; // 하나라도 값이 없으면 합계를 낼 수 없다
    s += v;
  }
  return s;
}

/** 한 끼(하루 점심) 5개 지표 판정. 계산은 전부 여기서만 한다. */
export function evaluateMetrics(foods: Food[], t: MealTargets): Pick<DayResult, "totals" | "metrics"> {
  const totals = {
    kcal: r1(foods.reduce((a, f) => a + f.kcal, 0)),
    carbG: r1(foods.reduce((a, f) => a + f.carbG, 0)),
    sugarG: (() => { const v = sumNullable(foods, "sugarG"); return v === null ? null : r1(v); })(),
    fiberG: (() => { const v = sumNullable(foods, "fiberG"); return v === null ? null : r1(v); })(),
    sodiumMg: Math.round(foods.reduce((a, f) => a + f.sodiumMg, 0)),
  };

  const metrics: MetricResult[] = [];

  // 1) 당류 에너지 비율 (핵심)
  {
    const m: MetricResult = { key: "sugar", label: "당류 에너지 비율", core: true, unit: "%", value: null, target: "", verdict: "unknown" };
    m.target = t.sugarMaxPct === null ? "기준값 없음" : `${t.sugarMaxPct}% 이하`;
    if (totals.sugarG === null) m.reason = "당류 값이 없는 음식이 있음";
    else if (totals.kcal <= 0) m.reason = "열량이 0";
    else {
      m.value = r1(((totals.sugarG * KCAL_PER_G_CARB) / totals.kcal) * 100);
      if (t.sugarMaxPct === null) m.reason = "기준값 없음";
      else m.verdict = m.value > t.sugarMaxPct ? "over" : "ok";
    }
    metrics.push(m);
  }

  // 2) 식이섬유 (핵심, 부족이 위반)
  {
    const m: MetricResult = { key: "fiber", label: "식이섬유", core: true, unit: "g", value: totals.fiberG, target: "", verdict: "unknown" };
    m.target = t.fiberMinG === null ? "기준값 없음" : `${t.fiberMinG}g 이상`;
    if (totals.fiberG === null) m.reason = "식이섬유 값이 없는 음식이 있음 (데이터에 열 없음)";
    else if (t.fiberMinG === null) m.reason = "기준값 없음";
    else m.verdict = totals.fiberG < t.fiberMinG ? "under" : "ok";
    metrics.push(m);
  }

  // 3) 탄수화물 에너지 비율 (핵심)
  {
    const m: MetricResult = { key: "carb", label: "탄수화물 에너지 비율", core: true, unit: "%", value: null, target: "", verdict: "unknown" };
    m.target = t.carbMinPct === null || t.carbMaxPct === null ? "기준값 없음" : `${t.carbMinPct}~${t.carbMaxPct}%`;
    if (totals.kcal <= 0) m.reason = "열량이 0";
    else {
      m.value = r1(((totals.carbG * KCAL_PER_G_CARB) / totals.kcal) * 100);
      if (t.carbMinPct === null || t.carbMaxPct === null) m.reason = "기준값 없음";
      else m.verdict = m.value > t.carbMaxPct ? "over" : m.value < t.carbMinPct ? "under" : "ok";
    }
    metrics.push(m);
  }

  // 4) 나트륨 (보조)
  {
    const m: MetricResult = { key: "sodium", label: "나트륨", core: false, unit: "mg", value: totals.sodiumMg, target: "", verdict: "unknown" };
    m.target = t.sodiumMaxMg === null ? "기준값 없음" : `${t.sodiumMaxMg}mg 이하`;
    if (t.sodiumMaxMg === null) m.reason = "기준값 없음";
    else m.verdict = totals.sodiumMg > t.sodiumMaxMg ? "over" : "ok";
    metrics.push(m);
  }

  // 5) 열량 (보조, 목표 ± 허용 폭)
  {
    const m: MetricResult = { key: "kcal", label: "열량", core: false, unit: "kcal", value: totals.kcal, target: "", verdict: "unknown" };
    if (t.kcal === null) { m.target = "기준값 없음"; m.reason = "기준값 없음"; }
    else {
      const lo = Math.round(t.kcal * (1 - t.kcalTolerancePct / 100));
      const hi = Math.round(t.kcal * (1 + t.kcalTolerancePct / 100));
      m.target = `${lo}~${hi}kcal (목표 ${t.kcal} ±${t.kcalTolerancePct}%)`;
      m.verdict = totals.kcal > hi ? "over" : totals.kcal < lo ? "under" : "ok";
    }
    metrics.push(m);
  }

  return { totals, metrics };
}

/** 메뉴 ID 를 음식으로 바꾸고 구성 규칙을 확인한다. LLM 이 낸 ID 는 여기서만 받아들인다. */
export function resolveDay(menu: DayMenu, index: Map<string, Food>): { foods: Food[]; errors: string[] } {
  const errors: string[] = [];
  const foods: Food[] = [];
  const count: Record<Role, number> = { rice: 0, soup: 0, main: 0, side: 0, kimchi: 0 };
  const seen = new Set<string>();
  for (const it of menu.items) {
    const f = index.get(it.id);
    if (!f) { errors.push(`후보 목록에 없는 ID: ${it.id}`); continue; }
    if (f.role !== it.role) { errors.push(`${f.name}(${it.id})은 ${ROLE_LABEL[f.role]}인데 ${ROLE_LABEL[it.role]} 자리에 놓임`); continue; }
    if (seen.has(f.id)) { errors.push(`같은 날 중복: ${f.name}`); continue; }
    seen.add(f.id);
    count[f.role]++;
    foods.push(f);
  }
  for (const role of Object.keys(MEAL_STRUCTURE) as Role[]) {
    if (count[role] !== MEAL_STRUCTURE[role]) errors.push(`${ROLE_LABEL[role]} ${MEAL_STRUCTURE[role]}개가 필요한데 ${count[role]}개`);
  }
  return { foods, errors };
}

/** 반복·재료 검사 대상 (밥·김치 제외) */
const CHECKED: Role[] = ["soup", "main", "side"];
export const REPEAT_SUFFIX = "일 이내 반복";

/**
 * N일 이내 같은 메뉴 금지 (김치 제외 찬류. 이 서비스는 국도 포함해 검사한다 — 판단)
 * 날짜는 급식일(월~금) 기준으로 센다 (가정). 지난 확정 식단이 있으면 주를 넘어서도 센다.
 * 예: N=3 이면 월요일 메뉴는 화·수에 못 나오고 목요일부터 다시 나올 수 있다.
 */
export function repeatIssues(days: { day: Day; foods: Food[] }[], repeatDays: number, lastWeek?: ConfirmedWeek): Map<Day, string[]> {
  const out = new Map<Day, string[]>();
  const seen: { id: string; pos: number; label: string }[] = [];
  for (const d of lastWeek?.days ?? []) {
    const pos = DAYS.indexOf(d.day) - DAYS.length;
    for (const f of d.foods) if (CHECKED.includes(f.role)) seen.push({ id: f.id, pos, label: `지난주 ${d.day}요일` });
  }
  for (const d of days) {
    const pos = DAYS.indexOf(d.day);
    for (const f of d.foods) {
      if (!CHECKED.includes(f.role)) continue;
      const prev = seen.filter((x) => x.id === f.id && pos - x.pos < repeatDays).pop();
      if (prev) out.set(d.day, [...(out.get(d.day) ?? []), `${f.name}이(가) ${prev.label}과 ${repeatDays}${REPEAT_SUFFIX}`]);
    }
    for (const f of d.foods) if (CHECKED.includes(f.role)) seen.push({ id: f.id, pos, label: `${d.day}요일` });
  }
  return out;
}

export const SAME_ING_PREFIX = "같은 재료 반찬";
/** 한 끼 식단에 같은 주재료로 반찬 2개 이상 금지 (문서 13건). 반찬 = 주찬·부찬 */
export function sameIngredientIssues(foods: Food[]): string[] {
  const by = new Map<string, string[]>();
  for (const f of foods) {
    if (f.role !== "main" && f.role !== "side") continue;
    for (const i of ingredientsOf(f.name)) by.set(i, [...(by.get(i) ?? []), f.name]);
  }
  return [...by].filter(([, names]) => names.length >= 2).map(([i, names]) => `${SAME_ING_PREFIX}: ${i} (${names.join("·")})`);
}

export const NO_PROTEIN = "단백질 메뉴 없음";
/** 매끼 단백질 포함 (문서 12건). 국·주찬·부찬 중 하나라도 단백질 주재료가 있으면 통과 */
export function proteinIssues(foods: Food[], mode: MenuRules["protein"]): string[] {
  if (mode === "off" || foods.length === 0) return [];
  const ok = foods.some((f) => CHECKED.includes(f.role) && hasProtein(f, mode === "plant"));
  return ok ? [] : [`${NO_PROTEIN} (${mode === "plant" ? "고기·생선·계란·두부·콩" : "고기·생선·해산물·계란"} 없음)`];
}

export function validateWeek(
  menus: DayMenu[], index: Map<string, Food>, t: MealTargets,
  opts: { rules?: MenuRules; lastWeek?: ConfirmedWeek } = {},
): DayResult[] {
  const rules = opts.rules ?? DEFAULT_RULES;
  const resolved = menus.map((m) => ({ day: m.day, note: m.note, ...resolveDay(m, index) }));
  const repeats = repeatIssues(resolved, rules.repeatDays, opts.lastWeek);
  return resolved.map((d) => ({
    day: d.day,
    foods: d.foods,
    note: d.note,
    errors: [...d.errors, ...(repeats.get(d.day) ?? []), ...sameIngredientIssues(d.foods), ...proteinIssues(d.foods, rules.protein)],
    ...evaluateMetrics(d.foods, t),
  }));
}

/** 다시 조합해야 할 문제. includeAux=false 면 핵심 지표와 구성 오류만 본다 */
export function dayIssues(d: DayResult, includeAux: boolean): string[] {
  const issues = [...d.errors];
  for (const m of d.metrics) {
    if (!m.core && !includeAux) continue;
    if (m.verdict === "over") issues.push(`${m.label} 기준 초과: ${m.value}${m.unit} (기준 ${m.target})`);
    if (m.verdict === "under") issues.push(`${m.label} 기준 미달: ${m.value}${m.unit} (기준 ${m.target})`);
  }
  return issues;
}
