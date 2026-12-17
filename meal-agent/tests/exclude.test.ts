import { describe, expect, it } from "vitest";
import { loadFoodDb } from "../lib/foods";
import { excludeBlock, findByName, MIN_LEFT, parseExcluded } from "../lib/exclude";
import { swapOptions } from "../lib/swap";
import { runAgent } from "../lib/agent";
import { MockComposer } from "../lib/mockCompose";
import { pickFruits, type KamisRow } from "../lib/price";

const foods = loadFoodDb().foods;

describe("쓰지 않을 메뉴", () => {
  it("이름 일부로 하나만 걸리면 찾고, 여럿이면 목록을 알려 준다", () => {
    expect(findByName(foods, "가오리회무침")).toMatchObject({ food: { name: "가오리회무침" } });
    expect(findByName(foods, "가자미")).toMatchObject({ error: expect.stringMatching(/^여러 개예요: /) });
    expect(findByName(foods, "없는메뉴xyz")).toEqual({ error: "메뉴 DB에 없어요" });
  });

  it("이미 뺀 메뉴, 최소 개수 아래로는 못 뺀다", () => {
    const id = foods.find((f) => f.role === "main")!.id;
    expect(excludeBlock(foods, new Set([id]), id)).toBe("이미 뺀 메뉴예요");
    const mains = foods.filter((f) => f.role === "main");
    const ex = new Set(mains.slice(0, mains.length - MIN_LEFT.main).map((f) => f.id));
    expect(excludeBlock(foods, ex, mains[mains.length - 1].id)).toBe("'주찬'은(는) 최소 5개가 남아야 해서 더 뺄 수 없어요.");
    expect(parseExcluded(["a", "a", 3, "b"])).toEqual(["a", "b"]);
  });

  it("뺀 메뉴는 새로 짠 식단과 바꾸기 후보에 나오지 않는다", async () => {
    const r0 = await runAgent({ male: 50, female: 50, mealRatio: 0.5 }, { source: "t", builtAt: "", count: 0, foods }, new MockComposer(7), { seed: 7 });
    const target = r0.days[0].foods.find((f) => f.role === "main")!;
    const all = loadFoodDb();
    const r1 = await runAgent({ male: 50, female: 50, mealRatio: 0.5, excluded: [target.id] },
      { ...all, foods: all.foods.filter((f) => f.id !== target.id) }, new MockComposer(7), { seed: 7 });
    expect(r1.days.flatMap((d) => d.foods.map((f) => f.id))).not.toContain(target.id);
    const side = r1.days[0].foods.find((f) => f.role === "main")!;
    const opts = swapOptions({ ...r1, input: { ...r1.input, excluded: [target.id] } }, foods, "월", side.id, 999);
    expect(opts.map((o) => o.id)).not.toContain(target.id);
  });
});

describe("후식 과일 추천", () => {
  const row = (o: Partial<KamisRow>): KamisRow => ({ exmn_ymd: "20261210", item_nm: "사과", vrty_nm: "후지", grd_nm: "상품", unit: "kg", unit_sz: "1", mrkt_nm: "A", exmn_dd_prc: "30,000", exmn_dd_cnvs_prc: "8,000", ...o });
  it("품목마다 단가를 골라 kg당 싼 순으로, 최근 조사일만 쓴다", () => {
    const r = pickFruits([
      row({}), row({ item_nm: "감귤", vrty_nm: "노지", exmn_dd_cnvs_prc: "4,000" }),
      row({ item_nm: "감귤", vrty_nm: "노지", exmn_ymd: "20261201", exmn_dd_cnvs_prc: "1,000" }),
    ]);
    expect(r.map((e) => [e.ingredient, e.perUnit, e.unitLabel])).toEqual([["감귤", 4000, "kg"], ["사과", 8000, "kg"]]);
  });
  it("개 단위는 1개당으로 나눠 개당끼리 먼저, kg당은 그 뒤에. 포기 등 다른 단위는 뺀다 (실제 응답 단위)", () => {
    const r = pickFruits([
      row({ unit: "개", unit_sz: "10", exmn_dd_prc: "17,000", exmn_dd_cnvs_prc: "17,000" }),
      row({ item_nm: "감귤", vrty_nm: "노지", grd_nm: "M과", unit: "개", unit_sz: "10", exmn_dd_prc: "3,500", exmn_dd_cnvs_prc: "3,500" }),
      row({ item_nm: "파인애플", vrty_nm: "수입", unit: "개", unit_sz: "1", exmn_dd_prc: "6,000", exmn_dd_cnvs_prc: "6,000" }),
      row({ item_nm: "바나나", vrty_nm: "수입", unit: "g", unit_sz: "100", exmn_dd_prc: "350", exmn_dd_cnvs_prc: "3,500" }),
      row({ item_nm: "수박", vrty_nm: "-", unit: "통", unit_sz: "1", exmn_dd_prc: "20,000", exmn_dd_cnvs_prc: "20,000" }),
    ]);
    expect(r.map((e) => [e.ingredient, e.perUnit, e.unitLabel])).toEqual([["감귤", 350, "개"], ["사과", 1700, "개"], ["파인애플", 6000, "개"], ["바나나", 3500, "kg"]]);
  });
});
