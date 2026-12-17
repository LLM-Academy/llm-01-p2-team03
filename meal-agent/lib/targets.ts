import standards from "@/data/standards.json";
import type { AgeGroup, GenerateInput, MealTargets } from "./types";

type SexValue = { male: number; female: number };

/** 남·녀 인원 비율로 가중평균 (가정) */
function weighted(v: SexValue, male: number, female: number): number {
  return (v.male * male + v.female * female) / (male + female);
}

const round = (v: number, d = 0) => Math.round(v * 10 ** d) / 10 ** d;

export function computeTargets(input: GenerateInput): MealTargets {
  const { male, female, mealRatio } = input;
  const age: AgeGroup = input.ageGroup ?? (standards.defaultAgeGroup as AgeGroup);
  if (!Number.isFinite(male) || !Number.isFinite(female) || male < 0 || female < 0 || male + female <= 0)
    throw new Error("남·녀 인원을 1명 이상 입력하세요.");
  if (!(mealRatio > 0 && mealRatio <= 1)) throw new Error("한 끼 비율은 0보다 크고 1 이하여야 합니다.");
  if (!standards.ageGroups.includes(age)) throw new Error(`연령대는 ${standards.ageGroups.join(", ")} 중 하나여야 합니다.`);

  const base: MealTargets = {
    kcal: round(weighted(standards.energy_kcal.byAge[age], male, female) * mealRatio),
    kcalTolerancePct: standards.assumptions.kcal_tolerance_pct,
    fiberMinG: round(weighted(standards.fiber_g.byAge[age], male, female) * mealRatio, 1),
    sugarMaxPct: standards.sugar_pct_energy_max.value,
    carbMinPct: standards.carb_pct_energy.min,
    carbMaxPct: standards.carb_pct_energy.max,
    sodiumMaxMg: round(standards.sodium_mg_max.value * mealRatio),
  };
  // 영양사가 고친 값이 있으면 그 값을 쓴다
  const o = input.overrides ?? {};
  for (const k of Object.keys(o) as (keyof MealTargets)[]) {
    const v = o[k];
    if (typeof v === "number" && Number.isFinite(v)) (base[k] as number) = v;
  }
  return base;
}
