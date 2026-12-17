// 조리 시간·온도·물의 근거로 줄 조리법을 찾고, 레시피에 적힌 값이 그 근거와 맞는지 본다 (2026-12-16, 실패노트 68번).
// 근거는 세 가지: 미군 대량조리 카드(100인분), 농촌진흥청 한식 조리법(가정 분량), 조리 규칙표(data/cooking_rules.json)의 수치 규칙.
// 여기 값은 모두 시험 조리 전 이론값이다. 위생 온도(75°C·85°C)는 이 자료로 정하지 않는다.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { RefRecipe } from "./catalog.ts";

interface Card {
  id: string;
  name: string;
  group: string;
  servings: number | null;
  where: string;
  ingredients: { name: string; g: number | null }[];
  method: string;
  /** 시간·온도·무게가 따로 읽은 OCR 글과 모두 맞았는지 (미군 카드만) */
  checked?: boolean;
}

interface Rule {
  번호: string;
  규칙: string;
  값: string;
  "원문 조건": string;
  "쓰면 안 되는 경우": string;
}

export interface Method {
  /** 레시피의 basis 에 적는 번호. 예: 미군 L02200, 한식 2, 규칙95 */
  id: string;
  title: string;
  where: string;
  /** 클로드에 준 글 그대로 */
  text: string;
  /** 단계 번호 → 그 단계의 글. 근거는 이 번호로 적는다 (예: 미군 L00600-5). 규칙은 규칙 번호 하나뿐 */
  parts?: Record<string, string>;
  /** 이 자료에서 쓴 고기·해산물 (우리말) */
  proteins?: string[];
  /** 고기 무게에 대한 물의 배수. 전분을 푸는 찬물은 뺀다 */
  waterPerMeat?: number;
}

export interface MethodBook {
  army: Card[];
  korean: Card[];
  /** 국내 급식 조리 순서 (시간·온도는 거의 없음) */
  canteen: Card[];
  rules: Map<string, Rule>;
}

export function loadMethods(dataDir = join(process.cwd(), "data")): MethodBook {
  const cards = (JSON.parse(readFileSync(join(dataDir, "method_cards.json"), "utf-8")) as { 카드: Card[] }).카드;
  const rules = (JSON.parse(readFileSync(join(dataDir, "cooking_rules.json"), "utf-8")) as { 규칙: Rule[] }).규칙;
  // 숫자를 다시 확인하지 못한 카드는 쓰지 않는다
  return { army: cards.filter((c) => c.id.startsWith("미군") && c.checked), canteen: cards.filter((c) => c.group === "국내급식"), korean: cards.filter((c) => c.group === "한식"), rules: new Map(rules.map((r) => [r.번호, r])) };
}

/** 다진 고기 카드 */
const GROUND = /(BEEF|PORK|TURKEY|CHICKEN)[^;]*GROUND/;

/** 우리말 주재료 → 미군 카드 재료 이름 */
const PROTEIN: [RegExp, RegExp][] = [
  [/닭|치킨|찜닭/, /CHICKEN/],
  [/돼지|제육|삼겹|돈육|목살/, /PORK/],
  [/쇠고기|소고기|불고기|갈비|사태/, /BEEF/],
  [/함박|햄버거|민찌|미트볼|라구|다진 ?고기/, GROUND],
  [/새우/, /SHRIMP/],
  [/굴(?!소스)/, /OYSTER/],
  [/생선|동태|코다리|고등어|연어/, /FISH|SALMON|COD|POLLOCK/],
];

