import type { Food, Role } from "./types";
import { ROLE_LABEL } from "./types";

// 쓰지 않을 메뉴 (재고 없음·알레르기·선호도 낮음 등). 영양사가 고른다. 2026-12-10 동료 MVP 피드백 반영.

/**
 * 역할별로 남아 있어야 하는 최소 메뉴 수.
 * 밥·김치는 반복해도 되므로 1개, 국·주찬은 5일 동안 겹치지 않게 5개, 부찬은 하루 2개 × 5일 = 10개 (가정: 반복 금지 5일까지 가능하게)
 */
export const MIN_LEFT: Record<Role, number> = { rice: 1, soup: 5, main: 5, side: 10, kimchi: 1 };

/** 이 메뉴를 빼도 되나. 안 되면 이유 문장 */
export function excludeBlock(foods: Food[], excluded: Set<string>, id: string): string | null {
  const f = foods.find((x) => x.id === id);
  if (!f) return "메뉴 DB에 없어요";
  if (excluded.has(id)) return "이미 뺀 메뉴예요";
  const left = foods.filter((x) => x.role === f.role && !excluded.has(x.id)).length - 1;
  if (left < MIN_LEFT[f.role]) return `'${ROLE_LABEL[f.role]}'은(는) 최소 ${MIN_LEFT[f.role]}개가 남아야 해서 더 뺄 수 없어요.`;
  return null;
}

/** 입력한 이름으로 메뉴 하나를 찾는다. 정확히 같은 이름 → 일부 일치가 하나일 때 */
export function findByName(foods: Food[], query: string): { food: Food } | { error: string } {
  const q = query.replace(/\s+/g, "");
  if (!q) return { error: "메뉴 이름을 넣어 주세요" };
  const norm = (s: string) => s.replace(/\s+/g, "");
  const exact = foods.filter((f) => norm(f.name) === q);
  if (exact.length === 1) return { food: exact[0] };
  const part = exact.length ? exact : foods.filter((f) => norm(f.name).includes(q));
  if (part.length === 1) return { food: part[0] };
  if (part.length === 0) return { error: "메뉴 DB에 없어요" };
  const names = part.slice(0, 5).map((f) => f.name).join(", ");
  return { error: `여러 개예요: ${names}${part.length > 5 ? ` 외 ${part.length - 5}개` : ""}` };
}

/** 화면·API에서 온 뺀 메뉴 목록을 정리한다 */
export function parseExcluded(x: unknown): string[] {
  return Array.isArray(x) ? [...new Set(x.filter((v): v is string => typeof v === "string"))].slice(0, 500) : [];
}
