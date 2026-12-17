import type { Food, Role } from "./types";

/** 역할별로 Claude 에 보여 줄 후보 수 (밥·김치는 전부) */
const LIMIT: Record<Role, number> = { rice: 99, kimchi: 99, soup: 35, main: 40, side: 40 };

/** 시드가 같으면 같은 결과가 나오는 섞기 (시연·테스트 재현용) */
function seededShuffle<T>(arr: T[], seed: number): T[] {
  const a = [...arr];
  let s = seed >>> 0 || 1;
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function pickCandidates(foods: Food[], seed: number): Food[] {
  const out: Food[] = [];
  for (const role of Object.keys(LIMIT) as Role[]) {
    const pool = foods.filter((f) => f.role === role);
    out.push(...seededShuffle(pool, seed + role.length).slice(0, LIMIT[role]));
  }
  return out;
}
