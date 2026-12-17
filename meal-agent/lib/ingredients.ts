import dict from "../data/ingredients.json" with { type: "json" };
import type { Food } from "./types";

// 버전 4: 메뉴 이름에서 주재료를 뽑는다. 규칙은 data/ingredients.json (사람이 검수할 수 있게 데이터로 둠)

export type ProteinKind = "animal" | "plant";
interface Rule {
  name: string; protein?: ProteinKind; words: string[];
  /** 이 말이 들어 있으면 그 부분은 무시 (예: 오리 ← 가오리) */
  exclude?: string[];
  /** 이 말이 이름에 있으면 규칙을 쓰지 않는다. 단 strongWords 가 있으면 쓴다 (예: 돼지 장조림은 소고기 아님) */
  notWith?: string[]; strongWords?: string[];
}
const RULES = (dict as { rules: Rule[] }).rules;

/** 이름에 드러난 주재료 목록. 못 찾으면 빈 배열(= 재료 미상) */
export function ingredientsOf(name: string): string[] {
  const n = name.replace(/\s+/g, "");
  return RULES.filter((r) => {
    let s = n;
    for (const x of r.exclude ?? []) s = s.split(x).join("·");
    if (r.notWith?.some((x) => n.includes(x)) && !r.strongWords?.some((x) => n.includes(x))) return false;
    return r.words.some((w) => s.includes(w));
  }).map((r) => r.name);
}

const PROTEIN = new Map(RULES.filter((r) => r.protein).map((r) => [r.name, r.protein!]));

/** 이 음식이 단백질 메뉴인가. plantOk=true 면 두부·콩도 인정 */
export function hasProtein(food: Pick<Food, "name">, plantOk: boolean): boolean {
  return ingredientsOf(food.name).some((i) => PROTEIN.get(i) === "animal" || (plantOk && PROTEIN.get(i) === "plant"));
}
