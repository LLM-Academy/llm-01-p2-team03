// 조리 유형별 틀과 뼈대 레시피 (2026-12-16, 실패노트 74번).
// 음식 이름이나 재료마다 규칙을 더하지 않는다. 문제가 나오면 data/cook_frames.json 의 틀이나 검토 질문을 고친다.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { RefRecipe } from "./catalog.ts";
import { findMethods, minutesIn, proteinKinds, type Method, type MethodBook } from "./methods.ts";

interface Frame {
  이름: string;
  알아보기: string;
  순서: string[];
  "익은 상태": string[];
  "물과 농도": string[];
  "흔한 실패": string[];
  근거: string[];
}
interface KoreanRecipe { id: string; name: string; where: string; ingredients: string[]; steps: string[] }

export interface FrameBook {
  common: string[];
  frames: Frame[];
  /** 모든 음식에 똑같이 묻는 검토 질문 */
  questions: string[];
  recipes: KoreanRecipe[];
}

export function loadFrames(dataDir = join(process.cwd(), "data")): FrameBook {
  const read = (f: string) => JSON.parse(readFileSync(join(dataDir, f), "utf-8"));
  const f = read("cook_frames.json") as { 공통: string[]; 틀: Frame[]; "검토 질문": string[] };
  return { common: f.공통, frames: f.틀, questions: f["검토 질문"], recipes: (read("korean_methods.json") as { 레시피: KoreanRecipe[] }).레시피 };
}

/** 음식 이름이 드는 조리 유형. 덮밥처럼 둘 이상일 수 있다 */
export const framesOf = (book: FrameBook, name: string) => book.frames.filter((t) => new RegExp(t.알아보기).test(name)).map((t) => t.이름);

/** 클로드에 주는 틀 글. 음식과 상관없이 늘 같다 */
export function framesText(book: FrameBook): string {
  const part = (label: string, rows: string[]) => `- ${label}: ${rows.join(" / ")}`;
  return [
    "모든 유형",
    ...book.common.map((x) => `- ${x}`),
    ...book.frames.map((t) => [`\n[${t.이름}]`, `- 순서: ${t.순서.map((x, i) => `${i + 1}) ${x}`).join(" ")}`, part("익은 상태", t["익은 상태"]), part("물과 농도", t["물과 농도"]), part("흔한 실패", t["흔한 실패"])].join("\n")),
  ].join("\n");
}

const pairs = (s: string) => {
  // 조리법과 양념 이름은 유형으로 따로 보므로 뺀다
  const t = s.replace(/볶음|조림|구이|튀김|무침|찌개|덮밥|비빔밥|간장|고추장|된장|양념|소스|매콤|돼지고기|쇠고기|소고기|닭고기/g, " ");
  return new Set(t.split(/[^가-힣]+/).flatMap((w) => Array.from({ length: Math.max(0, w.length - 1) }, (_, i) => w.slice(i, i + 2))));
};

/** 뼈대로 쓸 수 있는 실제 레시피를 고른다: 국내 조리 순서 4건까지 + 지금까지 쓰던 자료에서 통째로 준 것. 재료별로 잘라 온 단계는 주지 않는다 */
export function findSkeletons(book: FrameBook, methods: MethodBook, dishName: string, keywords: string[], refs: RefRecipe[]): Method[] {
  const base = findMethods(methods, dishName, keywords, refs).filter((m) => !/단계만\)$/.test(m.title));
  const near = refs[0] ? `${refs[0].name}` : "";
  const named = framesOf(book, dishName);
  const want = new Set(named.length ? named : framesOf(book, near));
  const words = pairs(dishName);
  const kinds = proteinKinds([dishName, ...keywords]);
  const keys = keywords.filter((k) => k.length >= 2);
  const scored = book.recipes
    .map((r) => {
      const same = framesOf(book, r.name).some((x) => want.has(x));
      const name = [...pairs(r.name)].filter((x) => words.has(x)).length;
      const theirs = proteinKinds([r.name, ...r.ingredients]);
      const meat = kinds.length ? (kinds.some((k) => theirs.includes(k)) ? 2 : theirs.length ? -2 : 0) : 0;
      const ing = keys.filter((k) => r.ingredients.some((i) => i.includes(k))).length;
      return { r, ok: same && r.steps.length >= 3, s: 3 * name + meat + ing + (minutesIn(r.steps.join(" ")).length ? 1 : 0) };
    })
    .filter((x) => x.ok && x.s >= 2)
    .sort((a, b) => b.s - a.s || a.r.id.localeCompare(b.r.id));
  const seen = new Set(base.map((m) => m.title));
  const picked: Method[] = [];
  for (const { r } of scored) {
    if (seen.has(r.name)) continue;
    seen.add(r.name);
    const parts = Object.fromEntries(r.steps.map((s, i) => [String(i + 1), s]));
    picked.push({ id: r.id, title: r.name, where: r.where, parts, proteins: proteinKinds([r.name, ...r.ingredients]), text: `${r.name} (가정 분량이 섞임. 양은 쓰지 않는다)\n재료: ${r.ingredients.join(", ")}\n${r.steps.map((s, i) => `[${r.id}-${i + 1}] ${s}`).join("\n")}` });
    if (picked.length === 4) break;
  }
  return [...picked, ...base];
}
