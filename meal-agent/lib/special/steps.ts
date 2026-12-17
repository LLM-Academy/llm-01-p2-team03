// 조리 단계에서 고를 수 있는 동작·기구·불 세기·중간 혼합물 이름 (2026-12-16).
// 지시문의 출력 형식(agent.ts)과 검사(check.ts)가 같은 글자를 쓰도록 한곳에 둔다.

import { celsiusIn, cite, minutesIn, proteinKinds, sameWay, type Method } from "./methods.ts";

export const CONFIRM_75 = "가장 두꺼운 곳의 중심온도가 75°C 이상으로 1분 이상 유지됐는지 온도계로 확인한다";
export const CONFIRM_85 = "중심온도가 85°C 이상으로 1분 이상 유지됐는지 온도계로 확인한다";

export const SERVE_IN_2H = "온도를 관리하지 않으면 조리 뒤 2시간 안에 배식을 마친다";

/** 배식·위생 동작. 계량 검사에서는 재료 칸이 비거나 아직 계량하지 않은 재료가 있어도 된다 (새로 재료를 쓰는 단계가 아니다) */
export const CARE_ACTIONS = [
  "배식한다", "따로 씻고 칼과 도마도 따로 쓰며 익힌 음식이 익히지 않은 재료와 닿지 않게 한다",
  "60°C 이상으로 보온한다", "10°C 이하로 보냉한다", SERVE_IN_2H,
] as const;

/** 익히는 동작 */
export const HEAT_ACTIONS = [
  "씻어 30분 이상 불린 뒤 물을 빼고 밥물을 따로 재어 밥을 짓는다", "끓인다", "물을 붓고 끓인다", "졸인다", "끓기 직전까지만 저으며 데운다", "데친다",
  "볶는다", "먼저 나누어 볶는다", "나중에 나누어 볶는다", "나누어 찐다", "나누어 튀긴다", "굽는다", "부친다", "삶는다",
  "끓는 넉넉한 물에 나눠 넣고 저으며 삶되 10분을 넘기지 않고 조금 일찍 익힘을 확인한다",
  "끓는 넉넉한 물에 나눠 넣고 저으며 삶되 8분을 넘기지 않고 조금 일찍 익힘을 확인한다",
  "찬물에 풀어 끓는 소스에 저으며 넣고 걸쭉해질 때까지 약하게 더 끓인다",
] as const;

/** 재료가 서로 섞이는 동작 (튀김옷·반죽에 들어간 달걀을 찾을 때 쓴다) */
export const MIX_ACTIONS = ["섞는다", "밑간한다", "재운다", "무친다", "반죽한다", "옷을 입힌다", "버무린다", "배식 직전에 버무린다"] as const;

export const COOKING_ACTIONS = [
  "해동한다", "씻는다", "식품용으로 허용된 살균제로 소독하고 충분히 헹군다", "손질한다", "썬다", "다진다", "물에 불린다", "물에 푼다",
  ...MIX_ACTIONS, "모양을 빚는다", "말거나 접어 싼다",
  ...HEAT_ACTIONS, CONFIRM_75, CONFIRM_85,
  "물기를 뺀다", "기름을 뺀다", "나온 기름을 걷어 낸다", "건더기를 건져 낸다", "찬물에 식힌다", "펼쳐 식힌다",
  "따로 담는다", "얹는다", "배식 직전에 얹는다",
  ...CARE_ACTIONS,
] as const;

export const TOOLS = ["없음", "칼·도마", "대형 볼", "대형 솥", "회전솥", "취반기", "대형 팬", "철판", "튀김기", "오븐", "찜기", "배식 용기", "보온고", "냉장고"] as const;
export const HEATS = ["해당 없음", "약불", "중불", "센 불"] as const;
/** 앞 단계에서 만들어 뒤 단계에서 이름으로 부르는 것 */
export const MIXTURES = ["양념장", "소스", "육수", "반죽", "튀김옷", "튀김옷 입힌 재료", "밑간한 고기", "밑간한 해산물", "익힌 고기", "익힌 해산물", "부친 달걀", "볶은 채소", "볶은 고기와 채소", "끓이는 찜·국물", "무친 나물", "속재료", "지은 밥", "삶은 면", "완성한 음식"] as const;

