// 특식 레시피 에이전트가 쓸 수 있는 재료 목록과 참고 레시피 (2026-12-15).
// 급식 재료: data/yori_ingredients.json (scripts/build-yori-nutrition.py 가 만든다. 식약처 성분표 100 g 값 + 급식 레시피의 1인 g 범위)
// CJ 저당 제품: data/cj_low_sugar.json (제품 라벨 표시값)
// 참고 레시피: data/yori_nutrition.json (일반산업체 급식 레시피, 계산에서 빠지지 않은 것만)
import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface Per100 {
  kcal: number | null;
  sodiumMg: number | null;
  sugarG: number | null;
  carbG: number | null;
  proteinG: number | null;
  fatG: number | null;
}

export interface CatalogItem {
  name: string;
  kind: "급식 재료" | "CJ 저당 제품";
  /** 급식 재료 코드. 앞 두 자리가 갈래 (06 채소, 16 양념) */
  code?: string;
  /** 100 g당 값. 성분표에 짝이 없으면 null */
  per100: Per100 | null;
  /** 급식 레시피에서 쓰인 1인 g 최댓값. 자료가 없으면 null */
  gMax: number | null;
  /** 원/g. 자료가 없으면 null (CJ 제품은 급식 납품 단가를 모르므로 null) */
  wonPerG: number | null;
  /** CJ 제품만: 소매 판매가 원/g (CJ더마켓 2026-12-15). 급식 납품 단가가 아니라 참고로만 보여 준다 */
  retailWonPerG?: number;
  /** CJ 제품만: 이 제품으로 바꿔야 하는 재료 이름 정규식 */
  replaces?: RegExp;
}

export interface RefRecipe {
  name: string;
  typ: string;
  /** 재료 이름 → 1인 g */
  grams: Record<string, number>;
}

export interface Catalog {
  items: Map<string, CatalogItem>;
  cj: CatalogItem[];
  /** 급식 레시피 한 접시 총량(g) 범위 */
  totalG: { min: number; max: number };
  refs: RefRecipe[];
  /** 참고 레시피 건수 (발표·결과 표시용. 실제로 센 값) */
  refCount: number;
  /** 급식 레시피에 있는 조리 유형 (클로드는 이 안에서만 고른다) */
  cookTypes: string[];
}

interface RawIng {
  code?: string;
  per100: Record<string, number | null> | null;
  gMax: number | null;
  wonPerG: number | null;
}

function readJson<T>(dir: string, file: string): T {
  return JSON.parse(readFileSync(join(dir, file), "utf-8")) as T;
}

export function loadCatalog(dataDir = join(process.cwd(), "data")): Catalog {
  const raw = readJson<{ totalG: { min: number; max: number }; ingredients: Record<string, RawIng> }>(dataDir, "yori_ingredients.json");
  const items = new Map<string, CatalogItem>();
  for (const [name, r] of Object.entries(raw.ingredients)) {
    const p = r.per100;
    items.set(name, {
      name,
      kind: "급식 재료",
      code: r.code,
      per100: p && {
        kcal: p["에너지(kcal)"],
        sodiumMg: p["나트륨(mg)"],
        sugarG: p["당류(g)"],
        carbG: p["탄수화물(g)"],
        proteinG: p["단백질(g)"],
        fatG: p["지방(g)"],
      },
      gMax: r.gMax,
      wonPerG: r.wonPerG,
    });
  }

  const cjRaw = readJson<{ products: { name: string; replaces: string; kcal: number; sodiumMg: number; sugarG: number; carbG: number; fatG?: number; proteinG?: number; retail?: { won: number; grams: number } }[] }>(dataDir, "cj_low_sugar.json");
  const cj: CatalogItem[] = [];
  for (const p of cjRaw.products) {
    const replaces = new RegExp(p.replaces);
    // 1인 g 상한: 이 제품이 대신하는 급식 재료들의 상한 중 가장 큰 값. 대신하는 재료의 자료가 없으면 null
    let gMax: number | null = null;
    for (const it of items.values()) if (replaces.test(it.name) && it.gMax !== null) gMax = Math.max(gMax ?? 0, it.gMax);
    const item: CatalogItem = {
      name: p.name,
      kind: "CJ 저당 제품",
      per100: { kcal: p.kcal, sodiumMg: p.sodiumMg, sugarG: p.sugarG, carbG: p.carbG, proteinG: p.proteinG ?? 0, fatG: p.fatG ?? 0 },
      gMax,
      wonPerG: null,
      ...(p.retail ? { retailWonPerG: p.retail.won / p.retail.grams } : {}),
      replaces,
    };
    cj.push(item);
    items.set(item.name, item);
  }

  const nut = readJson<Record<string, { name: string; typ: string; grams: Record<string, number>; exclude: string }>>(dataDir, "yori_nutrition.json");
  const refs = Object.values(nut)
    .filter((r) => !r.exclude)
    .map((r) => ({ name: r.name, typ: r.typ, grams: r.grams }));

  return { items, cj, totalG: raw.totalG, refs, refCount: refs.length, cookTypes: [...new Set(refs.map((r) => r.typ))] };
}

/** 이 급식 재료를 대신할 CJ 저당 제품. 없으면 undefined */
export function cjFor(cat: Catalog, name: string): CatalogItem | undefined {
  const it = cat.items.get(name);
  if (it?.kind === "CJ 저당 제품") return undefined;
  return cat.cj.find((p) => p.replaces!.test(name));
}