/** 우리말 조리법 → 미군 카드의 이름이나 조리 글에 나오는 말, 함께 줄 수치 규칙 */
const TECHNIQUE: { ko: RegExp; en: RegExp; rules: string[] }[] = [
  { ko: /튀김|튀긴|강정|치킨|탕수|까스|깐풍/, en: /deep fat/, rules: ["규칙71", "규칙76"] },
  { ko: /찜|조림|탕|찌개|국밥|짬뽕|스튜/, en: /STEW|BRAISED|SIMMERED|POT ROAST|simmer/, rules: [] },
  { ko: /볶|제육|샹궈|불고기|갈비(?!찜|탕)/, en: /STIR[- ]FR|stir[- ]fr|SUKIYAKI|CHOP SUEY|PEPPER STEAK/, rules: ["규칙16"] },
  { ko: /함박|햄버거|떡갈비|스테이크/, en: /SALISBURY|HAMBURGER STEAK|griddle/, rules: [] },
  { ko: /구이/, en: /griddle|bake/, rules: [] },
  { ko: /파스타|스파게티/, en: /SPAGHETTI|PASTA|MACARONI/, rules: ["규칙96", "규칙97"] },
  { ko: /면(?!역)|우동|국수/, en: /NOODLE|YAKISOBA|LO MEIN/, rules: [] },
];

/** 고기·해산물의 종류. 우리 재료와 자료의 고기가 같은지 볼 때 쓴다 */
const KINDS: [string, RegExp, RegExp][] = [
  ["닭고기", /닭|치킨/, /CHICKEN/i],
  ["돼지고기", /돼지|돈육|돈민찌|돈까스|돈사태|돈전지|돈불고기|삼겹|목살/, /PORK/i],
  ["소고기", /쇠고기|소고기|소갈비|우육/, /BEEF|STEAK/i],
  ["칠면조", /칠면조/, /TURKEY/i],
  ["새우", /새우살|새우,|생새우|대하/, /SHRIMP/i],
  ["굴", /^굴,|생굴|깐 굴|굴\s?\d/, /OYSTER/i],
  ["오징어", /오징어/, /SQUID|CALAMARI/i],
  ["생선", /생선|동태|코다리|고등어|연어|대구|삼치/, /FISH|SALMON|\bCOD\b|POLLOCK|FLOUNDER/i],
];
const NOT_MEAT = /BASE|BROTH|SOUP|다시다|소스|육수|스톡|양념/i;

/** 재료 이름들에 든 고기·해산물 종류 */
export function proteinKinds(names: string[]): string[] {
  const use = names.filter((n) => !NOT_MEAT.test(n));
  return KINDS.filter(([, ko, en]) => use.some((n) => ko.test(n) || en.test(n))).map(([k]) => k);
}

/** 조리 방식. 우리 단계의 동작과 자료의 단계가 같은 방식인지 본다 */
const WAYS: [string, RegExp][] = [
  ["튀김", /deep fat|\bfry(?!ing pan)|\bfried\b|frying time|튀기|튀긴|튀김/i],
  ["볶음·부침", /saut|stir[- ]?fr|\bbrown\b|\bgrill|griddle|\bcook\b|볶|부치|부친|회전 팬/i],
  ["끓임", /simmer|boil|\bcook\b|stew|끓|조리|졸|삶|데치|데친|자작/i],
  ["찜", /steam(?!-jacketed| table)|찐|찌|찜/i],
  ["오븐", /\bbak|roast|oven|오븐|굽/i],
  ["재우기", /marinat|let stand|재우|재워|재운|밑간/i],
  ["밥", /쌀밥|취반|\brice\b/i],
  ["면", /건면|파스타|스파게티|pasta|spaghetti|noodle/i],
];
const ACTION_WAYS: [RegExp, string[]][] = [
  [/밥을 짓는다/, ["밥"]],
  [/^끓는 넉넉한 물/, ["면"]],
  [/튀긴다/, ["튀김"]],
  [/볶는다|부친다/, ["볶음·부침"]],
  [/굽는다/, ["볶음·부침", "오븐"]],
  [/찐다/, ["찜"]],
  [/재운다|밑간/, ["재우기"]],
  [/끓|졸인다|삶는다|데친다/, ["끓임", "면"]],
];
/** 이 동작에 쓸 수 있는 자료인지. 방식을 따질 수 없는 동작이면 그대로 둔다 */
export function sameWay(action: string, text: string): boolean {
  const ways = ACTION_WAYS.find(([re]) => re.test(action))?.[1];
  return !ways || WAYS.some(([w, re]) => ways.includes(w) && re.test(text));
}

