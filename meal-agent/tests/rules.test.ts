import { describe, expect, it } from "vitest";
import { ingredientsOf, hasProtein } from "@/lib/ingredients";
import { proteinIssues, repeatIssues, sameIngredientIssues } from "@/lib/validate";
import type { ConfirmedWeek, Day, Food } from "@/lib/types";

const N = (id: string, role: Food["role"], name = id): Food => ({ id, name, role, servingG: 100, kcal: 100, carbG: 10, sugarG: 1, fiberG: 1, sodiumMg: 100 });
const week = (...rows: [Day, Food[]][]) => rows.map(([day, foods]) => ({ day, foods }));

describe("주재료 사전 (메뉴 이름)", () => {
  it("이름에 드러난 주재료를 뽑는다", () => {
    expect(ingredientsOf("제육볶음")).toEqual(["돼지고기"]);
    expect(ingredientsOf("김치찌개(참치)")).toEqual(["생선", "김치"]);
    expect(ingredientsOf("곰탕")).toEqual(["소고기"]);
  });
  it("검수에서 찾은 잘못된 매칭을 막는다", () => {
    expect(ingredientsOf("가오리회무침")).toEqual(["생선"]); // 오리 아님
    expect(ingredientsOf("돼지고기 장조림")).toEqual(["돼지고기"]); // 소고기 아님
    expect(ingredientsOf("닭곰탕")).toEqual(["닭고기"]);
    expect(ingredientsOf("열무나물(된장)")).toEqual(["열무"]); // 무 아님
    expect(ingredientsOf("양배추 샐러드")).toEqual(["양배추"]); // 배추 아님
  });
  it("이름에 재료가 없으면 빈 목록(재료 미상)", () => {
    expect(ingredientsOf("팔보채")).toEqual([]);
  });
  it("단백질: 동물성 / 두부·콩 인정", () => {
    expect(hasProtein({ name: "두부조림" }, false)).toBe(false);
    expect(hasProtein({ name: "두부조림" }, true)).toBe(true);
    expect(hasProtein({ name: "고등어구이" }, false)).toBe(true);
  });
});

describe("N일 이내 같은 메뉴 금지", () => {
  const A = N("A", "main", "제육볶음");
  it("3일: 월→수는 위반, 월→목은 허용", () => {
    expect(repeatIssues(week(["월", [A]], ["수", [A]]), 3).get("수")?.[0]).toMatch(/월요일과 3일 이내 반복$/);
    expect(repeatIssues(week(["월", [A]], ["목", [A]]), 3).size).toBe(0);
  });
  it("5일로 바꾸면 월→목도 위반", () => {
    expect(repeatIssues(week(["월", [A]], ["목", [A]]), 5).has("목")).toBe(true);
  });
  it("지난주 확정 식단까지 이어서 센다 (지난주 목 → 이번 주 월 = 2일 간격)", () => {
    const last: ConfirmedWeek = { savedAt: "x", days: [{ day: "목", foods: [{ id: "A", name: "제육볶음", role: "main" }] }] };
    expect(repeatIssues(week(["월", [A]]), 3, last).get("월")?.[0]).toMatch(/지난주 목요일/);
    expect(repeatIssues(week(["화", [A]]), 3, last).size).toBe(0); // 3일 간격
  });
  it("밥·김치는 검사하지 않는다", () => {
    const R = N("R", "rice"), K = N("K", "kimchi");
    expect(repeatIssues(week(["월", [R, K]], ["화", [R, K]]), 3).size).toBe(0);
  });
});

describe("한 끼 같은 주재료 반찬 금지", () => {
  it("주찬·부찬에 같은 주재료가 2개면 위반", () => {
    expect(sameIngredientIssues([N("a", "main", "제육볶음"), N("b", "side", "소시지볶음")])[0]).toMatch(/돼지고기/);
  });
  it("국은 반찬이 아니라 세지 않는다", () => {
    expect(sameIngredientIssues([N("a", "soup", "김치찌개(돼지고기)"), N("b", "main", "제육볶음")])).toEqual([]);
  });
});

describe("매끼 단백질", () => {
  const day = [N("a", "soup", "미역국"), N("b", "main", "두부조림"), N("c", "side", "시금치나물")];
  it("동물성 필수면 두부 주찬만으로는 위반", () => expect(proteinIssues(day, "animal")).toHaveLength(1));
  it("두부·콩 인정이면 통과", () => expect(proteinIssues(day, "plant")).toHaveLength(0));
  it("검사 안 함", () => expect(proteinIssues(day, "off")).toHaveLength(0));
});

describe("모의 조합기 영양 점수", () => {
  it("기준을 모두 지키면 0, 나트륨을 넘으면 넘은 비율만큼", async () => {
    const { nutritionGap } = await import("@/lib/mockCompose");
    const t = { kcal: 600, kcalTolerancePct: 10, fiberMinG: 5, sugarMaxPct: 20, carbMinPct: 50, carbMaxPct: 65, sodiumMaxMg: 1000 };
    const f = (sodiumMg: number): Food => ({ id: "x", name: "x", role: "rice", servingG: 1, kcal: 600, carbG: 90, sugarG: 5, fiberG: 6, sodiumMg });
    expect(nutritionGap([f(800)], t)).toBe(0);
    expect(nutritionGap([f(1500)], t)).toBeCloseTo(0.5);
  });
});