/** 시간을 모를 때도 언제 끝낼지 알 수 있게 하는 익은 상태. 음식이 아니라 상태로 적는다 */
export const DONE_SIGNS = ["없음", "한 번 끓어오를 때까지", "가장 단단한 채소에 꼬치가 쉽게 들어갈 때까지", "단단한 채소가 반쯤 익을 때까지", "양파가 투명해질 때까지", "채소가 숨이 죽되 아삭함이 남을 때까지", "향이 날 때까지", "고기 겉면의 붉은색이 없어질 때까지", "고기에 꼬치가 쉽게 들어갈 때까지", "생선 살이 희고 결대로 떨어질 때까지", "해산물이 불투명해질 때까지", "국물이 반쯤 줄 때까지", "국물이 자작해질 때까지", "소스가 재료에 묻을 만큼 걸쭉해질 때까지", "겉이 노릇해질 때까지", "면이나 떡이 속까지 부드러워질 때까지", "다시 볶을 면이라 속이 조금 단단할 때까지", "양념이 고루 묻을 때까지", "속까지 뜨거워질 때까지"] as const;
/** 물의 양을 숫자로 정할 근거가 없을 때 쓰는 말 */
export const WATER_HOW = ["없음", "재료가 잠길 만큼", "재료 높이의 반을 조금 넘게", "재료가 넉넉히 잠길 만큼", "바닥이 눌지 않을 만큼 조금", "반죽이 재료에 고루 묻고 천천히 흘러내릴 만큼", "양념이 풀릴 만큼"] as const;

export interface Step {
  /** 익은 상태 (74번부터). 없는 옛 형식과 구분한다 */
  doneWhen?: string;
  waterHow?: string;
  /** 재료 표 이름 */
  regular: string[];
  lowSugar: string[];
  /** 앞 단계에서 만든 것 */
  uses?: string[];
  action?: string;
  tool?: string;
  heat?: string;
  /** 이 단계에서 만든 것. 없으면 "없음" */
  makes?: string;
  /** 이 단계에 붓는 물 (1인 g). 쓰지 않거나 모르면 0 */
  waterG?: number;
  /** 기름·팬·오븐의 조리 온도(°C). 모르면 0. 음식의 중심온도가 아니다 */
  tempC?: number;
  /** 조리 시간(분). 모르면 0 */
  minMinutes?: number;
  maxMinutes?: number;
  /** 물·온도·시간의 근거 자료 번호. 없으면 빈 배열 */
  basis?: string[];
}

const hasValue = (s: Step) => !!(s.waterG || s.tempC || s.minMinutes || s.maxMinutes);

/** 물·온도·시간을 사람이 읽는 글로. 새 형식이 아니면 빈 글 */
export function valueText(s: Step): string {
  if (!s.basis) return "";
  const lo = s.minMinutes || s.maxMinutes || 0;
  const hi = s.maxMinutes || lo;
  const signs = [!s.waterG && s.waterHow && s.waterHow !== "없음" ? `물은 ${s.waterHow}` : "", s.doneWhen && s.doneWhen !== "없음" ? s.doneWhen : ""].filter(Boolean);
  if (s.doneWhen !== undefined && !hasValue(s)) return signs.length ? ` [${signs.join(" · ")}]` : "";
  const v = [s.waterG ? `물 1인 ${s.waterG}g` : "", s.tempC ? `조리 온도 ${s.tempC}°C` : "", hi ? `${lo === hi ? lo : `${lo}~${hi}`}분` : ""].filter(Boolean);
  if (v.length) return ` [${[...v, ...signs].join(" · ")} · 근거: ${s.basis.join(", ")} · 시험 조리 전 이론값]`;
  return has(HEAT_ACTIONS, s.action) ? " [물·온도·시간 근거 없음, 영양사 확인]" : "";
}

