import type { Food } from "@/lib/types";

// 테스트용 가짜 음식. 계산 검증 목적이라 값은 계산하기 쉬운 숫자로 둔다 (실제 음식 값 아님)
export const F = (id: string, role: Food["role"], kcal: number, carbG: number, sugarG: number | null, fiberG: number | null, sodiumMg: number): Food =>
  ({ id, name: id, role, servingG: 100, kcal, carbG, sugarG, fiberG, sodiumMg });

export const foods: Food[] = [
  F("R1", "rice", 300, 66, 0, 1, 0),
  F("R2", "rice", 300, 66, 0, 3, 0),
  F("S1", "soup", 100, 5, 1, 2, 800),
  F("S2", "soup", 100, 5, 1, 2, 300),
  F("S3", "soup", 100, 5, 1, 2, 300),
  F("S4", "soup", 100, 5, 1, 2, 300),
  F("S5", "soup", 100, 5, 1, 2, 300),
  F("S6", "soup", 100, 5, 1, 2, 300),
  F("M1", "main", 200, 5, 60, 1, 200), // 당류 많은 주찬
  F("M2", "main", 200, 5, 1, 1, 200),
  F("M3", "main", 200, 5, 1, 1, 200),
  F("M4", "main", 200, 5, 1, 1, 200),
  F("M5", "main", 200, 5, 1, 1, 200),
  F("M6", "main", 200, 5, 1, 1, 200),
  ...Array.from({ length: 12 }, (_, i) => F(`D${i + 1}`, "side", 50, 5, 1, 2, 100)),
  F("K1", "kimchi", 20, 3, 1, 1, 300),
];
