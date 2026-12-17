import type { Composer, ComposeRequest } from "./compose";
import type { Day, DayMenu, Food, MealTargets, Role } from "./types";
import { DAYS, DEFAULT_RULES, MEAL_STRUCTURE } from "./types";
import { hasProtein, ingredientsOf } from "./ingredients";

/** 요일마다 다시 시작해 볼 횟수 (결과가 한 가지로 굳지 않게 여러 출발점에서 고친다) */
const RESTARTS = 8;

/** 영양 기준에서 벗어난 정도 (0 = 모두 충족). 각 지표의 초과·부족을 기준값 대비 비율로 더한다 */
export function nutritionGap(foods: Food[], t: MealTargets): number {
  const sum = (k: "kcal" | "carbG" | "sugarG" | "fiberG" | "sodiumMg") => foods.reduce((a, f) => a + (f[k] ?? 0), 0);
  const kcal = sum("kcal");
  let gap = 0;
  if (t.kcal) {
    const lo = t.kcal * (1 - t.kcalTolerancePct / 100), hi = t.kcal * (1 + t.kcalTolerancePct / 100);
    gap += (Math.max(0, lo - kcal) + Math.max(0, kcal - hi)) / t.kcal;
  }
  if (t.sodiumMaxMg) gap += Math.max(0, sum("sodiumMg") - t.sodiumMaxMg) / t.sodiumMaxMg;
  if (t.fiberMinG) gap += Math.max(0, t.fiberMinG - sum("fiberG")) / t.fiberMinG;
  if (kcal > 0) {
    const sugarPct = (sum("sugarG") * 4 / kcal) * 100, carbPct = (sum("carbG") * 4 / kcal) * 100;
    if (t.sugarMaxPct) gap += Math.max(0, sugarPct - t.sugarMaxPct) / t.sugarMaxPct;
    if (t.carbMinPct !== null && t.carbMaxPct !== null) gap += (Math.max(0, t.carbMinPct - carbPct) + Math.max(0, carbPct - t.carbMaxPct)) / 100;
  }
  return gap;
}

/**
 * Claude 없이 흐름만 확인하는 모의 조합기 (MOCK_LLM=1).
 * 식단 규칙(반복 금지 기간·한 끼 같은 재료·단백질)을 지키면서, 무작위 조합에서 출발해
 * 한 자리씩 영양 기준에 더 가까운 음식으로 바꿔 나간다(요일마다 출발점 8개 중 가장 나은 것).
 * 점수가 같으면 이번 주에 이미 쓴 주재료를 다시 쓰는 쪽을 고른다(재료 공용).
 * Claude처럼 메뉴 어울림을 판단하지는 못한다. 시연 결과로 쓸 때는 '모의 조합'임을 밝힌다.
 */
export class MockComposer implements Composer {
  name = "모의 조합 (LLM 미사용)";
  private s: number;
  constructor(seed = 1) { this.s = seed; }
  private rand() { this.s = (this.s * 1664525 + 1013904223) >>> 0; return this.s / 2 ** 32; }
  private pick<T>(a: T[]): T { return a[Math.floor(this.rand() * a.length)]; }