/** 조리 글을 번호 단계로 나눈다. 미군 카드의 주(Notes)는 주1, 주2 */
export function splitSteps(method: string): Record<string, string> {
  const out: Record<string, string> = {};
  const circled = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮";
  const plain = method.replace(/[①-⑮]/g, (c) => ` ${circled.indexOf(c) + 1} `);
  const [body, ...notes] = plain.split(/\bNotes\b/);
  const cut = (t: string, prefix: string) => {
    let n = 1;
    let rest = ` ${t.trim()}`;
    const at = (k: number) => rest.search(new RegExp(`\\s${k}\\s+(?=[A-Z가-힣(])`));
    if (at(1) < 0) { if (t.trim()) out[`${prefix}1`] = t.trim(); return; }
    rest = rest.slice(at(1));
    while (rest) {
      const next = at(n + 1);
      out[`${prefix}${n}`] = (next < 0 ? rest : rest.slice(0, next)).trim().replace(/^\d+\s+/, "");
      rest = next < 0 ? "" : rest.slice(next);
      n += 1;
    }
  };
  cut(body, "");
  if (notes.length) cut(notes.join(" "), "주");
  return out;
}

/** 근거 번호를 그 글로 바꾼다. 카드 번호만 적으면 카드 전체로 보지 않고 없는 것으로 본다 */
export function cite(methods: Method[], id: string): { method: Method; text: string } | null {
  for (const m of methods) {
    if (!m.parts) { // 예열 시간, 식히는 시간, 중심온도는 조리 시간·온도의 범위로 세지 않는다
      if (m.id === id) return { method: m, text: m.text.replace(/예열 약 \d+분|\d+분 식힘|중심 \d+°C/g, "") };
      continue; }
    if (id.startsWith(`${m.id}-`) && m.parts[id.slice(m.id.length + 1)]) return { method: m, text: m.parts[id.slice(m.id.length + 1)].replace(/\d+(?:시간|분)(?: 정도)? 불/g, "불") }; // 불리는 시간은 익히는 시간이 아니다
  }
  return null;
}

/** 맞는 카드가 없는 재료를 채울 때 쓰는 낱말 (우리 재료 → 미군 카드 조리 글) */
const PIECES: [string, RegExp, RegExp][] = [
  ["돼지고기", /돼지|돈육|제육|돈불고기/, /\bpork\b/i],
  ["새우", /새우/, /\bshrimp\b/i],
  ["소시지", /소시지|비엔나|햄/, /\bsausage|\bham\b/i],
  ["굴", /^굴|생굴| 굴/, /\boysters?\b/i],
  ["양배추·배추", /양배추|배추|청경채/, /\bcabbage\b/i],
  ["버섯", /버섯/, /\bmushrooms?\b/i],
  ["양파", /양파/, /\bonions?\b/i],
  ["당근", /당근/, /\bcarrots?\b/i],
  ["숙주", /숙주/, /\bbean sprouts\b/i],
  ["피망", /피망|파프리카/, /\bpeppers\b/i],
  ["감자", /감자(?!전분)/, /\bpotatoes\b/i],
];

const bigrams = (s: string) => {
  const t = s.replace(/[^가-힣]/g, "");
  return new Set(Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2)));
};

const cardText = (c: Card) => {
  const rows = c.ingredients.map((i) => (i.g === null ? i.name : `${i.name} ${i.g}g`)).join("; ");
  const steps = Object.entries(splitSteps(c.method)).map(([n, t]) => `[${c.id}-${n}] ${t}`).join("\n");
  return `${c.name}${c.servings ? ` (${c.servings}인분)` : " (가정 분량)"}\n재료: ${rows}\n${steps}`;
};

const toMethod = (c: Card): Method => {
  const meat = c.ingredients.filter((i) => proteinKinds([i.name]).length).reduce((s, i) => s + (i.g ?? 0), 0);
  const water = c.ingredients.filter((i) => /^WATER(?!,COLD)/.test(i.name)).reduce((s, i) => s + (i.g ?? 0), 0);
  return { id: c.id, title: c.name, where: c.where, text: cardText(c), parts: splitSteps(c.method), proteins: proteinKinds(c.ingredients.map((i) => i.name)), ...(meat && water ? { waterPerMeat: water / meat } : {}) };
};

