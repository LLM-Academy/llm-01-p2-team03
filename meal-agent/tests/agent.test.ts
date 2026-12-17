import { describe, expect, it } from "vitest";
import { runAgent, MAX_RECOMPOSE } from "@/lib/agent";
import type { Composer, ComposeRequest } from "@/lib/compose";
import { toDayMenus } from "@/lib/compose";
import type { DayMenu, FoodDb } from "@/lib/types";
import { DAYS } from "@/lib/types";
import { foods } from "./fixtures";

const db: FoodDb = { source: "test", builtAt: "", count: foods.length, foods };

/** 매번 같은 식단(월요일에 당류 많은 M1)을 내는 조합기 → 재조합해도 안 고쳐짐 */
class StubbornComposer implements Composer {
  name = "stubborn";
  calls: ComposeRequest[] = [];
  async compose(req: ComposeRequest): Promise<DayMenu[]> {
    this.calls.push(req);
    const days = req.redo ? req.redo.map((r) => r.day) : [...DAYS];
    return days.map((day) => {
      const i = DAYS.indexOf(day);
      return {
        day,
        items: [
          { id: "R2", role: "rice" }, { id: `S${i + 2}`, role: "soup" }, { id: day === "월" ? "M1" : `M${i + 2}`, role: "main" },
          { id: `D${i * 2 + 1}`, role: "side" }, { id: `D${i * 2 + 2}`, role: "side" }, { id: "K1", role: "kimchi" },
        ],
      };
    });
  }
}

/** 처음엔 월요일에 M1, 재조합 요청을 받으면 M2 로 고치는 조합기 */
class FixingComposer extends StubbornComposer {
  async compose(req: ComposeRequest) {
    const out = await super.compose(req);
    if (req.redo) for (const d of out) d.items = d.items.map((it) => (it.id === "M1" ? { ...it, id: "M2" } : it));
    return out;
  }
}

// 테스트 목표: 당류만 걸리게 넉넉히 잡는다
// 테스트 음식은 이름이 ID라 주재료가 없다 → 단백질 검사는 끈다 (규칙 자체는 rules.test.ts)
const input = { male: 1, female: 0, mealRatio: 0.5, overrides: { kcal: 650, kcalTolerancePct: 100, fiberMinG: 1, sodiumMaxMg: 5000, carbMinPct: 0, carbMaxPct: 100 }, rules: { repeatDays: 5, protein: "off" as const } };

describe("runAgent", () => {
  it("끝내 못 고치면 재조합은 최대 2회, 남은 문제는 remaining 으로 나온다", async () => {
    const c = new StubbornComposer();
    const r = await runAgent(input, db, c, { seed: 1 });
    expect(c.calls.length).toBe(1 + MAX_RECOMPOSE);
    expect(c.calls[1].redo?.map((x) => x.day)).toEqual(["월"]); // 문제 요일만 다시 짠다
    expect(r.remaining.map((x) => x.day)).toEqual(["월"]);
    expect(r.days.find((d) => d.day === "월")!.metrics.find((m) => m.key === "sugar")!.verdict).toBe("over");
    expect(r.attempts.length).toBe(3);
  });
  it("재조합으로 고치면 거기서 멈춘다", async () => {
    const c = new FixingComposer();
    const r = await runAgent(input, db, c, { seed: 1 });
    expect(c.calls.length).toBe(2);
    expect(r.remaining).toEqual([]);
  });
  it("지난주 확정 식단을 조합기에 넘기고, 주를 넘는 반복도 잡는다", async () => {
    const c = new FixingComposer();
    // 월요일 국은 S2. 지난주 금요일에도 S2 → 3일 규칙 위반
    const history = [{ savedAt: "t", days: [{ day: "금" as const, foods: [{ id: "S2", name: "S2", role: "soup" as const }] }] }];
    const r = await runAgent({ ...input, rules: { repeatDays: 3, protein: "off" as const }, history }, db, c, { seed: 1 });
    expect(c.calls[0].lastWeek?.days[0].day).toBe("금");
    expect(r.attempts[0].violations.find((v) => v.day === "월")?.issues.some((x) => x.includes("지난주 금요일"))).toBe(true);
  });
});

describe("toDayMenus", () => {
  it("note 에 숫자가 있으면 버린다", () => {
    const m = toDayMenus({ days: [{ day: "월", rice: "R1", soup: "S1", main: "M1", sides: ["D1", "D2"], kimchi: "K1", note: "열량 600kcal" }] });
    expect(m[0].note).toBeUndefined();
    expect(m[0].items.length).toBe(6);
  });
});
