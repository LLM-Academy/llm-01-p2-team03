import { describe, expect, it } from "vitest";
import { computeTargets } from "@/lib/targets";
import { evaluateMetrics, resolveDay, validateWeek, dayIssues } from "@/lib/validate";
import { indexFoods } from "@/lib/foods";
import type { DayMenu, MealTargets } from "@/lib/types";
import { foods, F } from "./fixtures";

const T: MealTargets = { kcal: 1000, kcalTolerancePct: 10, fiberMinG: 10, sugarMaxPct: 20, carbMinPct: 50, carbMaxPct: 65, sodiumMaxMg: 1150 };
const idx = indexFoods(foods);
const menu = (day: DayMenu["day"], ids: [string, string, string, string, string, string]): DayMenu => ({
  day,
  items: [
    { id: ids[0], role: "rice" }, { id: ids[1], role: "soup" }, { id: ids[2], role: "main" },
    { id: ids[3], role: "side" }, { id: ids[4], role: "side" }, { id: ids[5], role: "kimchi" },
  ],
});

describe("computeTargets", () => {
  it("남·녀 가중평균 × 한 끼 비율 (2025 KDRI 30-49세)", () => {
    const t = computeTargets({ male: 1, female: 1, mealRatio: 0.5 });
    expect(t.kcal).toBe(1100); // (2500+1900)/2 × 0.5
    expect(t.fiberMinG).toBe(12.5); // (30+20)/2 × 0.5
    expect(t.sodiumMaxMg).toBe(1150); // 2300 × 0.5
    expect([t.sugarMaxPct, t.carbMinPct, t.carbMaxPct]).toEqual([20, 50, 65]);
  });
  it("남자만이면 남자 기준", () => {
    expect(computeTargets({ male: 10, female: 0, mealRatio: 0.5, ageGroup: "19-29" }).kcal).toBe(1300);
  });
  it("영양사 수정값이 우선", () => {
    expect(computeTargets({ male: 1, female: 0, mealRatio: 0.5, overrides: { kcal: 800 } }).kcal).toBe(800);
  });
  it("인원 0명은 오류", () => {
    expect(() => computeTargets({ male: 0, female: 0, mealRatio: 0.5 })).toThrow();
  });
});

describe("evaluateMetrics", () => {
  it("5개 지표를 계산하고 판정한다", () => {
    const fs = [F("a", "rice", 600, 100, 10, 6, 500), F("b", "main", 400, 30, 20, 5, 900)];
    const { totals, metrics } = evaluateMetrics(fs, T);
    expect(totals).toEqual({ kcal: 1000, carbG: 130, sugarG: 30, fiberG: 11, sodiumMg: 1400 });
    const m = Object.fromEntries(metrics.map((x) => [x.key, x]));
    expect(m.sugar.value).toBe(12); // 30×4/1000
    expect(m.sugar.verdict).toBe("ok");
    expect(m.carb.value).toBe(52); // 130×4/1000
    expect(m.carb.verdict).toBe("ok");
    expect(m.fiber.verdict).toBe("ok");
    expect(m.sodium.verdict).toBe("over");
    expect(m.kcal.verdict).toBe("ok");
  });
  it("값이 없는 음식이 있으면 판정 불가(unknown)", () => {
    const { metrics } = evaluateMetrics([F("a", "rice", 600, 100, null, null, 0)], T);
    const m = Object.fromEntries(metrics.map((x) => [x.key, x]));
    expect(m.sugar.verdict).toBe("unknown");
    expect(m.fiber.verdict).toBe("unknown");
  });
  it("탄수화물 비율 상한 초과, 식이섬유 미달", () => {
    const { metrics } = evaluateMetrics([F("a", "rice", 1000, 200, 0, 2, 0)], T);
    const m = Object.fromEntries(metrics.map((x) => [x.key, x]));
    expect(m.carb.verdict).toBe("over"); // 80%
    expect(m.fiber.verdict).toBe("under");
  });
});

describe("resolveDay / validateWeek", () => {
  it("없는 ID, 역할 불일치, 개수 부족을 잡는다", () => {
    const bad: DayMenu = { day: "월", items: [{ id: "X9", role: "rice" }, { id: "S1", role: "main" }] };
    const { errors } = resolveDay(bad, idx);
    expect(errors.some((e) => e.includes("X9"))).toBe(true);
    expect(errors.some((e) => e.includes("자리에 놓임"))).toBe(true);
    expect(errors.some((e) => e.includes("밥 1개가 필요한데 0개"))).toBe(true);
  });
  it("3일 이내 국·주찬·부찬 반복을 뒤 요일 문제로 잡는다", () => {
    const week = [menu("월", ["R1", "S1", "M2", "D1", "D2", "K1"]), menu("화", ["R1", "S1", "M3", "D3", "D4", "K1"])];
    const res = validateWeek(week, idx, T, { rules: { repeatDays: 3, protein: "off" } });
    expect(res[0].errors).toEqual([]);
    expect(res[1].errors.some((e) => e.includes("월요일과 3일 이내 반복"))).toBe(true);
  });
  it("dayIssues: includeAux=false 면 보조 지표 위반은 무시", () => {
    const [d] = validateWeek([menu("월", ["R1", "S1", "M2", "D1", "D2", "K1"])], idx, { ...T, sodiumMaxMg: 100 });
    expect(dayIssues(d, false).some((x) => x.includes("나트륨"))).toBe(false);
    expect(dayIssues(d, true).some((x) => x.includes("나트륨"))).toBe(true);
  });
});