/** 단계마다 실제로 든 재료. 앞 단계에서 만든 것(양념장, 익힌 고기 등)은 그 안의 재료로 푼다 */
export function stepItems(steps: Step[], side: "regular" | "lowSugar"): { names: Set<string>; waterG: number }[] {
  const made = new Map<string, { names: Set<string>; waterG: number }>();
  return steps.map((s) => {
    const names = new Set(s[side]);
    let waterG = s.waterG ?? 0;
    for (const u of s.uses ?? []) {
      made.get(u)?.names.forEach((n) => names.add(n));
      waterG += made.get(u)?.waterG ?? 0;
    }
    const out = { names, waterG };
    if (s.makes && s.makes !== "없음") made.set(s.makes, out);
    return out;
  });
}

/**
 * 근거가 받쳐 주지 않는 숫자를 지운다 (근거 없는 숫자 금지).
 * 남는 숫자는 모두 "준 자료에서, 같은 조리 방식의 바로 그 단계에 나온 범위 안"이다.
 */
export function settleValues(steps: Step[], methods: Method[], skeletons?: string[]): { steps: Step[]; dropped: string[] } {
  const dropped: string[] = [];
  const out = steps.map((s, i) => {
    if (!s.basis || !hasValue(s)) return s;
    const found = s.basis.flatMap((id) => { const c = cite(methods, id); return c ? [{ id, ...c }] : []; });
    // 여러 레시피의 시간을 이어 붙이지 않게, 고른 뼈대 레시피와 일반 규칙의 숫자만 남긴다 (74번)
    const cited = skeletons ? found.filter((c) => c.method.id.startsWith("규칙") || skeletons.includes(c.method.id)) : found;
    const usable = cited.filter((c) => sameWay(s.action ?? "", c.text));
    const why = !s.basis.length ? "근거를 적지 않음" : found.length && !cited.length ? "뼈대로 고르지 않은 레시피의 값" : !cited.length ? "준 자료에 없는 근거" : !usable.length ? "근거 단계의 조리 방식이 다름" : "";
    const text = usable.map((c) => c.text).join("\n");
    const within = (v: number, xs: number[], slack: number) => xs.length > 0 && v >= Math.min(...xs) - slack && v <= Math.max(...xs) + slack;
    const next = { ...s };
    const lost: string[] = [];
    const lo = s.minMinutes || s.maxMinutes || 0;
    const hi = s.maxMinutes || lo;
    if (hi && !(within(lo, minutesIn(text), 0.01) && within(hi, minutesIn(text), 0.01))) { next.minMinutes = 0; next.maxMinutes = 0; lost.push(`시간 ${lo}~${hi}분`); }
    if (s.tempC && !within(s.tempC, celsiusIn(text), 5)) { next.tempC = 0; lost.push(`온도 ${s.tempC}°C`); }
    // 물은 재료표에서 계산하는 값이라 조리 방식이 달라도 되지만, 자료에는 물이 나와야 한다
    const wet = cited.filter((c) => c.method.waterPerMeat || /물|water/i.test(c.method.text));
    if (s.waterG && !wet.length) { next.waterG = 0; lost.push(`물 ${s.waterG}g`); }
    if (lost.length) dropped.push(`${i + 1}단계 ${lost.join(", ")} (${why || "근거 단계에 나온 범위 밖"})`);
    const keep = new Set([...(next.tempC || next.maxMinutes || next.minMinutes ? usable : []), ...(next.waterG ? wet : [])].map((c) => c.id));
    next.basis = hasValue(next) ? s.basis.filter((b) => keep.has(b)) : [];
    return next;
  });
  return { steps: out, dropped };
}

/** 단계를 사람이 읽는 문장으로 */
export function stepText(s: Step): string {
  const names = (rows: string[]) => [...(s.uses ?? []), ...rows].join(", ");
  const regular = names(s.regular);
  const low = names(s.lowSugar);
  const target = regular === low ? regular : `일반 ${regular || "없음"} / 저당 ${low || "없음"}`;
  const how = [s.tool === "없음" ? "" : s.tool, s.heat === "해당 없음" ? "" : s.heat].filter(Boolean).join(" · ");
  return `${how ? `(${how}) ` : ""}${target ? `${target} — ` : ""}${s.action}.${s.makes && s.makes !== "없음" ? ` → ${s.makes}` : ""}${valueText(s)}`;
}

