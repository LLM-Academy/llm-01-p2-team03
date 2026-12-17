import { describe, expect, it } from "vitest";
import ingredients from "../data/ingredients.json";
import { pickPrice, priceText, shortDate, type KamisRow, type PriceRule } from "../lib/price";
import { buildSnapshot, FRUIT_ITEMS, priceRules } from "../lib/priceStore";

const row = (over: Partial<KamisRow>): KamisRow =>
  ({ exmn_ymd: "20261210", item_nm: "호박", vrty_nm: "애호박", grd_nm: "상품", unit: "g", unit_sz: "100", mrkt_nm: "A마트", exmn_dd_prc: "600", exmn_dd_cnvs_prc: "6,000", ...over });

describe("KAMIS 조사 가격에서 단가 고르기", () => {
  const rule: PriceRule = { ingredient: "호박", rep: "애호박", ctgry: "200", item: "224", vrty: "애호박" };

  it("가장 최근 조사일의 시장 평균을 kg당으로 쓴다", () => {
    const r = pickPrice([
      row({ mrkt_nm: "A마트", exmn_dd_cnvs_prc: "6,000" }), row({ mrkt_nm: "B시장", exmn_dd_cnvs_prc: "5,000" }),
      row({ exmn_ymd: "20261209", exmn_dd_cnvs_prc: "9,000" }),
    ], rule);
    expect(r).toEqual({ ingredient: "호박", rep: "애호박", perUnit: 5500, unitLabel: "kg", title: "호박 · 애호박 · 상품", date: "20261210", markets: ["A마트", "B시장"] });
    expect(priceText(r as never)).toBe("kg당 5,500원");
    expect(shortDate("20261210")).toBe("12/10");
  });

  it("품종 조건에 안 맞는 줄과 가격이 빈 줄은 뺀다", () => {
    const r = pickPrice([row({ vrty_nm: "쥬키니", exmn_dd_cnvs_prc: "1,000" }), row({ exmn_dd_prc: "-", exmn_dd_cnvs_prc: "-" }), row({ exmn_dd_cnvs_prc: "7,000" })], rule);
    expect(r).toMatchObject({ perUnit: 7000, markets: ["A마트"] });
  });

  it("등급이 여럿이면 '상품'을 쓴다", () => {
    const r = pickPrice([row({ grd_nm: "중품", exmn_dd_cnvs_prc: "3,000" }), row({ grd_nm: "중품", mrkt_nm: "B", exmn_dd_cnvs_prc: "3,000" }), row({ exmn_dd_cnvs_prc: "6,000" })], rule);
    expect(r).toMatchObject({ perUnit: 6000, title: "호박 · 애호박 · 상품" });
  });

  it("kg 환산 가격이 없으면 조사 단위당 가격을 쓴다", () => {
    const r = pickPrice([row({ item_nm: "배추", vrty_nm: "가을", unit: "포기", unit_sz: "1", exmn_dd_prc: "2,800", exmn_dd_cnvs_prc: "" })], { ingredient: "배추", rep: "배추", ctgry: "200", item: "211" });
    expect(r).toMatchObject({ perUnit: 2800, unitLabel: "포기" });
    expect(pickPrice([row({ unit: "g", unit_sz: "100", exmn_dd_cnvs_prc: "0" })], rule)).toMatchObject({ unitLabel: "100g" });
  });

  it("개·포기 단위는 kg 환산 칸에 값이 있어도 kg당으로 쓰지 않는다 (실제 응답: 환산 칸 = 원래 가격)", () => {
    const r = pickPrice([row({ unit: "개", unit_sz: "1", exmn_dd_prc: "2000", exmn_dd_cnvs_prc: "2000" }), row({ mrkt_nm: "B", unit: "개", unit_sz: "1", exmn_dd_prc: "1280", exmn_dd_cnvs_prc: "1280" })], rule);
    expect(r).toMatchObject({ perUnit: 1640, unitLabel: "개" });
    expect(pickPrice([row({ item_nm: "오이", vrty_nm: "다다기계통", unit: "개", unit_sz: "10", exmn_dd_prc: "10000", exmn_dd_cnvs_prc: "10000" })], { ingredient: "오이", rep: "오이" })).toMatchObject({ perUnit: 10000, unitLabel: "10개" });
  });

  it("쓸 줄이 없으면 이유를 돌려준다", () => {
    expect(pickPrice([], rule)).toEqual({ failed: "최근 조사 가격이 없음" });
    expect(pickPrice([row({ vrty_nm: "쥬키니" })], rule)).toEqual({ failed: "조건에 맞는 조사 가격이 없음" });
  });
});

describe("품목 대응표", () => {
  it("주재료 사전의 모든 재료가 하나씩 있다", () => {
    expect(priceRules.map((r) => r.ingredient).sort()).toEqual(ingredients.rules.map((r) => r.name).sort());
  });
  it("품목 코드가 있으면 부류 코드도 있고, 없으면 이유가 적혀 있다", () => {
    expect(priceRules.filter((r) => (r.item ? !r.ctgry : !r.note)).map((r) => r.ingredient)).toEqual([]);
  });
  it("저장본: 찾은 재료는 entries, 코드 없는 재료와 못 찾은 재료는 failed (코드 없는 재료는 조회하지 않는다)", async () => {
    const rules: PriceRule[] = [
      { ingredient: "감자", rep: "감자", ctgry: "100", item: "152" },
      { ingredient: "무", rep: "무", ctgry: "200", item: "231" },
      { ingredient: "두부", rep: "두부", note: "코드 미확인" },
    ];
    const asked: string[] = [];
    const snap = await buildSnapshot(async (r) => { asked.push(r.ingredient); return r.item === "152" ? [row({ item_nm: "감자", exmn_dd_cnvs_prc: "4,000" })] : []; }, rules, 0);
    expect(asked.slice(0, 2)).toEqual(["감자", "무"]); // 그 뒤는 후식 과일 추천용 과일 품목별 조회
    expect(asked.slice(2)).toEqual(Object.values(FRUIT_ITEMS));
    expect(snap.entries["감자"].perUnit).toBe(4000);
    expect(snap.failed).toEqual([{ ingredient: "무", reason: "최근 조사 가격이 없음" }, { ingredient: "두부", reason: "코드 미확인" }]);
  });
});
