// 검수용: 모든 국·주찬·부찬의 주재료 태그를 출력한다. node scripts/review-ingredients.mjs > out.txt
import fs from "node:fs";
const { ingredientsOf } = await import("../lib/ingredients.ts");
const foods = JSON.parse(fs.readFileSync(new URL("../data/foods.json", import.meta.url), "utf8")).foods;
const by = {};
for (const f of foods) if (["soup", "main", "side"].includes(f.role)) (by[f.role] ??= []).push(`${f.name} → ${ingredientsOf(f.name).join(",") || "미상"}`);
for (const [r, l] of Object.entries(by)) { console.log(`## ${r} (${l.filter((x) => !x.endsWith("미상")).length}/${l.length})`); console.log(l.join("\n")); }
