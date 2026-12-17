import { describe, expect, it } from "vitest";
import type { AgentResult } from "@/lib/agent";
import { applySwap, swapOptions } from "@/lib/swap";
import type { DayResult, Food } from "@/lib/types";

const F = (id: string, role: Food["role"], kcal = 100, sodiumMg = 100): Food => ({ id, name: id, role, servingG: 100, kcal, carbG: 15, sugarG: 1, fiberG: 3, sodiumMg });
const foods = [F("R", "rice", 300), F("S1", "soup", 100, 900), F("S2", "soup"), F("S3", "soup"), F("M1", "main"), F("D1", "side"), F("D2", "side"), F("K", "kimchi")];
const day = (d: DayResult["day"], ids: string[]): DayResult => ({ day: d, foods: ids.map((i) => foods.find((f) => f.id === i)!), totals: { kcal: 0, carbG: 0, sugarG: 0, fiberG: 0, sodiumMg: 0 }, metrics: [], errors: [] });
const r = {
  input: { male: 1, female: 0, rules: { repeatDays: 3, protein: "off" } },
  targets: { kcal: null, kcalTolerancePct: 10, fiberMinG: null, sugarMaxPct: null, carbMinPct: null, carbMaxPct: null, sodiumMaxMg: 1200 },
  days: [day("월", ["R", "S1", "M1", "D1", "D2", "K"]), day("화", ["R", "S2", "M1", "D1", "D2", "K"])],
} as unknown as AgentResult;

describe("메뉴 바꾸기", () => {
  it("같은 역할 후보만, 문제 적은 순으로 준다 (S2는 화요일과 반복이라 뒤로)", () => {
    const o = swapOptions(r, foods, "월", "S1");
    expect(o.map((x) => x.id)).toEqual(["S3", "S2"]);
    expect(o[0].dayIssues).toEqual([]);
  });
  it("바꾸면 한 주를 다시 검증한다 (나트륨 초과가 풀림)", () => {
    const n = applySwap(r, foods, "월", "S1", "S3");
    expect(n.days[0].foods.map((f) => f.id)).toContain("S3");
    expect(n.days[0].metrics.find((m) => m.key === "sodium")?.verdict).toBe("ok");
  });
  it("역할이 다른 음식으로는 못 바꾼다", () => {
    expect(() => applySwap(r, foods, "월", "S1", "M1")).toThrow();
  });
});
