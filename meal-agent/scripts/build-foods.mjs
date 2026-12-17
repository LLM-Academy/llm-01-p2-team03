// 원본 영양 CSV → 1인분 기준 음식 목록(JSON)
//
// 사용법
//   node scripts/build-foods.mjs aihub <csv경로>   → data/foods.local.json (로컬 개발용, 저장소 제외)
//   node scripts/build-foods.mjs mfds  <csv경로>   → data/foods.json (전국통합식품영양성분정보(음식) 표준데이터)
//
// 한 끼 구성 역할(role)은 음식 이름(과 분류명)으로 정한다. 규칙에 걸리지 않는 음식은 후보에서 뺀다.

import fs from "node:fs";
import path from "node:path";

const [mode, csvPath] = process.argv.slice(2);
if (!["aihub", "mfds"].includes(mode) || !csvPath) {
  console.error("사용법: node scripts/build-foods.mjs <aihub|mfds> <csv경로>");
  process.exit(1);
}

// ---------- CSV 읽기 (따옴표 지원, UTF-8/CP949 자동) ----------
function readText(p) {
  const buf = fs.readFileSync(p);
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(buf);
  if (!utf8.includes("�")) return utf8.replace(/^﻿/, "");
  return new TextDecoder("euc-kr").decode(buf);
}

function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((v) => v !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  const header = rows.shift().map((h) => h.trim());
  return rows.map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? "").trim()])));
}