const MEAT = /돼지|돈민찌|돈까스|쇠고기|쇠갈비|쇠곱창|우사태|^닭|통닭|삼계탕용닭|오리고기|오리불고기|삼겹살/;
const EGG = /계란|달걀|메추리알/;
const SHELLFISH = /굴|조개|홍합|꼬막|바지락/;
/** 이름에 고기·굴이 들어가도 양념·육수 재료·젓갈·말린 것 등은 뺀다 */
const NOT_RAW = /소스|양념|다시다|스프|맛나|덮밥|뼈|굴비|젓|말린/;

/** 확인해야 하는 중심온도. 해당하지 않으면 null (생선은 기준을 아직 정하지 않아 보지 않는다) */
export function coreTemp(name: string): 75 | 85 | null {
  if (NOT_RAW.test(name)) return null;
  if (SHELLFISH.test(name)) return 85;
  return MEAT.test(name) || EGG.test(name) ? 75 : null;
}

const has = (list: readonly string[], a?: string) => !!a && list.includes(a);
export const isCare = (action?: string) => has(CARE_ACTIONS, action);

/** 단계마다 실제로 다루는 재료 (앞에서 만든 것을 그 안의 재료로 푼다) 와, 만들기 전에 부른 이름 */
export function expandSteps(steps: Step[], version: "regular" | "lowSugar"): { items: Set<string>[]; early: string[] } {
  const made = new Map<string, Set<string>>();
  const early: string[] = [];
  const items = steps.map((s, i) => {
    const set = new Set(s[version]);
    for (const u of s.uses ?? []) {
      if (!made.has(u)) early.push(`${i + 1}단계 만들기 전에 사용: ${u}`);
      for (const n of made.get(u) ?? []) set.add(n);
    }
    // 같은 이름을 다시 만들면(소스를 섞고 졸이는 경우) 앞의 재료에 더한다
    if (s.makes && s.makes !== "없음") made.set(s.makes, new Set([...(made.get(s.makes) ?? []), ...set]));
    return set;
  });
  return { items, early };
}

/** 고기·달걀·조개류를 익힌 뒤 중심온도를 확인하는 단계가 있는지. 문제 글 목록을 돌려준다 */
export function tempIssues(steps: Step[], version: "regular" | "lowSugar", names: string[]): string[] {
  const { items } = expandSteps(steps, version);
  const out: string[] = [];
  for (const name of new Set(names)) {
    const need = coreTemp(name);
    if (!need) continue;
    // 달걀은 튀김옷·반죽으로 섞인 재료의 온도를 재면 함께 잰 것으로 본다. 고기끼리는 따로 잰다
    const group = new Set([name]);
    if (EGG.test(name)) steps.forEach((s, i) => { if (has(MIX_ACTIONS, s.action) && items[i].has(name)) for (const n of items[i]) group.add(n); });
    const touches = (i: number) => [...group].some((n) => items[i].has(n));
    const heated = steps.findIndex((s, i) => has(HEAT_ACTIONS, s.action) && items[i].has(name));
    const ok = heated >= 0 && steps.some((s, i) => i > heated && (s.action === CONFIRM_85 || (need === 75 && s.action === CONFIRM_75)) && touches(i));
    if (heated < 0) out.push(`${name} 익히는 단계 없음`);
    else if (!ok) out.push(`${name} 익힌 뒤 ${need}°C 1분 확인 단계 없음`);
  }
  return out;
}

/** 볶고 튀기고 부칠 때 쓰는 기름. 참기름·고추기름 같은 향미 기름은 뺀다 */
const OIL = /식용유|옥수수기름|콩기름|카놀라|올리브유|버터(?!구이)|마가린|쇼트닝/;
export const isOil = (name: string) => OIL.test(name) && !/땅콩버터/.test(name);
const OIL_ACTIONS = ["볶는다", "먼저 나누어 볶는다", "나중에 나누어 볶는다", "나누어 튀긴다", "부친다"];

