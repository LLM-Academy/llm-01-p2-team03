// 특식 레시피 후보를 코드로 계산하고 검사한다 (2026-12-15). 숫자는 모두 여기서 계산한 값만 쓴다.
// 통과 조건(사용자 결정): 출처 2곳 이상, 재료가 목록 안, 1인 g 범위 안, CJ 대체품이 있는 당 양념은 모두 CJ 제품, 일반 레시피 대비 당류 25% 이상 감소, 금지 문구 없음.
// 2026-12-15 보완(사용자 결정): 일반 레시피의 당 양념 양이 급식에서 쓰는 양 안(통과 조건), 급식 레시피 1건을 바탕으로 씀·조리 유형이 급식에 있는 유형(통과 조건).
// 나트륨·단가·출처 제목의 음식 이름은 값만 보여 주고 통과 조건이 아니다. "확인 필요"는 통과를 막지 않고 건수를 따로 적는다.
import { cjFor, lowAmount, needsWash, seasoningLimit, type Catalog, type CatalogItem, type RefRecipe } from "./catalog.ts";
import { careNotes, coreTemp, repeatsName, expandSteps, isCare, isOil, missingOil, serveIssues, tempIssues, unwashed, valueIssues, type Step } from "./steps.ts";
import type { Method } from "./methods.ts";

export interface Line {
  name: string;
  grams: number;
}

export interface Source {
  url: string;
  title: string;
}

/** 웹 검색 도구가 실제로 돌려준 결과 한 줄 */
export interface SearchHit {
  url: string;
  title: string;
  /** 검색 결과에 붙어 온 게시 시점 글자 그대로. 없으면 null */
  pageAge: string | null;
}

export interface Candidate {
  dishName: string;
  /** 검색에서 고른 음식 이름 (출처 제목과 견줄 때 쓴다) */
  foodName: string;
  /** 바탕으로 삼은 급식 레시피 이름 (코드가 준 비슷한 레시피 중 1건) */
  baseRecipe: string;
  /** 조리 유형 (급식 레시피에 있는 유형 중 하나) */
  cookType: string;
  /** 이 음식을 고른 이유 (클로드 작성) */
  reason: string;
  /** 검색 결과에서 찾은 유행 특징 (클로드 작성). 못 찾았으면 빈 글 */
  feature?: string;
  /** 그 특징을 나타내려고 넣은 재료 */
  featureItems?: string[];
  sources: Source[];
  regular: Line[];
  lowSugar: Line[];
  stepTargets?: Step[];
  stepAmounts?: { regular: Line[]; lowSugar: Line[] }[];
  steps: string[];
  equipment: string[];
  note: string;
  /** 조리 시간·온도·물의 근거로 준 자료 (코드가 찾음) */
  methods?: Method[];
  /** 순서와 시간을 따른 실제 레시피 번호 (74번) */
  skeletons?: string[];
  /** 근거가 없어 코드가 숫자를 지운 단계 */
  dropped?: string[];
}

export type Status = "통과" | "불통과" | "판정 불가" | "확인 필요";

export interface Check {
  id: string;
  label: string;
  status: Status;
  detail: string;
}

export interface Totals {
  grams: number;
  kcal: number | null;
  sodiumMg: number | null;
  sugarG: number | null;
  /** 원. 가격 없는 재료가 있으면 null */
  priceWon: number | null;
  /** 가격을 아는 재료만 더한 값 */
  pricePartialWon: number;
  noValue: string[];
  noSugar: string[];
  noPrice: string[];
}

const r1 = (x: number) => Math.round(x * 10) / 10;

export function totals(lines: Line[], cat: Catalog): Totals {
  const t: Totals = { grams: 0, kcal: 0, sodiumMg: 0, sugarG: 0, priceWon: 0, pricePartialWon: 0, noValue: [], noSugar: [], noPrice: [] };
  for (const l of lines) {
    t.grams += l.grams;
    const it = cat.items.get(l.name);
    if (!it?.per100) {
      t.noValue.push(l.name);
      t.noSugar.push(l.name);
    } else {
      const add = (k: "kcal" | "sodiumMg" | "sugarG") => {
        const v = it.per100![k];
        if (v === null) {
          if (k === "sugarG") t.noSugar.push(l.name);
          else if (!t.noValue.includes(l.name)) t.noValue.push(l.name);
        } else if (t[k] !== null) t[k] = (t[k] as number) + (l.grams * v) / 100;
      };
      add("kcal");
      add("sodiumMg");
      add("sugarG");
    }
    if (it?.wonPerG == null) t.noPrice.push(l.name);
    else t.pricePartialWon += l.grams * it.wonPerG;
  }
  if (t.noValue.length) t.kcal = t.sodiumMg = null;
  if (t.noSugar.length) t.sugarG = null;
  t.priceWon = t.noPrice.length ? null : t.pricePartialWon;
  return t;
}