const num = (v) => {
  if (v === undefined || v === null) return null;
  const s = String(v).replace(/,/g, "").trim();
  if (s === "" || s === "-") return null;
  const n = Number(s.replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : null;
};

// ---------- 한 끼 구성 역할 분류 ----------
const RICE = /^(쌀|기타잡곡|잡곡|콩|보리|현미|흑미|감자|수수|귀리|조|팥|발아현미|오곡)밥$/;
const KIMCHI_EXTRA = ["깍두기", "동치미", "나박김치", "오이소박이", "배추겉절이", "고들빼기", "총각김치"];
const EXCLUDE = /(밥$|초밥|김밥|롤|국밥|덮밥|볶음밥|비빔밥|라면|국수|면$|우동|짬뽕|자장|짜장|스파게티|죽$|스프|떡$|떡국|만둣국|만두|과$|약식|경단|백설기|송편|인절미|절편|증편|부꾸미|다식|산자|강정$|젓갈|젓$|장아찌|피클|단무지$|오이지|게장|회$|숙회|사시미|육회|물회|훈제연어|생연어|맛탕|전병|라볶이|떡볶이|꼬막)/;
const SOUP = /(국|탕|찌개|전골|개장)$/;
const PROTEIN = /(돼지|소고기|소갈비|소불고기|소양념|소곱창|닭|오리|고기|불고기|갈비|곱창|족발|수육|햄|소세지|소시지|어묵|생선|고등어|삼치|갈치|꽁치|동태|조기|가자미|코다리|북어|대구|도미|아귀|오징어|낙지|주꾸미|문어|새우|해물|굴|홍합|두부|달걀|계란|메추리알|육전|동그랑땡|돈가스|치킨|탕수육|깐풍기|떡갈비|스테이크|데리야끼|훈제오리|순대|쥐포|미꾸라지|모래집|골뱅이|회무침|홍어)/;
const MAIN_METHOD = /(찜|구이|볶음|조림|튀김|가스|강정|불고기|갈비|수육|족발|전|부침|스테이크|데리야끼|탕수육|깐풍기|말이|꼬치|무침|김치)$/;
const SIDE_METHOD = /(나물|무침|생채|볶음|조림|전|부침개|부침|묵|잡채|탕평채|냉채|겉절이|구이|튀김|채$)/;

function classify(name, category = "") {
  const n = name.replace(/\s/g, "");
  if (RICE.test(n)) return "rice";  // 밥 판정이 EXCLUDE(밥$)보다 먼저다
  if (EXCLUDE.test(n)) return null;
  if (n === "닭볶음탕") return "main";
  if (SOUP.test(n) && !/냉채/.test(n)) return "soup";
  if (KIMCHI_EXTRA.includes(n) || (/김치$/.test(n) && !/(두부김치|볶음김치)$/.test(n))) return "kimchi";
  if (PROTEIN.test(n) && MAIN_METHOD.test(n)) return "main";
  if (SIDE_METHOD.test(n)) return "side";
  if (/(반찬|나물|무침)/.test(category)) return "side";
  return null;
}

// ---------- 원본별 변환 ----------
const text = readText(csvPath);
const rows = parseCsv(text);
let foods = [];
let source;

if (mode === "aihub") {
  // 열: 음식명,중량(g),에너지(kcal),탄수화물(g),당류(g),지방(g),단백질(g),나트륨(mg) — 이미 1인분 값
  source = "AI 허브 음식 영양정보 (로컬 개발용, 제3자 제공 금지)";
  foods = rows.map((r, i) => ({
    id: `A${String(i + 1).padStart(4, "0")}`,
    name: r["음식명"],
    role: classify(r["음식명"]),
    servingG: num(r["중량(g)"]),
    kcal: num(r["에너지(kcal)"]),
    carbG: num(r["탄수화물(g)"]),
    sugarG: num(r["당류(g)"]),
    fiberG: null, // 이 데이터에는 식이섬유 열이 없다
    sodiumMg: num(r["나트륨(mg)"]),
  }));
} else {
  // 전국통합식품영양성분정보(음식) 표준데이터 (식약처, 공공데이터포털 15100070)
  // - 구내식당에 맞는 '산업체급식(재료량 기반 산출 함량)' 음식만 쓴다.
  // - 산업체급식 김치류는 4종뿐이라 김치만 가정식(분석)·외식(분석) 값으로 보충한다.
  // - 1인분 = 식품중량 ÷ 영양성분함량기준량(100g) × 성분값. 산업체급식 식품중량은 ml로 적혀 있어 1ml = 1g으로 본다(가정).
  source = "식품의약품안전처 전국통합식품영양성분정보(음식) 표준데이터 (공공데이터포털 15100070) — 산업체급식 음식, 김치는 가정식·외식 분석값 보충";
  const header = Object.keys(rows[0] ?? {});
  for (const k of ["식품코드", "식품명", "식품기원명", "식품대분류명", "영양성분함량기준량", "식품중량", "에너지(kcal)", "탄수화물(g)", "당류(g)", "식이섬유(g)", "나트륨(mg)"]) {
    if (!header.includes(k)) console.warn(`⚠ 열을 찾지 못함: ${k}`);
  }
  const ORIGIN_RANK = (o) => (o.startsWith("산업체급식") ? 0 : o.startsWith("가정식(분석") ? 1 : o.startsWith("외식(분석") ? 2 : 9);
  const MAIN_OR_SIDE = new Set(["구이류", "조림류", "찜류", "튀김류", "전·적 및 부침류", "볶음류"]);
  const RICE_EXCLUDE = /(덮밥|비빔밥|볶음밥|국밥|김밥|초밥|묵밥|주먹밥|알밥|잡채밥|짬뽕밥|라이스|카레|짜장|리조또|오므)/;
  const roleOf = (name, cat) => {
    const base = name.split("_")[0].replace(/\s/g, "");
    const full = name.replace(/\s/g, "");
    if (/(떡볶이|라볶이|재배)/.test(full)) return null; // 분식류, 재배 시기별 김치 중복은 뺀다
    if (cat === "밥류") return /밥$/.test(base) && !RICE_EXCLUDE.test(base) ? "rice" : null;
    if (cat === "국 및 탕류" || cat === "찌개 및 전골류") return "soup";
    if (cat === "김치류") return /물김치|동치미|나박/.test(base) ? null : "kimchi"; // 국물 김치는 국과 겹쳐 뺀다
    if (MAIN_OR_SIDE.has(cat)) return /(맛탕|부각|튀각|감자튀김|고구마튀김)/.test(base) ? (/(맛탕)/.test(base) ? null : "side") : PROTEIN.test(full) ? "main" : "side";
    if (cat === "나물·숙채류") return "side";
    if (cat === "생채·무침류") return /(샐러드|냉채)/.test(base) && PROTEIN.test(full) ? "main" : "side";
    return null;
  };
  const display = (name) => { const [h, ...rest] = name.split("_"); return rest.length ? `${h}(${rest.join("·")})` : h; };
  foods = rows
    .filter((r) => (r["식품대분류명"] === "김치류" ? ORIGIN_RANK(r["식품기원명"]) <= 2 : ORIGIN_RANK(r["식품기원명"]) === 0))
    .sort((a, b) => ORIGIN_RANK(a["식품기원명"]) - ORIGIN_RANK(b["식품기원명"]))
    .map((r) => {
      const base = num(r["영양성분함량기준량"]) ?? 100;
      const weight = num(r["식품중량"]);
      const f = weight && base ? weight / base : null;
      const scale = (v) => (v === null || f === null ? null : Math.round(v * f * 100) / 100);
      return {
        id: `M${r["식품코드"]}`,
        name: display(r["식품명"]),
        role: roleOf(r["식품명"], r["식품대분류명"]),
        origin: r["식품기원명"],
        servingG: weight,
        kcal: scale(num(r["에너지(kcal)"])),
        carbG: scale(num(r["탄수화물(g)"])),
        sugarG: scale(num(r["당류(g)"])),
        fiberG: scale(num(r["식이섬유(g)"])),
        sodiumMg: scale(num(r["나트륨(mg)"])),
      };
    });
}

// 1인분 중량·열량·탄수화물·나트륨이 없는 음식, 역할이 없는 음식은 뺀다 (계획 6번: 식품중량이 없으면 후보 제외)
const kept = foods.filter((f) => f.name && f.role && f.servingG && f.kcal && f.carbG !== null && f.sodiumMg !== null && (mode === "aihub" || (f.sugarG !== null && f.fiberG !== null)));
// 이름이 같은 음식은 처음 것만 남긴다
const seen = new Set();
const unique = kept.filter((f) => (seen.has(f.name) ? false : (seen.add(f.name), true)));

const out = { source, builtAt: new Date().toISOString().slice(0, 10), count: unique.length, foods: unique };
const outPath = path.join(import.meta.dirname, "..", "data", mode === "aihub" ? "foods.local.json" : "foods.json");
fs.writeFileSync(outPath, JSON.stringify(out, null, 1));

const byRole = unique.reduce((a, f) => ((a[f.role] = (a[f.role] ?? 0) + 1), a), {});
console.log(`원본 ${rows.length}건 → 후보 ${unique.length}건`, byRole, "→", path.relative(process.cwd(), outPath));