/** 미군 카드 2건, 한식 조리법 1건, 해당하는 수치 규칙을 코드로 고른다 (AI 판단 없음) */
export function findMethods(book: MethodBook, dishName: string, keywords: string[], refs: RefRecipe[]): Method[] {
  // 조리법은 음식 이름에서 먼저 찾고, 없으면 가장 비슷한 급식 레시피의 이름과 조리 유형으로 찾는다
  const near = refs[0] ? `${refs[0].name} ${refs[0].typ}` : "";
  let techniques = TECHNIQUE.filter((t) => t.ko.test(dishName));
  if (!techniques.length) techniques = TECHNIQUE.filter((t) => t.ko.test(near));
  // 덮밥·비빔밥은 얹는 음식의 조리법을 이름에서 알 수 없으면 볶음으로 본다
  if (!techniques.length && /덮밥|비빔밥/.test(`${dishName} ${near}`)) techniques = TECHNIQUE.filter((t) => t.ko.test("볶음"));
  const frying = techniques.some((t) => t.ko.test("튀김"));
  const pasta = techniques.some((t) => t.ko.test("파스타"));
  const words = `${dishName} ${keywords.join(" ")}`;
  let proteins = PROTEIN.filter(([ko]) => ko.test(words)).map(([, en]) => en);
  if (!proteins.length) proteins = PROTEIN.filter(([ko]) => ko.test(Object.keys(refs[0]?.grams ?? {}).join(" "))).map(([, en]) => en);

  const scored = book.army
    // 고기·곡류·소스·국·채소 요리만 본다 (빵, 후식, 달걀 요리, 샌드위치는 뺀다)
    .filter((c) => /[LEOPQ]/.test(c.group))
    .map((c) => {
      const names = c.ingredients.map((i) => i.name);
      const meat = proteins.some((p) => names.some((n) => p.test(n) && !/BASE|BROTH|SOUP/.test(n)));
      const hits = techniques.filter((t) => t.en.test(c.name) || t.en.test(c.method));
      let s = 0;
      if (meat) s += 5;
      if (proteins.includes(GROUND) && names.some((n) => GROUND.test(n))) s += 3;
      for (const t of hits) s += t.en.test(c.name) ? 4 : 3;
      if (/minute|hour/.test(c.method)) s += 1;
      if (!pasta && names.some((n) => /SOY SAUCE/.test(n))) s += 1;
      if (frying && /OVEN|BAKED/.test(c.name)) s -= 4;
      // 이미 익힌 고기나 완제품을 데우는 카드는 익히는 시간의 근거가 되지 못한다
      const reheats = /COOKED|CANNED|BREADED|FROZEN/.test(c.name) || names.some((n) => /COOKED/.test(n) && proteins.some((p) => p.test(n)));
      return { c, s, ok: hits.length > 0 && !reheats && (meat || !proteins.length) };
    })
    .filter((x) => x.ok)
    .sort((a, b) => b.s - a.s || a.c.id.localeCompare(b.c.id));
  const army: Card[] = [];
  for (const { c } of scored) {
    // 같은 음식의 변형(번호 뒤 두 자리만 다른 것)은 한 번만 쓴다
    if (army.some((a) => a.id.slice(0, -2) === c.id.slice(0, -2))) continue;
    army.push(c);
    if (army.length === 2) break;
  }

  // 한식 조리법은 조리법과 주재료가 모두 맞거나 이름이 같은 것만 쓴다 (양념 이름만 겹친 나물무침 같은 것이 걸리지 않게)
  const koProteins = PROTEIN.filter(([, en]) => proteins.includes(en)).map(([ko]) => ko);
  const want = bigrams(dishName.replace(/간장|고추장|된장|양념|덮밥|볶음|도시락|소스/g, " "));
  const korean = book.korean
    .map((c) => {
      const tech = techniques.some((t) => t.ko.test(c.name));
      const meat = koProteins.some((p) => p.test(c.name) || p.test(c.ingredients[0]?.name ?? ""));
      const same = [...bigrams(c.name.replace(/간장|고추장|된장|양념/g, " "))].filter((b) => want.has(b)).length;
      return { c, s: (tech && meat ? 2 : 0) + 2 * same };
    })
    .filter((x) => x.s >= 2)
    .sort((a, b) => b.s - a.s)
    .slice(0, 1)
    .map((x) => x.c);

  // 국내 급식에서 실제로 쓴 조리 순서 1건. 시간은 없지만 넣는 순서의 근거가 된다
  const canteen = book.canteen
    .map((c) => {
      const tech = techniques.some((t) => t.ko.test(c.name));
      const meat = koProteins.some((p) => c.ingredients.some((i) => p.test(i.name)));
      return { c, s: (tech && meat ? 2 : 0) + 2 * [...bigrams(c.name)].filter((b) => want.has(b)).length };
    })
    .filter((x) => x.s >= 2)
    .sort((a, b) => b.s - a.s)
    .slice(0, 1)
    .map((x) => x.c);

  // 고른 카드에 없는 재료는 그 재료를 같은 조리법으로 익힌 다른 카드의 단계 하나로 채운다
  const given = [...army, ...korean].map((c) => c.method).join(" ");
  const need = `${dishName} ${keywords.join(" ")} ${[refs[0] ? Object.keys(refs[0].grams) : [], canteen.flatMap((c) => c.ingredients.map((i) => i.name))].flat().join(" ")}`;
  const way = frying ? "나누어 튀긴다" : techniques.some((t) => t.ko.test("볶음")) ? "볶는다" : techniques.some((t) => t.ko.test("찜")) ? "끓인다" : "";
  const pieces = way && !frying ? PIECES.filter(([, ko, en]) => ko.test(need) && !en.test(given)).slice(0, 5).flatMap(([label, , en]): Method[] => {
    let best: { c: Card; n: string; t: string; s: number } | null = null;
    for (const c of book.army) {
      if (!/[LEOPQ]/.test(c.group) || /COOKED|CANNED|FROZEN/.test(c.name)) continue;
      for (const [n, t] of Object.entries(splitSteps(c.method))) {
        // 한 단계에 시간이 있고, 재료 이름이 나오고, 조리 방식이 같아야 한다
        if (!en.test(t) || !minutesIn(t).length || !sameWay(way, t) || (way === "볶는다" && !/saut|stir[- ]?fr|fry|grill|brown/i.test(t)) || (way === "끓인다" && !/simmer|boil/i.test(t)) || /cornstarch|thicken/i.test(t) || /oven|\bbak/i.test(t)) continue;
        // 다 익을 때까지의 시간이 적힌 단계를 먼저 쓴다 (감자 10분 뒤 15분을 더 끓이는 카드의 앞부분만 준 일이 있음, 71번)
        const s = (/stir[- ]?fr/i.test(t) ? 3 : 0) + (way === "끓인다" && /until[^.]*(?:tender|done)/i.test(t) ? 2 : 0) + (c.ingredients.some((i) => /SOY SAUCE/.test(i.name)) ? 1 : 0) - t.length / 400;
        if (!best || s > best.s) best = { c, n, t, s };
      }
    }
    if (!best) return [];
    const { c, n, t } = best;
    return [{ id: c.id, title: `${c.name} (${label} 익히는 단계만)`, where: c.where, text: `${c.name} 중 ${label} 익히는 단계만\n[${c.id}-${n}] ${t}`, parts: { [n]: t }, proteins: proteinKinds(c.ingredients.map((i) => i.name)) }];
  }) : [];
  // 당면은 미군 카드에 없어 농촌진흥청 잡채의 삶는 단계를 준다
  const noodle = /당면/.test(need) && !korean.some((c) => /당면/.test(c.method)) ? book.korean.find((c) => /당면을[^.]*삶/.test(c.method)) : undefined;
  if (noodle) {
    const [n, t] = Object.entries(splitSteps(noodle.method)).find(([, x]) => /당면을[^.]*삶/.test(x))!;
    pieces.push({ id: noodle.id, title: `${noodle.name} (당면 삶는 단계만)`, where: noodle.where, text: `${noodle.name} 중 당면 삶는 단계만\n[${noodle.id}-${n}] ${t}`, parts: { [n]: t }, proteins: [] });
  }
  // 같은 카드가 두 번 뽑히면 단계만 합친다
  const extra: Method[] = [];
  for (const m of pieces) {
    const same = extra.find((x) => x.id === m.id);
    if (!same) extra.push(m);
    else if (!Object.keys(m.parts!).every((n) => same.parts![n])) { same.parts = { ...same.parts, ...m.parts }; same.text += `\n${m.text.split("\n").slice(1).join("\n")}`; }
  }

  // 밥·전분·채소 볶음 규칙은 음식을 쓰기 전에는 필요한지 알 수 없어 늘 준다
  const ids = [...new Set([...techniques.flatMap((t) => t.rules), ...(/굴(?!소스)/.test(words) ? ["규칙126"] : []), ...(/떡볶이|떡국|가래떡/.test(`${words} ${Object.keys(refs[0]?.grams ?? {}).join(" ")}`) ? ["규칙127"] : []), ...((proteins.some((p) => p.test("BEEF")) || refs.some((r) => /쇠고기|소고기/.test(Object.keys(r.grams).join(" ")))) && techniques.some((t) => t.ko.test("볶음")) ? ["규칙08"] : []), ...(/로제|크림|우유|까르보/.test(`${words} ${Object.keys(refs[0]?.grams ?? {}).join(" ")}`) ? ["규칙05", "규칙100"] : []), "규칙95", "규칙02", "규칙06"])];
  const rules = ids.flatMap((id): Method[] => {
    const r = book.rules.get(id);
    return r ? [{ id, title: r.규칙, where: "data/cooking_rules.json", ...(id === "규칙08" ? { proteins: ["소고기"] } : {}), text: `${r.규칙}. 값: ${r.값} (조건: ${r["원문 조건"] || "없음"}. ${r["쓰면 안 되는 경우"]})` }] : [];
  });
  return [...[...army, ...korean, ...canteen].map(toMethod), ...extra, ...rules];
}