/** 사이트 구분용 도메인 (www 떼고, co.kr 같은 두 단계 꼬리는 세 마디) */
export function siteOf(url: string): string | null {
  try {
    const h = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    const p = h.split(".");
    const two = /^(co|or|go|ne|ac|re|pe|com|net|org)$/.test(p[p.length - 2] ?? "") && (p[p.length - 1] ?? "").length === 2;
    return p.slice(two ? -3 : -2).join(".");
  } catch {
    return null;
  }
}

export function normUrl(url: string): string {
  try {
    const u = new URL(url);
    return (u.hostname.toLowerCase().replace(/^www\./, "") + u.pathname.replace(/\/+$/, "") + u.search).toLowerCase();
  } catch {
    return url.trim().toLowerCase();
  }
}

/** 검색 결과의 게시 시점 글자를 날짜로. 읽지 못하면 null */
export function parsePageAge(s: string | null, today: Date): Date | null {
  if (!s) return null;
  const rel = /(\d+)\s*(hour|day|week|month|year)s?\s*ago/i.exec(s);
  if (rel) {
    const n = Number(rel[1]);
    const d = new Date(today);
    const unit = rel[2].toLowerCase();
    if (unit === "hour") d.setHours(d.getHours() - n);
    else if (unit === "day") d.setDate(d.getDate() - n);
    else if (unit === "week") d.setDate(d.getDate() - 7 * n);
    else if (unit === "month") d.setMonth(d.getMonth() - n);
    else d.setFullYear(d.getFullYear() - n);
    return d;
  }
  const ko = /(\d{4})\s*[.년-]\s*(\d{1,2})\s*[.월-]\s*(\d{1,2})/.exec(s);
  if (ko) return new Date(Number(ko[1]), Number(ko[2]) - 1, Number(ko[3]));
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t);
}

/** 혈당·건강 효과 주장 문구 (프로젝트 규칙: 저당은 당류 g 숫자로만 보여 준다) */
const BANNED = /혈당|당뇨|인슐린|당\s*지수|체중\s*감량|다이어트|질병|예방|치료|효능|건강에\s*(좋|도움)/;

export interface CheckResult {
  checks: Check[];
  /** 불통과·판정 불가가 하나도 없으면 true ("확인 필요"는 막지 않고 표시만 한다) */
  pass: boolean;
  regular: Totals;
  lowSugar: Totals;
  /** 당류 감소율(%). 계산할 수 없으면 null */
  sugarCutPct: number | null;
  /** 일반 → 저당에서 바뀐 재료 */
  swaps: { from: string; to: string }[];
  /** 당류가 줄어든 양을 바꾼 CJ 제품별로 나눈 것 (g) */
  cutBy: { from: string; to: string; cutG: number }[];
  /** "확인 필요" 건수 (통과를 막지 않지만 승인하는 사람이 봐야 한다) */
  needsReview: number;
}

const GENERIC = /^(요리|음식|메뉴|신메뉴|신제품|매콤|달콤|매운|스타일|급식용)$/;
/** 음식 이름에서 출처 제목과 견줄 낱말을 뽑는다 (두 글자 이상, 흔한 꾸밈말 제외) */
export function foodWords(name: string): string[] {
  const w = name.split(/[^가-힣a-zA-Z0-9]+/).filter((x) => x.length >= 2 && !GENERIC.test(x));
  return [...new Set(w.length ? w : [name.replace(/[^가-힣a-zA-Z0-9]/g, "")].filter(Boolean))];
}

/**
 * 다시 쓰면서 일반 레시피에서 당 양념이 아닌 재료를 바꾼 것을 찾는다 (사용자 결정 2026-12-15).
 * 실제 실행에서 토마토페이스트·당근을 줄여 일반 레시피 당류를 낮추고 감소율을 맞춘 사례가 나와서 막는다.
 * 검사가 문제로 짚은 재료(problems 글에 이름이 나온 재료)는 고쳐야 하므로 바꿔도 된다.
 * 목록에 없는 재료를 지적받았을 때만 새 재료를 넣을 수 있다. 기름이 빠졌다고 지적받았으면(mayAddOil) 기름은 새로 넣어도 된다.
 */