/** 클로드에 보내는 재료 표. 당류 값과 1인 g 상한이 모두 있는 재료만 보낸다 (없는 재료를 쓰면 "판정 불가"가 되므로) */
export function catalogText(cat: Catalog): string {
  const lines = ["이름|1인 g 상한|100g당 당류 g|바꿀 CJ 제품"];
  for (const it of cat.items.values()) {
    if (it.kind !== "급식 재료" || !it.per100 || it.per100.sugarG === null || it.gMax === null) continue;
    lines.push([it.name, it.gMax, it.per100.sugarG, cjFor(cat, it.name)?.name ?? ""].join("|"));
  }
  lines.push("", "CJ 저당 제품 (저당 레시피에서만 쓴다)", "이름|1인 g 상한|100g당 당류 g");
  for (const p of cat.cj) lines.push([p.name, p.gMax ?? "자료 없음", p.per100!.sugarG].join("|"));
  return lines.join("\n");
}

/** 레시피 한 건에서, 이 CJ 제품으로 바뀌는 당 양념(예: 설탕·물엿·올리고당)의 1인 g 합 */
export function seasoningG(cat: Catalog, grams: Record<string, number>, product: CatalogItem): number {
  let g = 0;
  for (const [n, v] of Object.entries(grams)) if (cjFor(cat, n) === product) g += v;
  return g;
}

/** 일반 레시피의 당 양념 상한: 비슷한 급식 레시피에서 쓴 최댓값. 거기에 없으면 같은 조리 유형 급식 레시피의 최댓값. 둘 다 없으면 null */
export function seasoningLimit(cat: Catalog, product: CatalogItem, refs: RefRecipe[], cookType: string): { g: number; basis: string } | null {
  let best: { g: number; name: string } | null = null;
  for (const r of refs) {
    const g = seasoningG(cat, r.grams, product);
    if (g > 0 && (!best || g > best.g)) best = { g, name: r.name };
  }
  if (best) return { g: best.g, basis: `비슷한 급식 레시피 최대(${best.name})` };
  let n = 0;
  for (const r of cat.refs) {
    if (r.typ !== cookType) continue;
    const g = seasoningG(cat, r.grams, product);
    if (g <= 0) continue;
    n += 1;
    if (!best || g > best.g) best = { g, name: r.name };
  }
  return best ? { g: best.g, basis: `비슷한 5건에 없어 "${cookType}" 유형 급식 레시피 ${n}건 중 최대(${best.name})` } : null;
}

/** 이 재료를 쓴 급식 레시피의 적은 쪽 10% 경계. 같은 조리 유형이 10건 넘으면 그것으로, 아니면 전체로 본다. 10건이 안 되면 null */
export function lowAmount(cat: Catalog, name: string, cookType: string): { g: number; n: number } | null {
  const all = cat.refs.filter((r) => r.grams[name] > 0);
  const same = all.filter((r) => r.typ === cookType);
  const use = (same.length >= 10 ? same : all).map((r) => r.grams[name]).sort((a, b) => a - b);
  return use.length >= 10 ? { g: use[Math.floor(use.length * 0.1)], n: use.length } : null;
}

/** 씻는 단계가 있어야 하는 채소. 김치·통조림·다진 것·말린 것·가공품은 뺀다 */
export function needsWash(cat: Catalog, name: string): boolean {
  const code = cat.items.get(name)?.code ?? "";
  if (/^(감자|고구마|알감자)/.test(name)) return !/전분|가루/.test(name);
  return code.startsWith("06") && !/케[첩찹]|페이스트|다진|김치|깍두기|석박지|동치미|통조림|캔|장아찌|피클|단무지|오이지|짠지|무침|오복채|락교|초절임|말랭이|말린|삶은|가루|건통|,건|실고추|호박꼬지|겨자무|오이소박이|새싹/.test(name);
}

function bigrams(s: string): Set<string> {
  const t = s.replace(/[^가-힣a-zA-Z]/g, "");
  const out = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
}

/** 음식 이름·핵심 재료 낱말과 비슷한 급식 레시피를 코드로 찾는다 (AI 판단 없음) */
export function findSimilar(cat: Catalog, dishName: string, keywords: string[], n = 5): RefRecipe[] {
  const nameBi = bigrams(dishName);
  const kws = keywords.map((k) => k.trim()).filter((k) => k.length >= 1);
  const scored: { r: RefRecipe; s: number }[] = [];
  for (const r of cat.refs) {
    let s = 0;
    for (const b of bigrams(r.name)) if (nameBi.has(b)) s += 2;
    const ings = Object.keys(r.grams).join(" ");
    for (const k of kws) {
      if (r.name.includes(k)) s += 2;
      else if (ings.includes(k)) s += 1;
    }
    if (s > 0) scored.push({ r, s });
  }
  scored.sort((a, b) => b.s - a.s || a.r.name.localeCompare(b.r.name, "ko"));
  // 이름이 같은 레시피가 여러 건 있어 이름 기준으로 한 번만 쓴다
  const seen = new Set<string>();
  const out: RefRecipe[] = [];
  for (const x of scored) {
    if (seen.has(x.r.name)) continue;
    seen.add(x.r.name);
    out.push(x.r);
    if (out.length === n) break;
  }
  return out;
}