/** 볶거나 튀기거나 부치는데 재료표에 기름이 없으면 그 동작들을 돌려준다 */
export function missingOil(steps: Step[], names: string[]): string[] {
  if (names.some(isOil)) return [];
  return [...new Set(steps.map((s) => s.action ?? "").filter((a) => OIL_ACTIONS.includes(a)))];
}

/** 배식하는 음식에 재료표의 모든 재료가 이어져 있는지, 덮밥이면 밥 위에 얹는지 */
export function serveIssues(steps: Step[], version: "regular" | "lowSugar", names: string[], dishName: string): string[] {
  const { items } = expandSteps(steps, version);
  const served = new Set<string>();
  steps.forEach((s, i) => { if (s.action === "배식한다") for (const n of items[i]) served.add(n); });
  const out: string[] = [];
  const missing = names.filter((n) => !served.has(n));
  if (!steps.some((s) => s.action === "배식한다")) out.push("배식 단계 없음");
  else if (missing.length) out.push(`배식하는 음식에 이어지지 않은 재료: ${missing.join(", ")}`);
  if (/덮밥/.test(dishName) && !steps.some((s, i) => (s.action === "얹는다" || s.action === "배식 직전에 얹는다") && [...items[i]].some((n) => /^쌀|밥/.test(n)))) out.push("덮밥인데 밥 위에 얹는 단계 없음");
  return out;
}

/** 재료마다 익히는 시간이 다른 것. [이름, 우리 재료, 자료의 글, 덜 익기 쉬운 것인지] */
const FOODS: [string, RegExp, RegExp, boolean][] = [
  ["감자", /감자(?!전분)/, /potato|감자/i, true],
  ["당면", /당면/, /당면/, true],
  ["떡", /떡볶이|가래떡|떡국/, /떡/, true],
  ["당근", /당근/, /carrot|당근/i, false],
  ["양파", /양파/, /onion|양파/i, false],
  ["양배추", /양배추/, /cabbage|양배추/i, false],
  ["청경채", /청경채/, /bok choy|청경채/i, false],
  ["버섯", /버섯/, /mushroom|버섯/i, false],
  ["숙주", /숙주/, /bean sprout|숙주/i, false],
];
const MILK = /^우유(?!식빵)/;

const RICE = "씻어 30분 이상 불린 뒤 물을 빼고 밥물을 따로 재어 밥을 짓는다";
const PASTA_WATER = /^끓는 넉넉한 물에 나눠 넣고/;

/**
 * 물·온도·시간 칸 검사. fail 은 고쳐 쓰게 하고 note 는 영양사가 볼 것으로 표시만 한다.
 * 숫자가 자료의 범위 안인지는 settleValues 가 먼저 걸러 낸다. 여기서는 빠진 값과, 자료와 우리 음식이 다른 점을 적는다.
 */