export function methodsText(methods: Method[]): string {
  return methods.map((m) => (m.parts ? m.text : `[${m.id}] ${m.text}`)).join("\n\n");
}

/** 글에 나온 조리 시간(분). "1 hour 40 minutes", "7분 30초", "3 to 5 minutes", "20-25 minutes" 를 읽는다 */
export function minutesIn(text: string): number[] {
  const out: number[] = [];
  // "1-1/2" 는 1.5 다
  const plain = text.replace(/(?:(\d+)-)?(\d)\/(\d)(?=\s*(?:to\b|-|hours?|minutes?))/g, (_, w, a, b) => String(Number(w ?? 0) + Number(a) / Number(b)));
  let t = plain.replace(/(\d+)\s*hours?\s*(?:and\s*)?(\d+)\s*minutes?/gi, (_, h, m) => { out.push(Number(h) * 60 + Number(m)); return " "; });
  t = t.replace(/(\d+)\s*분\s*(\d+)\s*초/g, (_, m, s) => { out.push(Number(m) + Number(s) / 60); return " "; });
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)(?:\s*(?:to|-|~)\s*(\d+(?:\.\d+)?))?\s*(hours?|minutes?|seconds?|분|초|시간)/gi)) {
    const k = /^h|시간/i.test(m[3]) ? 60 : /^s|초/i.test(m[3]) ? 1 / 60 : 1;
    for (const x of [m[1], m[2]]) if (x) out.push(Number(x) * k);
  }
  return out;
}

/** 글에 나온 온도(°C) */
export function celsiusIn(text: string): number[] {
  return [...text.matchAll(/(\d{2,3})(?:±\d+)?(?:\s*[~-]\s*(\d{2,3}))?\s*(?:°C|℃)/g)].flatMap((m) => [m[1], m[2]].filter(Boolean).map(Number));
}