export function redoChanges(cat: Catalog, first: Line[], second: Line[], problems: string[], mayAdd: boolean, mayAddOil = false): string[] {
  const text = problems.join("\n");
  const a = new Map(first.map((l) => [l.name, l.grams]));
  const b = new Map(second.map((l) => [l.name, l.grams]));
  const out: string[] = [];
  for (const n of new Set([...a.keys(), ...b.keys()])) {
    if (cjFor(cat, n) || text.includes(n)) continue;
    const x = a.get(n);
    const y = b.get(n);
    if (x === y) continue;
    if (x === undefined) {
      if (!mayAdd && !(mayAddOil && isOil(n))) out.push(`${n} 새로 넣음(${y} g)`);
    } else if (y === undefined) out.push(`${n} 뺌(${x} g)`);
    else out.push(`${n} ${x} g → ${y} g`);
  }
  return out;
}

export function checkCandidate(c: Candidate, cat: Catalog, hits: SearchHit[], today: Date, refs: RefRecipe[]): CheckResult {
  const checks: Check[] = [];
  const push = (id: string, label: string, status: Status, detail: string) => checks.push({ id, label, status, detail });

  // 1. 출처: 검색 도구가 실제로 돌려준 링크만 인정, 서로 다른 사이트 2곳 이상, 최근 3개월
  const hitBy = new Map(hits.map((h) => [normUrl(h.url), h]));
  const cutoff = new Date(today);
  cutoff.setMonth(cutoff.getMonth() - 3);
  const real: { site: string; date: Date | null; titled: boolean }[] = [];
  const words = foodWords(c.foodName);
  const notFound: string[] = [];
  const old: string[] = [];
  for (const s of c.sources) {
    const h = hitBy.get(normUrl(s.url));
    const site = siteOf(s.url);
    if (!h || !site) {
      notFound.push(s.url);
      continue;
    }
    const date = parsePageAge(h.pageAge, today);
    if (date && date < cutoff) old.push(`${s.url} (${h.pageAge})`);
    else real.push({ site, date, titled: words.some((w) => h.title.replace(/\s/g, "").includes(w)) });
  }
  const sites = new Map<string, Date | null>();
  for (const r of real) if (!sites.has(r.site) || r.date) sites.set(r.site, r.date ?? sites.get(r.site) ?? null);
  const problems = [notFound.length ? `검색 결과에 없던 링크 ${notFound.length}개` : "", old.length ? `3개월보다 오래된 글 ${old.length}개: ${old.join(", ")}` : ""].filter(Boolean).join(" / ");
  if (!hits.length && !c.sources.length) push("sources", "출처 2곳 이상 (최근 3개월)", "확인 필요", "검색하지 않고 정한 음식이라 유행 출처 없음 (조리 틀 시험용)");
  else if (sites.size < 2) push("sources", "출처 2곳 이상 (최근 3개월)", "불통과", `인정된 사이트 ${sites.size}곳${problems ? ` · ${problems}` : ""}`);
  else {
    const dated = [...sites.values()].filter(Boolean).length;
    push(
      "sources",
      "출처 2곳 이상 (최근 3개월)",
      dated >= 2 ? "통과" : "확인 필요",
      `사이트 ${sites.size}곳(${[...sites.keys()].join(", ")}) · 게시일 확인된 곳 ${dated}곳${dated < 2 ? " · 나머지는 검색 결과에 게시일이 없어 사람이 확인해야 함" : ""}${problems ? ` · ${problems}` : ""}`,
    );
  }

  // 1-2. 출처 제목에 음식 낱말이 있는지 (표시만. 글 내용이 그 음식을 다루는지 코드는 알 수 없다)
  const titledSites = new Set(real.filter((r) => r.titled).map((r) => r.site));
  push("trend", "출처 제목에 음식 이름이 있음 (표시만)", titledSites.size >= 2 ? "통과" : "확인 필요", `제목에 음식 낱말(${words.join(", ")})이 있는 출처 ${titledSites.size}곳 / 인정된 출처 ${sites.size}곳${titledSites.size >= 2 ? "" : " · 이 음식을 다룬 글인지 사람이 확인해야 함"}`);

  // 2. 재료가 목록 안인지
  const unknown = [...c.regular, ...c.lowSugar].filter((l) => !cat.items.has(l.name)).map((l) => l.name);
  const cjInRegular = c.regular.filter((l) => cat.items.get(l.name)?.kind === "CJ 저당 제품").map((l) => l.name);
  if (unknown.length) push("catalog", "재료가 목록 안", "불통과", `목록에 없는 재료: ${[...new Set(unknown)].join(", ")}`);
  else if (cjInRegular.length) push("catalog", "재료가 목록 안", "불통과", `일반 레시피에 CJ 저당 제품이 들어 있음: ${cjInRegular.join(", ")}`);
  else if (!c.regular.length || !c.lowSugar.length) push("catalog", "재료가 목록 안", "불통과", "레시피 재료가 비어 있음");
  else push("catalog", "재료가 목록 안", "통과", `일반 ${c.regular.length}가지 · 저당 ${c.lowSugar.length}가지`);

  // 3. 1인 g 범위
  const over: string[] = [];
  const noRange: string[] = [];
  for (const [label, lines] of [["일반", c.regular], ["저당", c.lowSugar]] as const) {
    const seen = new Set<string>();
    for (const l of lines) {
      if (seen.has(l.name)) over.push(`${label} ${l.name} 두 번 나옴`);
      seen.add(l.name);
      const it = cat.items.get(l.name);
      if (!it) continue;
      if (!(l.grams > 0)) over.push(`${label} ${l.name} ${l.grams} g`);
      else if (it.gMax === null) noRange.push(l.name);
      // 상한이 114.99999999999999 처럼 소수 오차가 있는 값이라 115 g 이 넘는 것으로 잘못 걸린 적이 있다 (2026-12-15 실제 실행). 아주 작은 차이는 같은 값으로 본다
      else if (l.grams > it.gMax + 1e-6) over.push(`${label} ${l.name} ${l.grams} g (급식 레시피 상한 ${r1(it.gMax)} g)`);
    }
  }
  const reg = totals(c.regular, cat);
  const low = totals(c.lowSugar, cat);
  const totalNote = [reg, low].some((t) => t.grams < cat.totalG.min || t.grams > cat.totalG.max) ? ` · 한 접시 총량이 급식 레시피 범위(${cat.totalG.min}~${cat.totalG.max} g) 밖: 일반 ${r1(reg.grams)} g, 저당 ${r1(low.grams)} g` : "";
  if (over.length) push("grams", "1인 재료량이 급식 범위 안", "불통과", over.join(" / ") + totalNote);
  else if (noRange.length || totalNote) push("grams", "1인 재료량이 급식 범위 안", "확인 필요", `${noRange.length ? `급식에서 쓰인 양 자료가 없는 재료: ${[...new Set(noRange)].join(", ")}` : "재료별 상한 안"}${totalNote}`);
  else push("grams", "1인 재료량이 급식 범위 안", "통과", `한 접시 일반 ${r1(reg.grams)} g · 저당 ${r1(low.grams)} g`);

  // 3-2. 너무 적은 양 (표시만). 양념은 싱겁게 쓰는 것일 수 있어 보지 않는다
  const low10: string[] = [];
  for (const l of c.regular) {
    if (cat.items.get(l.name)?.code?.startsWith("16") || cjFor(cat, l.name)) continue;
    const lim = lowAmount(cat, l.name, c.cookType);
    if (lim && l.grams < lim.g - 1e-6) low10.push(`${l.name} ${l.grams} g (급식 레시피 ${lim.n}건의 적은 쪽 10% 경계 ${r1(lim.g)} g)`);
  }
  push("grams-low", "1인 재료량이 너무 적지 않음", low10.length ? "확인 필요" : "통과", low10.join(" / ") || "급식에서 쓰는 양보다 많이 적은 재료 없음 (자료가 10건 안 되는 재료와 양념은 보지 않음)");

  // 4. CJ 교체: 대체품이 있는 당 양념이 저당 레시피에 남아 있으면 안 된다
  const left = c.lowSugar.filter((l) => cjFor(cat, l.name)).map((l) => `${l.name} → ${cjFor(cat, l.name)!.name}`);
  const cjUsed = c.lowSugar.filter((l) => cat.items.get(l.name)?.kind === "CJ 저당 제품").map((l) => l.name);
  const swappable = c.regular.filter((l) => cjFor(cat, l.name));
  const swaps = swappable.map((l) => ({ from: l.name, to: cjFor(cat, l.name)!.name }));
  if (left.length) push("cj", "당 양념을 CJ 저당 제품으로 교체", "불통과", `바꾸지 않은 당 양념: ${left.join(", ")}`);
  else if (!swappable.length) push("cj", "당 양념을 CJ 저당 제품으로 교체", "불통과", "일반 레시피에 CJ 제품으로 바꿀 당 양념이 없음");
  else if (!cjUsed.length) push("cj", "당 양념을 CJ 저당 제품으로 교체", "불통과", "저당 레시피에 CJ 저당 제품이 없음");
  else push("cj", "당 양념을 CJ 저당 제품으로 교체", "통과", `쓴 제품: ${cjUsed.join(", ")}`);

  // 4-2. 일반 레시피의 당 양념 양이 급식에서 쓰는 양을 넘지 않는지 (일반 레시피를 달게 써서 감소율을 키우는 것을 막는다)
  const groups = new Map<CatalogItem, { names: string[]; g: number }>();
  for (const l of swappable) {
    const p = cjFor(cat, l.name)!;
    const gr = groups.get(p) ?? { names: [], g: 0 };
    gr.names.push(l.name);
    gr.g += l.grams;
    groups.set(p, gr);
  }
  const overLimit: string[] = [];
  const noLimit: string[] = [];
  const okLimit: string[] = [];
  for (const [p, gr] of groups) {
    const lim = seasoningLimit(cat, p, refs, c.cookType);
    const label = `${gr.names.join("+")} ${r1(gr.g)} g`;
    if (!lim) noLimit.push(`${label} (견줄 급식 레시피 없음)`);
    else if (gr.g > lim.g + 1e-9) overLimit.push(`${label} > ${r1(lim.g)} g · ${lim.basis}`);
    else okLimit.push(`${label} ≤ ${r1(lim.g)} g · ${lim.basis}`);
  }
  const seasoningLabel = "일반 레시피의 당 양념이 급식에서 쓰는 양 안";
  if (overLimit.length) push("seasoning", seasoningLabel, "불통과", [...overLimit, ...noLimit, ...okLimit].join(" / "));
  else if (noLimit.length) push("seasoning", seasoningLabel, "판정 불가", [...noLimit, ...okLimit].join(" / "));
  else if (!groups.size) push("seasoning", seasoningLabel, "판정 불가", "일반 레시피에 CJ 제품으로 바꿀 당 양념이 없음");
  else push("seasoning", seasoningLabel, "통과", okLimit.join(" / "));

  // 4-3. 바탕으로 삼은 급식 레시피와 조리 유형 (조리 가능 여부는 코드가 판단하지 못한다. 승인 때 사람이 확인한다)
  const baseRef = refs.find((r) => r.name === c.baseRecipe);
  const baseLabel = "급식 레시피 1건을 바탕으로 씀";
  if (!refs.length) push("base", baseLabel, "불통과", "비슷한 급식 레시피를 찾지 못해 바탕으로 삼을 레시피가 없음");
  else if (!baseRef) push("base", baseLabel, "불통과", `바탕 레시피 "${c.baseRecipe}"가 코드가 준 비슷한 급식 레시피(${refs.map((r) => r.name).join(", ")})에 없음`);
  else if (!cat.cookTypes.includes(c.cookType)) push("base", baseLabel, "불통과", `조리 유형 "${c.cookType}"이 급식 레시피에 없는 유형`);
  else {
    const names = [...new Set(c.regular.map((l) => l.name))];
    const shared = names.filter((n) => n in baseRef.grams).length;
    push("base", baseLabel, "통과", `바탕: ${baseRef.name}(${baseRef.typ}) · 고른 조리 유형: ${c.cookType}${c.cookType === baseRef.typ ? "" : " (바탕과 다름)"} · 일반 레시피 재료 ${names.length}가지 중 ${shared}가지가 바탕 레시피에 있음(${names.length ? Math.round((shared / names.length) * 100) : 0}%) · 조리 가능 여부는 승인 때 사람이 확인`);
  }

  // 4-4. 바탕 레시피를 그대로 옮겼는지 (표시만 하고 막지 않는다. 막으면 억지로 재료를 바꿀 수 있다). 빠진 기름을 채운 것은 바꾼 것으로 치지 않는다
  if (baseRef) {
    const changed = c.regular.filter((l) => !isOil(l.name) && baseRef.grams[l.name] !== l.grams).map((l) => l.name);
    push("copy", "바탕 급식 레시피와 다른 점이 있음", changed.length ? "통과" : "확인 필요", changed.length ? `새로 넣었거나 양이 다른 재료: ${changed.join(", ")}` : `재료와 양이 바탕 레시피 ${baseRef.name}와 거의 같음 (뺀 재료와 기름만 다를 수 있음)`);
  }

  // 4-5. 유행 특징이 재료로 들어갔는지 (막지 않는다). 특징이 검색 결과에 실제로 있었는지는 코드가 알 수 없다
  if (c.featureItems) {
    const used = c.featureItems.filter((n) => c.regular.some((l) => l.name === n));
    const kept = used.filter((n) => c.lowSugar.some((l) => l.name === n) && !/꿀/.test(n));
    const label = "유행 특징이 재료에 들어감";
    // 가장 많이 든 고기·달걀·조개류는 주재료라서 특징을 나타낸다고 보지 않는다
    const main = c.regular.filter((l) => coreTemp(l.name)).sort((a, b) => b.grams - a.grams)[0]?.name;
    if (!c.feature?.trim()) push("feature", label, "확인 필요", "검색 결과에서 유행 특징 확인 못 함");
    else if (repeatsName(c.feature, c.foodName, c.dishName)) push("feature", label, "확인 필요", `특징: ${c.feature} · 음식 이름을 되풀이한 것뿐임`);
    else if (used.length && used.every((n) => n === main)) push("feature", label, "확인 필요", `특징: ${c.feature} · 특징 재료가 주재료(${main})뿐임`);
    else if (!used.length) push("feature", label, "확인 필요", `특징: ${c.feature} · 특징을 나타내는 재료 없음`);
    else if (!kept.length) push("feature", label, "확인 필요", `특징: ${c.feature} · 재료: ${used.join(", ")} · 저당판에서 특징이 유지되는지 확인 못 함 (시험 조리에서 확인)`);
    else push("feature", label, "통과", `특징: ${c.feature} · 두 판 모두에 있는 재료: ${kept.join(", ")}`);
  }

  // 5. 당 양념 말고는 두 레시피가 같아야 비교가 된다
  const rest = (lines: Line[], isSwap: (n: string) => boolean) =>
    lines
      .filter((l) => !isSwap(l.name))
      .map((l) => `${l.name}:${l.grams}`)
      .sort()
      .join("|");
  const sameRest = rest(c.regular, (n) => !!cjFor(cat, n)) === rest(c.lowSugar, (n) => cat.items.get(n)?.kind === "CJ 저당 제품" || !!cjFor(cat, n));
  push("same", "당 양념 외 재료는 두 레시피가 같음", sameRest ? "통과" : "불통과", sameRest ? "같음" : "당 양념이 아닌 재료의 종류나 양이 다름 (당류 차이가 CJ 교체 때문인지 알 수 없음)");

  // 6. 당류 25% 이상 감소
  let sugarCutPct: number | null = null;
  const cutBy: { from: string; to: string; cutG: number }[] = [];
  if (reg.sugarG === null || low.sugarG === null) push("sugar", "일반 레시피(AI 작성) 대비 당류 25% 이상 감소", "판정 불가", `당류 값이 없는 재료: ${[...new Set([...reg.noSugar, ...low.noSugar])].join(", ")}`);
  else if (reg.sugarG <= 0) push("sugar", "일반 레시피(AI 작성) 대비 당류 25% 이상 감소", "판정 불가", "일반 레시피 당류가 0 g");
  else {
    sugarCutPct = r1(((reg.sugarG - low.sugarG) / reg.sugarG) * 100);
    // 줄어든 양을 바꾼 제품별로 나눈다 (설탕류 → 알룰로스 / 소스 교체)
    for (const [p, gr] of groups) {
      const from = c.regular.filter((l) => cjFor(cat, l.name) === p).reduce((s, l) => s + (l.grams * (cat.items.get(l.name)?.per100?.sugarG ?? 0)) / 100, 0);
      const to = c.lowSugar.filter((l) => l.name === p.name).reduce((s, l) => s + (l.grams * (p.per100?.sugarG ?? 0)) / 100, 0);
      cutBy.push({ from: gr.names.join("+"), to: p.name, cutG: r1(from - to) });
    }
    const split = cutBy.length ? ` · 줄어든 양: ${cutBy.map((x) => `${x.from} → ${x.to} ${x.cutG} g`).join(", ")}` : "";
    push("sugar", "일반 레시피(AI 작성) 대비 당류 25% 이상 감소", sugarCutPct >= 25 ? "통과" : "불통과", `1인분 당류 ${r1(reg.sugarG)} g → ${r1(low.sugarG)} g (${sugarCutPct}% 감소)${split}`);
  }

  if (c.stepAmounts) {
    const issues: string[] = [];
    if (c.stepAmounts.length !== c.steps.length) issues.push("조리 단계와 계량 단계 수가 다름");
    for (const version of ["regular", "lowSugar"] as const) {
      const label = version === "regular" ? "일반" : "저당";
      const totals = new Map<string, number>();
      issues.push(...expandSteps(c.stepTargets ?? [], version).early.map(e => `${label} ${e}`));
      for (const [i, step] of c.stepAmounts.entries()) {
        const targets = c.stepTargets?.[i]?.[version] ?? [];
        const care = isCare(c.stepTargets?.[i]?.action);
        if (!care && !targets.length && !c.stepTargets?.[i]?.uses?.length) issues.push(`${label} ${i + 1}단계 대상 재료 없음`);
        for (const name of targets) {
          if (!c[version].some(row => row.name === name)) issues.push(`${label} ${i + 1}단계 표에 없는 ${name}`);
          else if (!care && !totals.has(name) && !step[version].some(row => row.name === name)) issues.push(`${label} ${i + 1}단계 계량 전 사용: ${name}`);
        }
        for (const row of step[version]) {
          if (!targets.includes(row.name)) issues.push(`${label} ${i + 1}단계 사용 대상에서 ${row.name} 누락`);
          if (!c[version].some(line => line.name === row.name) || !Number.isFinite(row.grams) || row.grams <= 0)
            issues.push(`${label} ${i + 1}단계 ${row.name} 재료 또는 양 오류`);
          totals.set(row.name, (totals.get(row.name) ?? 0) + row.grams);
        }
      }
      for (const line of c[version]) {
        const used = totals.get(line.name) ?? 0;
        if (Math.abs(used - line.grams) > 0.000001) issues.push(`${label} ${line.name} 표 ${line.grams}g, 단계 합계 ${used}g`);
      }
    }
    push("step-amounts", "단계별 재료와 계량 합계", issues.length ? "불통과" : "통과", issues.join(" / ") || "두 판 모두 재료표와 일치");
  }

  // 6-2. 고기·달걀 75°C, 조개류 85°C 확인 단계 (동작을 고르는 새 형식에서만 볼 수 있다. 근거: data/cooking_rules.json 규칙 22~24)
  const steps = c.stepTargets;
  if (steps?.length && steps.every((s) => s.action)) {
    const t = [...tempIssues(steps, "regular", c.regular.map((l) => l.name)).map((x) => `일반 ${x}`), ...tempIssues(steps, "lowSugar", c.lowSugar.map((l) => l.name)).map((x) => `저당 ${x}`)];
    push("core-temp", "고기·달걀·조개류 중심온도 확인 단계", t.length ? "불통과" : "통과", t.join(" / ") || "필요한 확인 단계가 있거나 해당 재료가 없음");
    const care = careNotes(steps);
    push("care", "2시간 안 배식, 고기 나눠 볶기", care.length ? "확인 필요" : "통과", care.join(" / ") || "있거나 해당 없음");
    const regularNames = c.regular.map((l) => l.name);
    const oil = missingOil(steps, regularNames);
    push("oil", "볶고 튀기고 부칠 기름이 재료표에 있음", oil.length ? "불통과" : "통과", oil.length ? `기름 없이 하는 동작: ${oil.join(", ")}. 두 판에 같은 기름을 같은 양으로 넣어야 함` : "있거나 필요 없음");
    const serve = [...serveIssues(steps, "regular", regularNames, c.dishName).map((x) => `일반 ${x}`), ...serveIssues(steps, "lowSugar", c.lowSugar.map((l) => l.name), c.dishName).map((x) => `저당 ${x}`)];
    push("served", "모든 재료가 배식하는 음식까지 이어짐", serve.length ? "불통과" : "통과", serve.join(" / ") || "이어짐");
  }

  // 6-3. 채소 씻기, 물·온도·시간과 근거 (근거 칸이 있는 새 형식에서만 본다)
  if (steps?.length && steps.every((s) => s.basis)) {
    const dirty = unwashed(steps, [...new Set([...c.regular, ...c.lowSugar].map((l) => l.name))], (n) => needsWash(cat, n));
    push("wash", "채소를 씻는 단계가 있음", dirty.length ? "불통과" : "통과", dirty.length ? `씻는 단계에 없는 채소: ${dirty.join(", ")}` : "있거나 해당 없음");
    const v = valueIssues(steps, c.methods ?? [], c.regular);
    push("cook-values", "물·온도·시간이 있고 근거가 준 자료 안", v.fail.length ? "불통과" : "통과", v.fail.join(" / ") || "있음 (시험 조리 전 이론값)");
    const notes = [...v.note, ...(c.dropped?.length ? [`코드가 숫자를 지움: ${c.dropped.join(", ")}`] : [])];
    push("cook-notes", "물·온도·시간에서 영양사가 정할 것", notes.length ? "확인 필요" : "통과", notes.join(" / ") || "빈칸이나 근거 범위를 벗어난 값 없음");
  }

  // 6-4. 뼈대로 삼은 실제 레시피가 준 자료에 있는지 (74번)
  if (c.skeletons) {
    const known = c.skeletons.filter((id) => !id.startsWith("규칙") && (c.methods ?? []).some((m) => m.id === id));
    push("skeleton", "실제 레시피 1건을 뼈대로 조리 순서를 씀", known.length && known.length === c.skeletons.length ? "통과" : "불통과", known.length === c.skeletons.length && known.length ? known.join(", ") : `준 자료에 없는 뼈대: ${c.skeletons.join(", ") || "적지 않음"}. 실제 레시피의 번호만 글자 그대로 적는다`);
  }

  // 7. 금지 문구
  const texts = [c.dishName, c.reason, c.note, ...c.steps, ...c.equipment];
  const bad = texts.filter((t) => BANNED.test(t));
  push("wording", "혈당·건강 효과 문구 없음", bad.length ? "불통과" : "통과", bad.length ? `문구: ${bad.map((b) => `"${b}"`).join(", ")}` : "없음");
  if (!c.steps.length) push("steps", "조리 순서가 있음", "불통과", "조리 순서가 비어 있음");

  // 표시만 (통과 조건 아님)
  if (reg.sodiumMg === null || low.sodiumMg === null) push("sodium", "나트륨 (표시만)", "판정 불가", "성분값이 없는 재료가 있음");
  else push("sodium", "나트륨 (표시만)", low.sodiumMg > reg.sodiumMg ? "확인 필요" : "통과", `1인분 ${Math.round(reg.sodiumMg)} mg → ${Math.round(low.sodiumMg)} mg${low.sodiumMg > reg.sodiumMg ? " (늘어남)" : ""}`);
  // CJ 제품을 소매가로 쳤을 때의 참고 값 (급식 납품 단가가 아니다. 판정에는 쓰지 않는다)
  let retailRef: number | null = low.pricePartialWon;
  for (const l of c.lowSugar) {
    const it = cat.items.get(l.name);
    if (it?.wonPerG != null) continue;
    if (it?.retailWonPerG == null) retailRef = null;
    else if (retailRef !== null) retailRef += l.grams * it.retailWonPerG;
  }
  push(
    "price",
    "재료 단가 (표시만)",
    low.priceWon === null ? "판정 불가" : "통과",
    `일반 ${reg.priceWon === null ? "판정 불가" : `${Math.round(reg.priceWon)}원`} · 저당 ${low.priceWon === null ? `판정 불가 (가격 없는 재료: ${[...new Set(low.noPrice)].join(", ")} · 나머지 합 ${Math.round(low.pricePartialWon)}원${retailRef === null ? "" : ` · CJ 제품을 소매가로 치면 약 ${Math.round(retailRef)}원, 급식 납품 단가 아님`})` : `${Math.round(low.priceWon)}원`}`,
  );

  const DISPLAY_ONLY = new Set(["sodium", "price", "trend"]);
  const pass = checks.every((k) => DISPLAY_ONLY.has(k.id) || k.status === "통과" || k.status === "확인 필요");
  return { checks, pass, regular: reg, lowSugar: low, sugarCutPct, swaps, cutBy, needsReview: checks.filter((k) => k.status === "확인 필요").length };
}