export function valueIssues(steps: Step[], methods: Method[], regular: { name: string; grams: number }[]): { fail: string[]; note: string[] } {
  const fail: string[] = [];
  const note: string[] = [];
  const items = stepItems(steps, "regular");
  const grams = (names: Iterable<string>, ok: (n: string) => boolean) => { const set = new Set(names); return regular.filter((l) => set.has(l.name) && ok(l.name)).reduce((t, l) => t + l.grams, 0); };
  const x = (n: number) => Math.round(n * 100) / 100;
  steps.forEach((s, i) => {
    if (!s.basis) return;
    const at = `${i + 1}단계`;
    const lo = s.minMinutes ?? 0;
    const hi = s.maxMinutes ?? 0;
    const water = s.waterG ?? 0;
    if ([lo, hi, water, s.tempC ?? 0].some((v) => !Number.isFinite(v) || v < 0) || (hi > 0 && lo > hi)) fail.push(`${at} 물·온도·시간 숫자 오류`);
    if (s.action === "나누어 튀긴다" && !s.tempC) fail.push(`${at} 튀김 기름 온도 없음 (규칙71·76 참고)`);
    if (s.action === RICE) {
      const rice = grams(items[i].names, (n) => /^쌀/.test(n));
      if (!water) fail.push(`${at} 밥물 없음 (규칙95 참고)`);
      else if (rice && (water / rice < 1.1 || water / rice > 1.25)) fail.push(`${at} 밥물이 마른 쌀의 ${x(water / rice)}배 (규칙95는 1.125~1.22배)`);
    }
    if (PASTA_WATER.test(s.action ?? "")) {
      const dry = grams(items[i].names, (n) => /스파게티|마카로니|파스타|면/.test(n));
      if (!water) fail.push(`${at} 면 삶는 물 없음 (규칙97 참고)`);
      else if (dry && (water / dry < 5.5 || water / dry > 8.5)) fail.push(`${at} 삶는 물이 건면의 ${x(water / dry)}배 (규칙97·119는 5.6~8.3배)`);
    }
    if (["물을 붓고 끓인다", "삶는다", "데친다", "물에 푼다"].includes(s.action ?? "") && !water) {
      if (s.waterHow === "없음") fail.push(`${at} 물을 쓰는데 양도 정도도 없음`);
      else note.push(`${at} 물의 양 근거 없음`);
    }
    // 밥 짓는 시간은 취반기에 맡긴다
    if (has(HEAT_ACTIONS, s.action) && s.action !== RICE && !hi && !lo) {
      if (s.doneWhen === "없음") fail.push(`${at} 시간도 익은 상태도 없어 언제 끝나는지 알 수 없음`);
      else note.push(`${at} 시간 근거 없음`);
    }
    const ours = proteinKinds([...items[i].names]);
    for (const b of new Set(s.basis)) {
      const c = cite(methods, b);
      if (!c) { fail.push(`${at} 준 자료에 없는 근거: ${b}`); continue; }
      const theirs = c.method.proteins ?? proteinKinds([c.text]);
      // 규칙95 같은 일반 규칙에는 고기가 나오지 않으므로 견주지 않는다
      if (ours.length && theirs.length && !ours.some((k) => theirs.includes(k)) && (lo || hi)) note.push(`${at} 시간은 ${theirs.join("·")} 자료(${b})의 값. 우리 재료는 ${ours.join("·")}`);
      const meat = grams(items[i].names, (n) => proteinKinds([n]).length > 0);
      if (water && meat && c.method.waterPerMeat && Math.abs(water / meat / c.method.waterPerMeat - 1) > 0.3) note.push(`${at} 물이 고기의 ${x(water / meat)}배 (자료 ${b}는 ${x(c.method.waterPerMeat)}배)`);
    }
  });
  foodIssues(steps, methods, items.map((x) => x.names), fail, note);
  return { fail, note: [...new Set(note)] };
}

