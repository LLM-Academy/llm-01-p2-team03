import fs from "node:fs";
import path from "node:path";
import type { Food, FoodDb } from "./types";

const DATA_DIR = path.join(process.cwd(), "data");

/**
 * 공개 데이터(data/foods.json)를 먼저 쓰고, 없으면 로컬 개발용(data/foods.local.json)을 쓴다.
 * 로컬 개발용은 AI 허브 데이터라 배포·저장소에 넣지 않는다.
 */
export function loadFoodDb(): FoodDb {
  for (const [file, isPublic] of [["foods.json", true], ["foods.local.json", false]] as const) {
    const p = path.join(DATA_DIR, file);
    if (fs.existsSync(p)) return { ...(JSON.parse(fs.readFileSync(p, "utf8")) as FoodDb), isPublic };
  }
  throw new Error("음식 영양 데이터가 없습니다. scripts/build-foods.mjs 로 data/foods.json 을 만드세요.");
}

export function indexFoods(foods: Food[]): Map<string, Food> {
  return new Map(foods.map((f) => [f.id, f]));
}