  async compose(req: ComposeRequest): Promise<DayMenu[]> {
    const rules = { ...DEFAULT_RULES, ...req.rules };
    const days: Day[] = req.redo ? req.redo.map((r) => r.day) : [...DAYS];
    // 이미 정해진 메뉴의 위치(급식일 기준). 지난주는 -5..-1
    const placed: { id: string; pos: number }[] = [];
    for (const d of req.lastWeek?.days ?? []) for (const f of d.foods) placed.push({ id: f.id, pos: DAYS.indexOf(d.day) - DAYS.length });
    const byId = new Map(req.candidates.map((f) => [f.id, f]));
    const usedIng = new Set<string>();
    for (const k of req.keep ?? []) {
      for (const m of k.current.matchAll(/\(([^()]+)\)(?=,|$)/g)) {
        placed.push({ id: m[1], pos: DAYS.indexOf(k.day) });
        const f = byId.get(m[1]); if (f) ingredientsOf(f.name).forEach((i) => usedIng.add(i));
      }
    }
    const byRole = (role: Role) => req.candidates.filter((f) => f.role === role);

    const ingCache = new Map<string, string[]>();
    const ing = (f: Food) => { let v = ingCache.get(f.id); if (!v) { v = ingredientsOf(f.name); ingCache.set(f.id, v); } return v; };
    const dish = (f: Food) => f.role === "main" || f.role === "side";
    /** 이 자리에 f를 넣어도 규칙(같은 메뉴 중복·반복 금지 기간·한 끼 같은 재료 반찬)을 지키나 */
    const allowed = (f: Food, others: Food[], pos: number) =>
      !others.some((c) => c.id === f.id) &&
      (f.role === "rice" || f.role === "kimchi" || !placed.some((p) => p.id === f.id && Math.abs(pos - p.pos) < rules.repeatDays)) &&
      (!dish(f) || !others.filter(dish).some((c) => ing(c).some((x) => ing(f).includes(x))));
    const proteinOk = (foods: Food[]) =>
      rules.protein === "off" || foods.some((f) => f.role !== "rice" && f.role !== "kimchi" && hasProtein(f, rules.protein === "plant"));
    const reuseCount = (foods: Food[]) => foods.filter((f) => ing(f).some((x) => usedIng.has(x))).length;
    // 점수: 영양 기준에서 벗어난 정도 + 단백질 없음 벌점. 같으면 이번 주에 쓴 주재료를 다시 쓰는 쪽
    const score = (foods: Food[]) => nutritionGap(foods, req.targets) + (proteinOk(foods) ? 0 : 10) - 0.001 * reuseCount(foods);

    const sample = (pos: number): Food[] => {
      const chosen: Food[] = [];
      for (const role of Object.keys(MEAL_STRUCTURE) as Role[]) {
        for (let i = 0; i < MEAL_STRUCTURE[role]; i++) {
          const ok = byRole(role).filter((f) => allowed(f, chosen, pos));
          chosen.push(this.pick(ok.length ? ok : byRole(role)));
        }
      }
      return chosen;
    };

    /** 무작위로 시작해 한 자리씩 더 나은 음식으로 바꾸는 것을 더 나아지지 않을 때까지 반복 */
    const improve = (start: Food[], pos: number): Food[] => {
      const cur = [...start];
      for (let pass = 0; pass < 6; pass++) {
        let changed = false;
        for (let i = 0; i < cur.length; i++) {
          const others = cur.filter((_, j) => j !== i);
          let bestF = cur[i], bestS = score(cur);
          for (const f of byRole(cur[i].role)) {
            if (f.id === cur[i].id || !allowed(f, others, pos)) continue;
            const trial = [...cur]; trial[i] = f;
            const sc = score(trial);
            if (sc < bestS - 1e-9) { bestF = f; bestS = sc; }
          }
          if (bestF !== cur[i]) { cur[i] = bestF; changed = true; }
        }
        if (!changed) break;
      }
      return cur;
    };

    return days.map((day) => {
      const pos = DAYS.indexOf(day);
      // 무작위 출발점 여러 개에서 고쳐 나가, 영양 기준에 가장 가까운 조합을 고른다
      let best: Food[] | null = null;
      let bestScore = Infinity;
      for (let r = 0; r < RESTARTS; r++) {
        const foods = improve(sample(pos), pos);
        const sc = score(foods);
        if (sc < bestScore) { best = foods; bestScore = sc; }
      }
      const chosen = best!;
      for (const f of chosen) { placed.push({ id: f.id, pos }); if (f.role !== "rice" && f.role !== "kimchi") ingredientsOf(f.name).forEach((i) => usedIng.add(i)); }
      return { day, items: chosen.map((f) => ({ id: f.id, role: f.role })), note: "모의 조합: 규칙을 지키는 조합 중 영양 기준에 가장 가까운 것을 골랐습니다." };
    });
  }
}