/** 숫자는 자료와 같아도 재료가 다르거나, 덜 익거나, 범위가 뜻이 없거나, 우유를 끓이는 경우 (71번 실제 실행에서 나온 문제) */
function foodIssues(steps: Step[], methods: Method[], items: Set<string>[], fail: string[], note: string[]): void {
  const heated = (i: number) => has(HEAT_ACTIONS, steps[i].action) && steps[i].action !== RICE;
  const of = (i: number, re: RegExp) => [...items[i]].some((n) => re.test(n));
  const top = (s: Step) => s.maxMinutes || s.minMinutes || 0;
  // 자료의 단계마다 (번호, 글)
  const given = methods.flatMap((m) => (m.parts ? Object.keys(m.parts).map((n) => `${m.id}-${n}`) : [m.id])).map((id) => ({ id, text: cite(methods, id)!.text })).filter((x) => minutesIn(x.text).length);

  steps.forEach((s, i) => {
    const lo = s.minMinutes || s.maxMinutes || 0;
    const hi = top(s);
    if (heated(i) && hi >= lo * 3 && hi - lo >= 3) fail.push(`${i + 1}단계 시간 ${lo}~${hi}분은 범위가 너무 넓음. 서로 다른 재료나 자료의 시간을 합치지 말고 그 단계 재료의 시간 하나만 쓴다`);
    if (s.doneWhen === undefined && heated(i) && s.action !== "끓기 직전까지만 저으며 데운다" && of(i, MILK)) fail.push(`${i + 1}단계 우유가 든 것을 "${s.action}". 우유는 다른 재료를 다 익힌 뒤 넣고 "끓기 직전까지만 저으며 데운다"를 고른다 (규칙05)`);
  });
  // 새 형식은 재료마다 만든 규칙 대신 뼈대 레시피와 검토 단계가 본다 (74번). 아래는 옛 기록을 다시 검사할 때만 쓴다
  if (steps.some((s) => s.doneWhen !== undefined)) return;
  if (steps.some((_, i) => of(i, MILK)) && steps.some((_, i) => of(i, /^토마토/))) note.push("우유와 토마토가 함께 들어감. 오래 데우면 엉기기 쉬워 짧게 데운다 (규칙100)");

  for (const [label, ko, en, slow] of FOODS) {
    const at = steps.flatMap((_, i) => (heated(i) && of(i, ko) ? [i] : []));
    if (!at.length) continue;
    const first = steps[at[0]];
    const cited = (first.basis ?? []).flatMap((b) => cite(methods, b)?.text ?? []).filter((t) => minutesIn(t).length);
    if (top(first) && !cited.some((t) => en.test(t))) {
      const better = given.find((x) => en.test(x.text) && sameWay(first.action ?? "", x.text));
      if (slow && better) fail.push(`${at[0] + 1}단계 시간의 근거에 ${label}이(가) 없음. ${better.id}의 시간을 쓰거나 단계를 나눈다`);
      else note.push(`${at[0] + 1}단계 시간은 ${label}의 근거가 아님`);
    }
    // 감자처럼 덜 익기 쉬운 것은 익는 시간의 합을 "부드러워질 때까지"라고 적힌 자료와 견준다
    const done = slow ? given.filter((x) => en.test(x.text) && /until[^.]*tender/i.test(x.text) && sameWay(first.action ?? "", x.text)) : [];
    if (!done.length) continue;
    const need = Math.min(...done.map((x) => Math.max(...minutesIn(x.text))));
    const least = at.reduce((t, i) => t + (steps[i].minMinutes || top(steps[i])), 0);
    if (least >= need) continue;
    const text = `${label} 익히는 시간의 합이 ${least}분부터라 자료(${done[0].id})의 ${need}분보다 짧음`;
    if (at.every((i) => top(steps[i]))) fail.push(text);
    else note.push(`${text} (시간이 빈 단계가 있어 확인 필요)`);
  }

  // 얇은 소고기: 대량조리 카드는 고기를 볶은 뒤 다른 재료와 3분을 더 볶는다 (규칙08)
  const beef = steps.flatMap((s, i) => (/볶는다/.test(s.action ?? "") && proteinKinds([...items[i]]).includes("소고기") ? [i] : []));
  const more = beef.slice(1).reduce((t, i) => t + top(steps[i]), 0);
  if (more > 3) note.push(`소고기를 익힌 뒤 채소와 ${more}분까지 더 볶음 (규칙08의 대량조리 카드는 3분). 고기를 따로 두었다가 마지막에 합치는 것을 검토`);
}

/**
 * 한 번에 조리할 양. 급식소 기구를 모르므로 기구 크기마다 몇 번에 나눌지 계산한다.
 * 튀김: 학교급식에서 실제로 쓴 조건 두 가지가 모두 기름 3.6 L 에 1 kg (규칙113)
 * 볶음: 기구 크기가 적힌 자료가 없다. 대량조리 카드가 25~50인분씩 나눈 것만 있다 (규칙06·114)
 * 밥: 취반기 1단에 쌀 6 kg 까지 (규칙117)
 */
export interface Kitchen {
  /** 튀김기에 채우는 기름 (L) */
  fryerOilL?: number | null;
  /** 볶음솥에서 평소 한 번에 볶는 양 (kg) */
  stirFryKg?: number | null;
}

