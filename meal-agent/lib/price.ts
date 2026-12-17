// 주재료 단가: KAMIS(한국농수산식품유통공사 농산물유통정보)의 대전 소매 조사 가격.
// 발주 사이트 가격이 아니다. 네이버 쇼핑 검색(2026-07-31 종료)·11번가(판매자 전용)·식봄·배민상회(자동 요청 차단)는
// 쓸 수 없어 공공 조사 가격으로 바꿨다 (2026-12-10, 기록_버전·실패노트.md).
// 급식 계약 단가가 아니다. 1인 재료량 데이터가 없어 한 끼 금액은 계산하지 않는다.

/** 공공데이터포털 '일별 도,소매 가격정보' 응답의 한 줄 (쓰는 항목만) */
export interface KamisRow {
  exmn_ymd: string;
  item_nm: string;
  vrty_nm?: string;
  grd_nm?: string;
  unit?: string;
  unit_sz?: string;
  mrkt_nm?: string;
  /** 조사일 가격 (조사 단위 기준) */
  exmn_dd_prc?: string;
  /** 조사일 kg 환산 가격. 환산할 수 없는 품목은 비어 있다 */
  exmn_dd_cnvs_prc?: string;
}

/** 주재료 하나가 KAMIS 어느 품목인지 (data/priceItems.json) */
export interface PriceRule {
  /** data/ingredients.json 의 주재료 이름 */
  ingredient: string;
  /** 대표로 삼은 품목 (예: 생선 → 고등어). 화면에 그대로 보여 준다 */
  rep: string;
  /** 부류 코드 (100 식량작물, 200 채소류, 300 특용작물, 600 수산물) */
  ctgry?: string;
  /** 품목 코드. 없으면 조회하지 않고 '단가 없음' */
  item?: string;
  /** 품종명에 이 말이 들어간 줄만 쓴다 (예: 호박 → 애호박) */
  vrty?: string;
  /** item 이 없는 이유 */
  note?: string;
}

export interface PriceEntry {
  ingredient: string;
  rep: string;
  /** 단위당 가격 (원). 조사 시장들의 평균 */
  perUnit: number;
  /** "kg" 또는 조사 단위 (예: "포기") */
  unitLabel: string;
  /** 조사 품목 (품목 · 품종 · 등급) */
  title: string;
  /** 조사일 (YYYYMMDD) */
  date: string;
  /** 가격을 조사한 시장 */
  markets: string[];
}

export interface PriceSnapshot {
  source: string;
  fetchedAt: string;
  entries: Record<string, PriceEntry>;
  failed: { ingredient: string; reason: string }[];
  /** 후식 과일 후보: KAMIS 과일류(부류 400) 대전 소매 조사 가격, kg당 싼 순. 받지 못했으면 없음 */
  fruits?: PriceEntry[];
  /** 과일 가격을 받지 못한 이유 */
  fruitError?: string;
}

const num = (s?: string) => Number(String(s ?? "").replace(/,/g, ""));

/**
 * 한 품목의 조사 가격 줄들에서 단가를 고른다.
 * 1) 가장 최근 조사일  2) 품종·등급이 여럿이면 '상품' 등급, 그다음 조사 시장이 많은 것
 * 3) 그 시장들의 평균. 조사 단위가 g·kg이면 kg 환산 가격으로 kg당, 개·포기·마리 등이면 조사 단위당.
 *    (실제 응답 확인, 2026-12-10: 개·포기 단위 품목도 kg 환산 칸에 원래 가격이 그대로 들어 있어 환산값이 아니다)
 */
export function pickPrice(rows: KamisRow[], rule: PriceRule): PriceEntry | { failed: string } {
  const ok = rows.filter((r) => num(r.exmn_dd_prc) > 0 && (!rule.vrty || (r.vrty_nm ?? "").includes(rule.vrty)));
  if (!ok.length) return { failed: rows.length ? "조건에 맞는 조사 가격이 없음" : "최근 조사 가격이 없음" };
  const date = ok.reduce((d, r) => (r.exmn_ymd > d ? r.exmn_ymd : d), "");
  const groups = new Map<string, KamisRow[]>();
  for (const r of ok) {
    if (r.exmn_ymd !== date) continue;
    const k = `${r.vrty_nm ?? ""}|${r.grd_nm ?? ""}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const score = (g: KamisRow[]) => (g[0].grd_nm === "상품" ? 1000 : 0) + g.length;
  const best = [...groups.values()].reduce((a, b) => (score(b) > score(a) ? b : a));
  const perKg = best.every((r) => /^(g|kg)$/i.test((r.unit ?? "").trim()) && num(r.exmn_dd_cnvs_prc) > 0);
  const avg = best.reduce((s, r) => s + num(perKg ? r.exmn_dd_cnvs_prc : r.exmn_dd_prc), 0) / best.length;
  const f = best[0];
  const size = f.unit_sz && f.unit_sz !== "1" ? f.unit_sz : "";
  return {
    ingredient: rule.ingredient, rep: rule.rep,
    perUnit: Math.round(avg), unitLabel: perKg ? "kg" : `${size}${f.unit ?? ""}` || "단위",
    title: [f.item_nm, f.vrty_nm, f.grd_nm].filter((s) => s && s !== "-").join(" · "),
    date, markets: [...new Set(best.map((r) => r.mrkt_nm).filter((m): m is string => !!m))],
  };
}

/** 화면 표시용: "kg당 9,800원" */
export function priceText(e: Pick<PriceEntry, "perUnit" | "unitLabel">): string {
  return `${e.unitLabel}당 ${e.perUnit.toLocaleString("ko-KR")}원`;
}

/** "20261210" → "12/10" */
export function shortDate(ymd: string): string {
  return ymd.length === 8 ? `${Number(ymd.slice(4, 6))}/${Number(ymd.slice(6))}` : ymd;
}

/**
 * 후식 과일 추천: 과일 품목들의 조사 줄에서 품목마다 단가를 고른다.
 * 대전 소매 과일은 대부분 '10개'·'5개'·'1개' 단위라 kg으로 비교할 수 없다(2026-12-10 실제 응답).
 * 그래서 개 단위는 1개당으로 나누고, g·kg 단위는 kg당으로 둔다. 개당끼리, kg당끼리 싼 순으로 (개당 먼저).
 * 개당 가격은 과일 크기가 달라 1인분 가격이 아니다. 가격만 본 것이고 제철·당류는 따지지 않는다.
 */
export function pickFruits(rows: KamisRow[]): PriceEntry[] {
  const byItem = new Map<string, KamisRow[]>();
  for (const r of rows) if (r.item_nm) byItem.set(r.item_nm, [...(byItem.get(r.item_nm) ?? []), r]);
  const out: PriceEntry[] = [];
  for (const [name, rs] of byItem) {
    const e = pickPrice(rs, { ingredient: name, rep: name });
    if ("failed" in e) continue;
    const pcs = e.unitLabel.match(/^(\d*)개$/);
    if (pcs) out.push({ ...e, perUnit: Math.round(e.perUnit / (Number(pcs[1]) || 1)), unitLabel: "개" });
    else if (e.unitLabel === "kg") out.push(e);
  }
  const rank = (e: PriceEntry) => (e.unitLabel === "개" ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b) || a.perUnit - b.perUnit);
}
