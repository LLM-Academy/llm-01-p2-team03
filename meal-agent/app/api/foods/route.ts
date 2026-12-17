import { loadFoodDb } from "@/lib/foods";

export const runtime = "nodejs";

/** 화면의 '쓰지 않을 메뉴' 자동완성·예시용 메뉴 목록 (이름·역할·당류만) */
export async function GET() {
  const db = loadFoodDb();
  return Response.json({ builtAt: db.builtAt, foods: db.foods.map((f) => ({ id: f.id, name: f.name, role: f.role, sugarG: f.sugarG, kcal: f.kcal })) });
}