export function batchPlan(steps: Step[], regular: { name: string; grams: number }[], servings = 100, kitchen: Kitchen = {}): string[] {
  const items = stepItems(steps, "regular");
  const out: string[] = [];
  const kg1 = (n: number) => Math.round(n * 10) / 10;
  steps.forEach((s, i) => {
    const g = regular.filter((l) => items[i].names.has(l.name) && !isOil(l.name)).reduce((t, l) => t + l.grams, 0);
    const kg = ((g + (/튀긴다/.test(s.action ?? "") ? items[i].waterG : 0)) * servings) / 1000;
    if (!kg) return;
    if (s.action === "나누어 튀긴다") {
      const at = (kitchen.fryerOilL ? [kitchen.fryerOilL] : [18, 36, 54]).map((L) => `기름 ${L} L면 ${kg1(L / 3.6)} kg씩 ${Math.ceil(kg / (L / 3.6) - 1e-9)}번`);
      out.push(`${i + 1}단계 튀기기: 모두 ${kg1(kg)} kg → ${at.join(" / ")}. 다른 크기는 기름 L ÷ 3.6 = 한 번에 넣을 kg (규칙113, 생닭·냉동 돈가스를 튀긴 조건). 넣기 전에 기름 온도가 돌아왔는지 확인한다(규칙75).`);
    } else if (/볶는다/.test(s.action ?? "") && kitchen.stirFryKg) {
      out.push(`${i + 1}단계 볶기: 모두 ${kg1(kg)} kg → ${kitchen.stirFryKg} kg씩 ${Math.ceil(kg / kitchen.stirFryKg - 1e-9)}번 (급식소가 적어 준 1회 양)`);
    } else if (/볶는다/.test(s.action ?? "")) {
      out.push(`${i + 1}단계 볶기: 모두 ${kg1(kg)} kg → ${Math.ceil(servings / 50)}~${Math.ceil(servings / 25)}번에 나눔 (한 번에 ${kg1((kg * 25) / servings)}~${kg1((kg * 50) / servings)} kg, 25~50인분). 대량조리 카드의 채소 볶음이 나눈 방식이며(규칙06·114) 솥 크기는 적혀 있지 않다. 바닥에 한 겹으로 깔리지 않으면 더 나눈다(규칙88·91).`);
    } else if (s.action === RICE) {
      const rice = (regular.filter((l) => items[i].names.has(l.name) && /^쌀/.test(l.name)).reduce((t, l) => t + l.grams, 0) * servings) / 1000;
      out.push(`${i + 1}단계 밥: 쌀 ${kg1(rice)} kg → 취반기 ${Math.ceil(rice / 6 - 1e-9)}단 (1단에 쌀 6 kg까지, 규칙117)`);
    }
  });
  return out;
}

/** 씻는 단계에 나오지 않은 채소 */
export function unwashed(steps: Step[], names: string[], needs: (n: string) => boolean): string[] {
  const washed = new Set(steps.filter((s) => /씻는다|씻고|소독/.test(s.action ?? "")).flatMap((s) => [...s.regular, ...s.lowSugar]));
  return names.filter((n) => needs(n) && !washed.has(n));
}

/** 빠뜨리기 쉬운 지시: 2시간 안 배식, 고기 나눠 볶기. 막지 않고 사람이 보게 표시만 한다 */
export function careNotes(steps: Step[]): string[] {
  const { items } = expandSteps(steps, "regular");
  const out: string[] = [];
  if (!steps.some((s) => s.action === SERVE_IN_2H)) out.push("2시간 안 배식 단계 없음");
  steps.forEach((s, i) => { if (s.action === "볶는다" && [...items[i]].some((n) => MEAT.test(n) && coreTemp(n) === 75)) out.push(`${i + 1}단계 고기를 나누어 볶는다는 말 없음`); });
  return out;
}

/** 특징 글이 음식 이름을 되풀이한 것뿐인지 (예: 제육덮밥의 특징이 "덮밥 형태의 제육 메뉴") */
export function repeatsName(feature: string, ...names: string[]): boolean {
  const all = names.join(" ").replace(/\s/g, "");
  const words = feature.split(/[^가-힣a-zA-Z0-9]+/).filter((w) => w && !/^(형태|모양|스타일|방식|메뉴|음식|요리)(의|로|인|을|를)?$/.test(w));
  return words.every((w) => all.includes(w) || (w.length > 2 && all.includes(w.replace(/(의|로|인|을|를|이|가|은|는)$/, ""))));
}
