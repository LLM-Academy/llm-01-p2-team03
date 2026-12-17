import fs from "node:fs";
import path from "node:path";
import items from "../data/priceItems.json" with { type: "json" };
import { pickFruits, pickPrice, type KamisRow, type PriceRule, type PriceSnapshot } from "./price";

// 서버 전용. 공공데이터포털의 '한국농수산식품유통공사_일별 도,소매 가격정보 조회'(15156057)를 불러
// 주재료 단가 저장본(data/prices.json)을 만든다. 명세: https://www.data.go.kr/data/15156057/openapi.do

const FILE = path.join(process.cwd(), "data", "prices.json");
const ENDPOINT = "https://apis.data.go.kr/B552845/perDay/price";
/** 대전 */
const SGG = "2501";
/** 01 소매, 02 도매. 소매가 품목이 더 많다 (바지락 등은 소매만 조사) */
const SE = "01";
/** 주말·휴일에는 조사가 없으므로 최근 며칠을 함께 받아 가장 최근 조사일을 쓴다 */
const DAYS_BACK = 10;
export const PRICE_SOURCE = "KAMIS 농산물유통정보 · 대전 소매 조사 가격 (한국농수산식품유통공사, 공공데이터포털)";

export const priceRules = (items as { rules: PriceRule[] }).rules;

export function priceKey(): string | null {
  const k = process.env.DATA_GO_KR_KEY?.trim();
  // 포털은 인코딩된 키와 디코딩된 키를 함께 준다. 어느 쪽을 넣어도 되게 한다
  return k ? (k.includes("%") ? decodeURIComponent(k) : k) : null;
}

export function loadSnapshot(): PriceSnapshot | null {
  try { return JSON.parse(fs.readFileSync(FILE, "utf8")) as PriceSnapshot; } catch { return null; }
}

type Fetcher = (rule: PriceRule) => Promise<KamisRow[]>;

/** 한국 시간 기준 YYYYMMDD */
const ymd = (daysAgo: number) => new Date(Date.now() + 9 * 3600_000 - daysAgo * 86400_000).toISOString().slice(0, 10).replace(/-/g, "");

/** 과일류 부류 코드 (KAMIS 부류: 100 식량작물, 200 채소류, 300 특용작물, 400 과일류, 500 축산물, 600 수산물) */
const FRUIT_CTGRY = "400";
/**
 * 과일류 품목 코드 (KAMIS 품목 코드표 productInfo, 2026-12-10 확인).
 * 이 API는 품목 코드 없이 부류만으로 조회하면 0건이라 품목마다 따로 부른다.
 * 복숭아·체리·만감은 12/10 기준 대전 소매 조사가 없었지만 제철에 생길 수 있어 둔다.
 * 레몬(424)·아보카도(430)는 후식으로 내는 과일이 아니어서 뺐다.
 */
export const FRUIT_ITEMS: Record<string, string> = {
  "411": "사과", "412": "배", "413": "복숭아", "414": "포도", "415": "감귤", "416": "단감", "418": "바나나", "420": "파인애플",
  "421": "오렌지", "425": "체리", "428": "망고", "429": "블루베리", "437": "키위", "439": "만감",
};

function kamisFetcher(key: string): Fetcher {
  return async (rule) => {
    const q = new URLSearchParams({
      serviceKey: key, returnType: "JSON", pageNo: "1", numOfRows: "1000",
      "cond[exmn_ymd::GTE]": ymd(DAYS_BACK), "cond[exmn_ymd::LTE]": ymd(0),
      "cond[se_cd::EQ]": SE, "cond[sgg_cd::EQ]": SGG,
      "cond[ctgry_cd::EQ]": rule.ctgry!, "cond[item_cd::EQ]": rule.item!,
    });
    const res = await fetch(`${ENDPOINT}?${q}`);
    const text = await res.text();
    if (res.status === 401 || res.status === 403 || /SERVICE_KEY|인증키|Unauthorized|Forbidden/i.test(text.slice(0, 500)))
      throw new Error("공공데이터포털 인증에 실패했습니다. .env.local 의 DATA_GO_KR_KEY 와 '일별 도,소매 가격정보 조회' 활용신청을 확인하세요.");
    if (res.status === 429) throw new Error("공공데이터포털 호출 한도를 넘었습니다. 잠시 뒤 다시 시도하세요.");
    let j: { response?: unknown };
    try { j = JSON.parse(text); } catch { throw new Error(`가격 API 응답을 읽지 못했습니다 (${res.status}): ${text.slice(0, 120)}`); }
    const body = ((j.response ?? j) as { body?: { items?: { item?: KamisRow[] | KamisRow } } }).body;
    const item = body?.items?.item;
    return Array.isArray(item) ? item : item ? [item] : [];
  };
}

/** 주재료 전체를 차례로 조회해 저장본을 만든다. 인증·한도 오류는 바로 던지고, 재료별 실패는 failed 에 남긴다 */
export async function buildSnapshot(fetcher: Fetcher, rules: PriceRule[] = priceRules, gapMs = 100): Promise<PriceSnapshot> {
  const snap: PriceSnapshot = { source: PRICE_SOURCE, fetchedAt: new Date().toISOString(), entries: {}, failed: [] };
  for (const rule of rules) {
    if (!rule.item || !rule.ctgry) { snap.failed.push({ ingredient: rule.ingredient, reason: rule.note ?? "KAMIS 조사 품목이 아님" }); continue; }
    const r = pickPrice(await fetcher(rule), rule);
    if ("failed" in r) snap.failed.push({ ingredient: rule.ingredient, reason: r.failed });
    else snap.entries[rule.ingredient] = r;
    if (gapMs) await new Promise((ok) => setTimeout(ok, gapMs));
  }
  try {
    const rows: KamisRow[] = [];
    for (const [item, name] of Object.entries(FRUIT_ITEMS)) {
      rows.push(...(await fetcher({ ingredient: name, rep: name, ctgry: FRUIT_CTGRY, item })));
      if (gapMs) await new Promise((ok) => setTimeout(ok, gapMs));
    }
    snap.fruits = pickFruits(rows);
    if (!snap.fruits.length) snap.fruitError = "최근 과일류 조사 가격이 없음";
  } catch (e) {
    snap.fruitError = e instanceof Error ? e.message : String(e);
  }
  return snap;
}

export async function refreshSnapshot(): Promise<PriceSnapshot> {
  const key = priceKey();
  if (!key) throw new Error("공공데이터포털 인증키가 없습니다. .env.local 에 DATA_GO_KR_KEY 를 넣으세요.");
  const snap = await buildSnapshot(kamisFetcher(key));
  fs.writeFileSync(FILE, JSON.stringify(snap, null, 2) + "\n");
  return snap;
}
