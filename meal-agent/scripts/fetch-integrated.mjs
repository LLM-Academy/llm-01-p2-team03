// 공공데이터포털 "전국통합식품영양성분정보표준데이터"(publicDataPk=15100064, 원재료·가공식품·음식 통합)를 CSV(UTF-8)로 받는다.
// 포털의 CSV 다운로드 버튼과 같은 요청(/download/columList.json → /download/standard.json, 1만 건씩)을 보낸다.
// 사용법: node scripts/fetch-integrated.mjs  → data/raw/integrated_mfds.csv (2026-12-14, 레시피 재료 영양 계산용)

import fs from "node:fs";
import path from "node:path";

const PK = "15100064";
const BASE = "https://www.data.go.kr";
const UA = { "User-Agent": "Mozilla/5.0", Accept: "application/json", Referer: `${BASE}/data/${PK}/standard.do` };

async function getJson(url) {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

const header = await getJson(`${BASE}/download/columList.json?pk=${PK}&ext=CSV`);
const headerKr = header.columList.map((c) => c.columNm);
const headerEn = header.columList.map((c) => c.columCode);
const total = header.totalCount;
const perPage = 10000;
console.log(`열 ${headerKr.length}개, 전체 ${total}건, 파일명 ${header.fileName}`);

const esc = (v) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const lines = [headerKr.map(esc).join(",")];
for (let page = 1; page <= Math.ceil(total / perPage); page++) {
  const q = new URLSearchParams({ svcTableNm: header.tableVO.svcTableNm, totalCount: String(total), perPage: String(perPage), page: String(page) });
  for (const c of header.tableVO.colNmList) q.append("colNmList", c);
  const rows = await getJson(`${BASE}/download/standard.json?publicDataPk=${PK}&${q}`);
  for (const r of rows) lines.push(headerEn.map((k) => esc(r[k])).join(","));
  console.log(`  ${page}쪽: ${rows.length}건`);
}

const outDir = path.join(import.meta.dirname, "..", "data", "raw");
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, "integrated_mfds.csv");
fs.writeFileSync(out, "﻿" + lines.join("\n"));
console.log(`저장: ${path.relative(process.cwd(), out)} (${lines.length - 1}건)`);
