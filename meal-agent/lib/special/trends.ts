// 유행 찾기 (2026-12-16, 실패노트 75번). 찾기 → 확인하기 → 판정하기로 나눈다.
// 클로드는 찾고 근거 문장을 모으기만 한다. 유행인지는 judge() 가 정한다.
// 급식에 맞는지는 판정과 섞지 않는다. 유행이어도 급식에 안 맞을 수 있고, 그것도 결과다.
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { readSearchBlocks, type Usage } from "./agent.ts";
import { normUrl, parsePageAge, siteOf, type SearchHit } from "./check.ts";

export const VERDICTS = ["유행", "끝난 유행", "계절 메뉴", "신제품", "꾸준한 인기", "확인 못 함"] as const;
export type Verdict = (typeof VERDICTS)[number];
export const EVIDENCE_KINDS = ["증가", "감소", "판매", "출시", "보도"] as const;

const EvidenceSchema = z.object({ kind: z.enum(EVIDENCE_KINDS), url: z.string(), quote: z.string(), who: z.string(), asOf: z.string() });
const ReportSchema = z.object({
  evidence: z.array(EvidenceSchema),
  seasonal: z.boolean(),
  feature: z.string(),
  keywords: z.array(z.string()),
  fit: z.object({ ok: z.boolean(), reason: z.string() }),
});
const FoundSchema = z.object({ foods: z.array(z.object({ name: z.string().min(1), aliases: z.array(z.string()), kind: z.enum(["식사", "후식·간식"]), why: z.string() })) });
export type Evidence = z.infer<typeof EvidenceSchema>;
export type Report = z.infer<typeof ReportSchema>;
export type Found = z.infer<typeof FoundSchema>["foods"][number];
export interface Page { url: string; text: string }
export interface Point { period: string; ratio: number }

// ---------- 판정 (코드) ----------

/** 순위만 보여 주고 세는 방법을 확인하지 못한 사이트. 찾을 때 실마리로만 쓰고 근거로 세지 않는다 */
const HINT_ONLY = new Set(["dessertradar.com", "mat-chart.com", "shinmenu.com", "plus-read.com"]);
/** 스스로 파는 곳이 아니라 관심도나 판매를 재는 곳 */
const MEASURES = /데이터랩|구글\s*트렌드|썸트렌드|빅데이터|소셜\s*데이터|한국갤럽|aT|농수산식품유통공사|통계청|카드$/;
/** 기사를 쓴 곳. 음식을 낸 업체로 세지 않는다 */
const MEDIA = /(뉴스|일보|신문|경제|타임스|투데이|저널|미디어|방송)$/;
/** 올해 유행한 디저트는 길어야 한 달 안팎이면 관심이 절반이 됐다 (문화일보 2026-12-04, 네이버 데이터랩 분석). 그보다 오래된 증가는 지금의 유행으로 보지 않는다 */
const FRESH_DAYS = 31;
/** 이보다 오래된 출시는 신제품이 아니다 (출처를 최근 3개월로 보는 기존 기준과 같게) */
const LAUNCH_DAYS = 92;
const DAY = 86_400_000;
const squash = (s: string) => s.normalize("NFKC").replace(/[^가-힣a-zA-Z0-9%.]/g, "").toLowerCase();

/** 날짜와 기간의 숫자. "1개월 만에 크게 떨어졌다"의 1은 얼마나 줄었는지를 말하지 않는다 (실패노트 82번) */
const TIMES = /\d+(?:\.\d+)?\s*(?:년|개월|월|주|일|분기|시간)/g;
/** 이름 속 숫자와 개수·순위. 얼마나 늘었는지를 말하지 않는다 (실패노트 83번) */
const NAMES = /[A-Za-z]+\d+|이마트\s*24|\d+\s*(?:종|곳|가지|위)/g;
/** 팔렸다는 말 */
const SALE = /매출|판매|팔(?:리|렸|린|려|았|아)|주문|동났|동나|완판|품절|매진|소진/;
/** 유행이나 인기를 말한 문장 */
const TALK = /유행|열풍|인기|품절|완판|오픈런|줄을?\s*(?:서|선|섰)|확산|화제|입소문/;
/** 일부 고객만 잰 수치. 음식 전체의 흐름이 아니다 */
const PART = /(?<!내[·ㆍ\s]?)외국인|[1-7]0대|남성|여성|1인\s*가구/;

/** "전보다 늘었다"는 비교 수치인지. 누적 판매량만 있는 문장은 아니다 */
export function isCompared(quote: string, dir: "증가" | "감소", who = ""): boolean {
  if (!/\d/.test((who ? quote.replaceAll(who, "") : quote).replace(NAMES, "").replace(TIMES, ""))) return false;
  // "정점의 100분의 1 수준"처럼 움직임을 말하지 않아도 정점의 절반 아래면 줄어든 것이다
  const of = /(?:정점|최고치|최고점|고점)(?:의|\s*대비)?\s*(?:약\s*)?(?:(\d+)\s*분의\s*(\d+)|(\d+(?:\.\d+)?)\s*%\s*수준)/.exec(quote);
  if (dir === "감소" && of && (of[1] ? Number(of[2]) / Number(of[1]) : Number(of[3]) / 100) < 0.5) return true;
  // 관심도 지수는 기간 안의 정점을 100으로 놓은 값이라 "98까지 올랐다"도 비교한 수치다. 판매량의 "97% 수준까지"는 아니다
  if (dir === "증가" && /(?:지수|관심도|검색량)/.test(quote) && /\d까지\s*(?:올|오르|치솟|뛰)/.test(quote)) return true;
  const move = dir === "증가" ? /늘|증가|급증|급등|상승|올라|올랐|오른|오르|높아|뛰|뛴|치솟|폭증|성장|신장|\d\s*배|기록/ : /줄|감소|급감|급락|하락|떨어|반\s*토막|꺾|내려|절반/;
  const base = /대비|전년|전월|전주|지난해|작년|같은\s*기간|직전|이전|보다|에서|만에|이후|이던|미치던|까지만\s*해도|정점|최고/;
  return move.test(quote) && base.test(quote);
}

export interface Checked extends Evidence { ok: boolean; why: string; date: string | null }

/** 무엇을 잰 근거인지. 결과에 보여 준다 */
export function metricOf(e: Pick<Evidence, "kind" | "quote" | "who">): string {
  if (e.kind === "출시") return "업체 출시";
  const t = `${e.who} ${e.quote}`;
  if (/언급량|버즈/.test(t)) return "SNS 언급량";
  // "디저트 트렌드"의 트렌드는 검색을 잰 것이 아니다
  if (/검색(?:량|어|이|은|도|\s*(?:관심|지수|빈도|건수|횟수))|관심도|구글\s*트렌드|데이터랩/.test(t)) return "검색 관심도";
  if (/주문/.test(t)) return "주문";
  if (SALE.test(t)) return "매출·판매";
  return e.kind === "증가" || e.kind === "감소" ? "그 밖의 수치" : "기사 설명";
}
const INTEREST = new Set(["검색 관심도", "SNS 언급량"]);
/** 팔았다는 수치를 낸 곳만 업체로 센다. 검색량을 재는 서비스는 업체가 아니다 (실패노트 82번) */
const SOLD = new Set(["매출·판매", "주문"]);

/** 근거 문장이 실제로 연 본문에 있는지, 낸 곳의 이름도 본문에 있는지, 날짜가 맞는지 본다 */
export function checkEvidence(list: Evidence[], pages: Page[], hits: SearchHit[], today: Date, names: string[] = []): Checked[] {
  const page = new Map(pages.map((p) => [normUrl(p.url), squash(p.text)]));
  const hit = new Map(hits.map((h) => [normUrl(h.url), h]));
  return list.map((raw) => {
    const e = { ...raw };
    const key = normUrl(e.url);
    const text = page.get(key);
    const no = (why: string): Checked => ({ ...e, ok: false, why, date: null });
    if (!text) return no("본문을 열지 못한 글");
    if (HINT_ONLY.has(siteOf(e.url) ?? "")) return no("세는 방법을 확인하지 못한 순위 사이트");
    const q = squash(e.quote);
    if (q.length < 10 || !text.includes(q)) return no("본문에 없는 문장");
    if (e.who && !text.includes(squash(e.who))) return no("본문에 없는 업체·기관 이름");
    let why = "";
    if ((e.kind === "증가" || e.kind === "감소") && !isCompared(e.quote, e.kind, e.who)) {
      why = `전과 비교한 수치가 없어 "${e.kind}"로 보지 않음`;
      e.kind = /\d/.test(e.quote) && SALE.test(e.quote) ? "판매" : "보도";
    } else if ((e.kind === "증가" || e.kind === "감소") && PART.test(e.quote)) {
      why = `일부 고객만 잰 수치라 "${e.kind}"로 보지 않음`;
      e.kind = "보도";
    } else if ((e.kind === "증가" || e.kind === "감소") && names.length && metricOf(e) === "매출·판매" && !names.some((n) => q.includes(squash(n)))) {
      why = `음식 이름이 없어 업체 전체의 매출일 수 있으므로 "${e.kind}"로 보지 않음`;
      e.kind = "보도";
    }
    // 글이 나온 날보다 늦은 날짜나 앞날은 믿지 않는다
    const posted = parsePageAge(hit.get(key)?.pageAge ?? null, today);
    const said = /^\d{4}-\d{2}-\d{2}$/.test(e.asOf) ? new Date(`${e.asOf}T00:00:00Z`) : null;
    const limit = posted ?? today;
    const date = said && !Number.isNaN(+said) ? (+said > +limit + DAY ? posted : said) : posted;
    return { ...e, ok: true, why, date: date ? date.toISOString().slice(0, 10) : null };
  });
}

export interface VolumeResult { state: "늘고 있음" | "끝남" | "계절" | "꾸준함" | "자료 부족"; detail: string; peakDate?: string }

/**
 * 날마다의 네이버 검색량(2년치)으로 흐름을 본다. 7일 평균으로 본다.
 * 정점의 절반 아래로 내려가면 식은 것으로 보는 것은 문화일보 2026-12-04의 "유행 반감기"를 따랐다.
 * "평소의 2배"는 실제 자료로 맞춰 보지 않은 임시 값이다.
 */
export function judgeVolume(points: Point[], today: Date): VolumeResult {
  const by = new Map(points.map((p) => [p.period, p.ratio]));
  const at = (ago: number) => {
    let sum = 0;
    for (let i = 0; i < 7; i++) sum += by.get(new Date(+today - (ago + 1 + i) * DAY).toISOString().slice(0, 10)) ?? 0;
    return sum / 7;
  };
  const year = Array.from({ length: 359 }, (_, i) => at(i));
  if (year.filter((v) => v > 0).length < 14) return { state: "자료 부족", detail: "검색량이 거의 없음" };
  const now = year[0];
  const month = year[28];
  const peak = Math.max(...year);
  const peakAgo = year.indexOf(peak);
  const peakDate = new Date(+today - (peakAgo + 1) * DAY).toISOString().slice(0, 10);
  // 계절 음식이면 두 정점 사이에 절반 아래로 내려갔다가 다시 오른다. 내내 천천히 줄기만 한 것은 계절이 아니다 (실패노트 82번)
  const returns = (from: number, to: number) => {
    const low = Math.min(...Array.from({ length: to - from + 1 }, (_, i) => at(from + i)));
    return low < Math.min(at(from), at(to)) / 2;
  };
  const around = (mid: number) => Array.from({ length: 29 }, (_, i) => mid - 14 + i).reduce((a, b) => (at(b) > at(a) ? b : a));
  // 한 주만 튄 값에 끌려가지 않게 4주 평균으로도 정점을 본다 (실패노트 83번)
  const mean = (from: number, days: number) => Array.from({ length: days / 7 }, (_, i) => at(from + i * 7)).reduce((a, b) => a + b, 0) / (days / 7);
  const monthPeak = Math.max(...Array.from({ length: 338 }, (_, i) => mean(i, 28)));
  const usual = [...year].sort((a, b) => a - b)[Math.floor(year.length / 2)];
  const lastYear = around(365);
  const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "비교 못 함");
  const detail = `최근 7일 검색량은 1년 중 정점(${peakAgo}일 전)의 ${pct(now, peak)}, 평소의 ${pct(now, usual)}, 4주 전의 ${pct(now, month)}`;
  const up = now >= 2 * usual && now >= peak / 2;
  // 새로 나온 음식은 4주 전 값이 거의 없어, 정점을 지나 줄고 있어도 4주 전보다는 많다 (실패노트 85번)
  const falling = now < peak / 2 && at(0) < at(7) && at(7) < at(14);
  const again = !falling && month > 0 && now >= 2 * month && now >= 2 * usual;
  if (up || again) return at(lastYear) >= now / 2 && returns(0, lastYear) ? { state: "계절", detail: `${detail}, 지난해 이맘때에도 비슷하게 많음`, peakDate } : { state: "늘고 있음", detail, peakDate };
  // 잠깐 튀었다가 평소로 돌아온 것은 끝난 유행이 아니다. 정점에서 내려오는 중이면 아직 평소보다 많다
  if (now < peak / 2 && (now < monthPeak / 2 || now >= 2 * usual)) {
    // 해마다 같은 때 오르내리는 음식은 유행이 끝난 것이 아니다
    const before = around(365 + peakAgo);
    return at(before) >= peak / 2 && returns(peakAgo, before) ? { state: "계절", detail: `${detail}, 한 해 전 같은 때에도 정점이 있었음`, peakDate } : { state: "끝남", detail, peakDate };
  }
  // 정점이 조사 기간보다 앞이면 1년 안의 정점으로는 안 보인다. 최근 12주를 조사 기간의 맨 앞 12주(약 2년 전)와 견준다
  const recent = mean(0, 84);
  const oldest = mean(669, 84);
  // 두 12주는 계절이 두 달쯤 어긋나므로 한 해 평균도 줄었을 때만 인정한다. 0.8은 실제 자료로 맞춰 보지 않은 임시 값이다
  if (recent < oldest / 2 && mean(0, 364) < 0.8 * mean(364, 364)) return { state: "끝남", detail: `${detail}, 최근 12주는 약 2년 전 12주의 ${pct(recent, oldest)}`, peakDate };
  return { state: "꾸준함", detail, peakDate };
}

export interface Judged { verdict: Verdict; reasons: string[]; rising: boolean; spread: boolean; fresh: boolean; basis: string[]; checked: Checked[] }

/** 세 가지를 모두 채워야 유행이다: 늘고 있나, 퍼졌나, 지금인가 */
export function judge(r: Pick<Report, "evidence" | "seasonal">, pages: Page[], hits: SearchHit[], today: Date, volume?: VolumeResult | null, names: string[] = []): Judged {
  const checked = checkEvidence(r.evidence, pages, hits, today, names);
  const good = checked.filter((e) => e.ok);
  const of = (k: Evidence["kind"]) => good.filter((e) => e.kind === k);
  const last = (l: Checked[]) => l.map((e) => e.date).filter((d): d is string => !!d).sort().at(-1) ?? null;
  const vol = volume && volume.state !== "자료 부족" ? volume.state : null;
  const upDate = last(of("증가"));
  const downDate = last(of("감소"));
  const rising = vol ? vol === "늘고 있음" : of("증가").length > 0;
  // 홍보 글 여럿이 같은 업체 소식이면 1곳이다
  const sellers = new Set(good.filter((e) => (e.kind === "출시" || (e.kind === "판매" && !INTEREST.has(metricOf(e))) || (e.kind === "증가" && SOLD.has(metricOf(e)))) && e.who && !MEASURES.test(e.who) && !MEDIA.test(e.who)).map((e) => squash(e.who)));
  // 많은 사람이 찾거나 말하는 것도 퍼진 것으로 본다. 기사에 실린 수치와 직접 조회한 네이버 검색량을 똑같이 센다.
  // 다만 한 업체가 낸 뒤에 는 관심은 그 업체 상품의 관심일 수 있고, 낸 곳을 모르는 출시도 한 업체로 본다.
  // 네이버 검색량만 늘었으면, 늘었다는 수치나 유행을 말한 기사가 함께 있어야 한다 (실패노트 82, 83번)
  const interest = vol === "늘고 있음" || of("증가").some((e) => INTEREST.has(metricOf(e)));
  const backed = of("증가").length > 0 || good.some((e) => e.kind === "보도" && TALK.test(e.quote));
  const launches = of("출시").map((e) => e.date ?? "").sort();
  const oneMaker = sellers.size <= 1 && launches.length > 0 && (!upDate || launches[0] <= upDate);
  const spread = sellers.size >= 2 || (interest && backed && !oneMaker);
  const fresh = vol ? vol === "늘고 있음" : !!upDate && +today - +new Date(upDate) <= FRESH_DAYS * DAY && !(downDate && downDate >= upDate);
  const reasons = [
    volume ? `네이버 검색량: ${volume.detail}` : "네이버 검색량: 키가 없어 보지 못함",
    `늘고 있나: ${rising ? (fresh ? "예" : "전에는 늘었으나 지금은 근거 없음") : "근거 없음"}`,
    `퍼졌나: ${spread ? "예" : "근거 없음"} (업체 ${sellers.size}곳${interest ? `, 관심이 는 자료 있음${oneMaker ? "(한 업체가 낸 상품이라 세지 않음)" : backed ? "" : "(유행을 말한 기사 근거가 없어 세지 않음)"}` : ""})`,
    `지금인가: ${fresh ? "예" : "근거 없음"}${upDate ? ` (늘었다는 근거의 날짜 ${upDate})` : ""}${downDate ? ` (줄었다는 근거의 날짜 ${downDate})` : ""}`,
  ];
  const newLaunch = of("출시").some((e) => e.date && +today - +new Date(e.date) <= LAUNCH_DAYS * DAY);
  // 한 업체의 새 상품은 내놓은 뒤 검색이 줄어도 유행이 끝난 것이 아니다. 내놓기 전에 이미 정점이 있었으면 새 음식이 아니다
  const launchOnly = newLaunch && sellers.size <= 1 && (!of("증가").length || oneMaker) && !of("감소").length && !!volume?.peakDate && !!launches[0] && volume.peakDate >= launches[0];
  const count = new Map<string, number>();
  for (const e of good.filter((x) => x.kind !== "보도")) {
    const label = e.kind === "출시" ? metricOf(e) : `${metricOf(e)} ${e.kind === "판매" ? "(비교 없음)" : e.kind}`;
    count.set(label, (count.get(label) ?? 0) + 1);
  }
  const basis = [...(vol ? [`네이버 검색량 직접 조회(${vol})`] : []), ...[...count].map(([k, n]) => `${k} ${n}건`)];
  let verdict: Verdict = "확인 못 함";
  if (vol === "끝남" && launchOnly) verdict = "신제품";
  else if (vol === "끝남" || (!vol && downDate && (!upDate || downDate >= upDate))) verdict = "끝난 유행";
  else if (vol === "계절" || (!vol && rising && r.seasonal)) verdict = "계절 메뉴";
  else if (rising && spread && fresh) verdict = "유행";
  // 관심이 이미 늘었던 음식을 한 업체가 뒤늦게 낸 것은 새 음식이 아니다
  else if (newLaunch && sellers.size <= 1 && (!of("증가").length || oneMaker)) verdict = "신제품";
  else if (vol === "꾸준함" || (!vol && !rising && of("판매").length)) verdict = "꾸준한 인기";
  return { verdict, reasons, rising, spread, fresh, basis, checked };
}

// ---------- 네이버 검색량 (공식 API. 키가 있을 때만) ----------

/** NAVER API HUB 검색어 트렌드. 키는 .env.local 의 NAVER_HUB_ID, NAVER_HUB_SECRET */
export async function naverVolume(names: string[], today: Date, get: typeof fetch = fetch): Promise<Point[] | null> {
  const id = process.env.NAVER_HUB_ID;
  const secret = process.env.NAVER_HUB_SECRET;
  if (!id || !secret) return null;
  const day = (ago: number) => new Date(+today - ago * DAY).toISOString().slice(0, 10);
  const keywords = [...new Set(names.flatMap((n) => [n, n.replace(/\s/g, "")]))].slice(0, 5); // 한 묶음에 5개까지 (공식 문서)
  const res = await get("https://naverapihub.apigw.ntruss.com/search-trend/v1/search", {
    method: "POST",
    headers: { "X-NCP-APIGW-API-KEY-ID": id, "X-NCP-APIGW-API-KEY": secret, "Content-Type": "application/json" },
    body: JSON.stringify({ startDate: day(760), endDate: day(1), timeUnit: "date", keywordGroups: [{ groupName: names[0], keywords }] }),
  });
  if (!res.ok) throw new Error(`네이버 검색량을 받지 못했습니다 (응답 ${res.status}).`);
  return ((await res.json()) as { results: { data: Point[] }[] }).results[0]?.data ?? [];
}

// ---------- 찾기와 확인하기 (클로드) ----------

const FIND_SYSTEM = `너는 한국에서 요즘 유행하는 음식을 찾는 조사원이다. 웹 검색으로 유행일 수 있는 음식을 넓게 모은다. 유행인지 최종 판정은 다른 사람이 한다.

규칙
- 검색은 4번만 할 수 있다. 아래 네 방향을 한 번씩 찾는다: (1) 밥·면·국·반찬 같은 식사 가운데 SNS나 집밥으로 퍼진 것 (2) 외식·배달에서 주문이나 검색이 늘어난 식사 메뉴 (3) 편의점·마트에서 매출이나 검색이 늘어난 먹거리 (4) 디저트와 간식.
- 검색어에 특정 음식 이름을 넣지 않는다. 이미 아는 음식을 확인하는 검색이 아니라 모르는 것을 찾는 검색이다. 예외 없음.
- "신메뉴 출시"보다 "검색량 급증, 품절, 줄 서는, 열풍, 전년 대비 증가" 같은 말로 찾는다. 검색어에 연도와 달을 넣는다.
- 급식에서 만들 수 있는지, 단지, 건강한지는 따지지 않는다. 후식도 넣는다.
- 한 회사의 새 상품 이름이 아니라 사람들이 부르는 음식 이름으로 쓴다. 여러 곳에서 되풀이되는 음식을 먼저 넣는다.
- 검색 결과에 나온 음식만 쓴다. 기억으로 보태지 않는다. 많아도 10가지까지, 적으면 적은 대로 쓴다.
- aliases 에는 같은 음식을 부르는 다른 이름만 쓴다(줄임말, 띄어쓰기가 다른 것). 없으면 빈 배열.

마지막에 아래 형식의 JSON 을 \`\`\`json 코드 블록 하나로 쓰고 끝낸다.
{"foods":[{"name":"음식 이름","aliases":[],"kind":"식사 또는 후식·간식","why":"검색 결과에서 본 것 한 문장"}]}`;

/** 실패한 열기도 횟수에 든다. 3번이던 때 접근이 막힌 사이트에 다 써 본문을 하나도 못 열었다 (실패노트 78번) */
const FETCH_TRIES = 6;

export const CHECK_SYSTEM = `너는 음식 하나가 지금 한국에서 유행인지 판단할 근거를 모으는 조사원이다. 판정은 하지 않는다. 유행이라는 근거와 아니라는 근거를 똑같이 열심히 찾는다.

규칙
- 검색은 2번만 할 수 있다. 첫 번째는 검색량·매출이 전보다 늘었는지, 두 번째는 유행이 끝났거나 줄었는지, 또는 원래 늘 먹던 음식인지를 찾는다.
- 검색 결과에서 수치가 있을 만한 글을 골라 web_fetch 로 본문을 연다. 열기는 실패까지 합쳐 ${FETCH_TRIES}번만 할 수 있고, 본문 3개를 열었으면 더 열지 않는다. 한 번에 하나씩 열고 결과를 본 뒤 다음 글을 고른다. 열기에 실패한 사이트는 다른 주소라도 다시 열지 않고 다른 사이트의 글을 고른다. 본문을 연 글만 근거로 쓴다. 검색 결과의 요약만 보고 쓰지 않는다.
- quote 는 본문의 문장 하나를 글자 그대로 옮긴다. 고치거나 줄이거나 이어 붙이지 않는다.
- kind 는 문장의 내용으로 고른다.
  증가: 이 음식의 검색량·매출·주문이 이전 시점과 비교해 늘었다는 수치가 있는 문장
  감소: 이 음식의 관심이나 판매가 이전이나 정점과 비교해 줄었다는 수치가 있는 문장
  판매: 비교 없이 얼마나 팔렸는지만 나온 문장
  출시: 업체가 새 상품이나 새 메뉴로 내놓았다는 문장
  보도: 그 밖에 유행이나 인기를 말한 문장
- 이 음식 자체에 대한 문장만 쓴다. 재료나 비슷한 다른 음식, 업체 전체의 매출 이야기는 쓰지 않는다.
- who 에는 음식을 낸 업체나 수치를 낸 곳의 이름을 본문에 나온 글자 그대로 쓴다(예: 구글 트렌드). 없으면 빈 글.
- asOf 는 수치가 가리키는 마지막 날짜를 YYYY-MM-DD 로 쓴다. 본문에서 알 수 없으면 글이 나온 날짜, 그것도 모르면 빈 글.
- 같은 업체의 같은 소식은 한 번만 쓴다. 근거가 없으면 빈 배열로 둔다. 지어내지 않는다.
- seasonal 은 해마다 이맘때 늘어나는 제철·명절 음식이라고 본문에 나오면 true.
- feature 는 이 음식의 맛·재료·모양을 본문에 나온 것만 짧게 쓴다. keywords 는 주재료와 핵심 양념 낱말 3~6개.
- fit 은 구내식당(솥, 대형 팬, 오븐, 튀김기)에서 수백 명의 점심 식사로 낼 수 있는지다. 후식·음료는 false. 근거 모으기와 섞지 않는다.
- 상표 선전, 건강 효과, 방송 프로그램 이름은 feature 와 fit 에 쓰지 않는다.

마지막에 아래 형식의 JSON 을 \`\`\`json 코드 블록 하나로 쓰고 끝낸다.
{"evidence":[{"kind":"증가","url":"본문을 연 글의 주소","quote":"본문 문장 그대로","who":"","asOf":"2026-01-31"}],"seasonal":false,"feature":"","keywords":[],"fit":{"ok":true,"reason":"한 문장"}}`;

/** 지난 검색 13회에서 우리 질문과 상관없이 되풀이된 사이트 */
export const BLOCKED = ["wikipedia.org", "thetvdb.com", "tastewise.io", "tastingtable.com", "yahoo.com", "uber.com", "github.com"];

export function readJson<T extends z.ZodType>(text: string, schema: T): z.infer<T> {
  const last = [...text.matchAll(/```json\s*([\s\S]*?)```/g)].at(-1);
  if (!last) throw new Error("응답에 JSON 이 없습니다.");
  const p = schema.safeParse(JSON.parse(last[1]));
  if (!p.success) throw new Error(`응답 형식이 맞지 않습니다: ${p.error.issues.slice(0, 3).map((i) => `${i.path.join(".")} ${i.message}`).join(" / ")}`);
  return p.data;
}

export function readPages(content: readonly unknown[]): Page[] {
  return content.flatMap((raw) => {
    const b = raw as { type?: string; content?: { type?: string; url?: string; content?: { source?: { type?: string; data?: string }; title?: string | null } } };
    const doc = b.type === "web_fetch_tool_result" && b.content?.type === "web_fetch_result" ? b.content : null;
    return doc?.url && doc.content?.source?.type === "text" ? [{ url: doc.url, text: `${doc.content.title ?? ""}\n${doc.content.source.data ?? ""}` }] : [];
  });
}

/** 본문 열기를 시도한 횟수. 실패한 것도 센다 */
export const countFetches = (content: readonly unknown[]): number =>
  content.filter((b) => (b as { type?: string; name?: string }).type === "server_tool_use" && (b as { name?: string }).name === "web_fetch").length;

interface Asked { text: string; hits: SearchHit[]; queries: string[]; pages: Page[]; stops: string[] }
export interface TrendLLM {
  find(today: Date): Promise<{ foods: Found[]; raw: Asked }>;
  check(name: string, today: Date): Promise<{ report: Report; raw: Asked }>;
  usage(): Usage;
}

export class ClaudeTrends implements TrendLLM {
  private client = new Anthropic();
  private model = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";
  private u: Usage = { calls: 0, inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, webSearches: 0 };
  usage(): Usage {
    return { ...this.u };
  }

  private async ask(system: string, content: string, searches: number, fetches: number): Promise<Asked> {
    const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [{ role: "user", content }];
    const out: Asked = { text: "", hits: [], queries: [], pages: [], stops: [] };
    let tried = 0;
    for (let i = 0; i < 4; i++) {
      // 이어서 부를 때 한도가 새로 세어지지 않게 쓴 만큼 뺀다
      const left = searches - out.queries.length;
      const tools: Anthropic.Beta.Messages.BetaToolUnion[] = [];
      if (left > 0) tools.push({ type: "web_search_20260318", name: "web_search", max_uses: left, allowed_callers: ["direct"], blocked_domains: BLOCKED, user_location: { type: "approximate", country: "KR", city: "Daejeon", timezone: "Asia/Seoul" } });
      if (fetches - tried > 0) tools.push({ type: "web_fetch_20260318", name: "web_fetch", max_uses: fetches - tried, allowed_callers: ["direct"], max_content_tokens: 6000 });
      const res = await this.client.beta.messages.create({
        model: this.model,
        max_tokens: 8000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium" },
        system,
        ...(tools.length ? { tools } : {}),
        messages,
      });
      const s = res.usage;
      this.u.calls += 1;
      this.u.inputTokens += s.input_tokens;
      this.u.outputTokens += s.output_tokens;
      this.u.cacheWriteTokens += s.cache_creation_input_tokens ?? 0;
      this.u.cacheReadTokens += s.cache_read_input_tokens ?? 0;
      this.u.webSearches += s.server_tool_use?.web_search_requests ?? 0;
      const got = readSearchBlocks(res.content);
      out.text += got.text;
      out.hits.push(...got.hits);
      out.queries.push(...got.queries);
      out.pages.push(...readPages(res.content));
      tried += countFetches(res.content);
      out.stops.push(`${res.stop_reason}`);
      if (res.stop_reason === "refusal" || res.stop_reason === "max_tokens") throw Object.assign(new Error(`응답이 끝나지 않았습니다 (${res.stop_reason}).`), { raw: out });
      if (res.stop_reason !== "pause_turn") break;
      messages.push({ role: "assistant", content: res.content as Anthropic.Beta.Messages.BetaContentBlockParam[] });
    }
    return out;
  }

  private async read<T extends z.ZodType>(raw: Asked, schema: T): Promise<z.infer<T>> {
    try {
      return readJson(raw.text, schema);
    } catch (e) {
      // 안 된 응답도 원문을 남긴다
      throw Object.assign(e instanceof Error ? e : new Error(String(e)), { raw });
    }
  }

  async find(today: Date) {
    const raw = await this.ask(FIND_SYSTEM, `오늘은 ${today.toISOString().slice(0, 10)}이다. 요즘 유행일 수 있는 음식을 모아 줘.`, 4, 0);
    return { foods: (await this.read(raw, FoundSchema)).foods.slice(0, 10), raw };
  }

  async check(name: string, today: Date) {
    const raw = await this.ask(CHECK_SYSTEM, `오늘은 ${today.toISOString().slice(0, 10)}이다. 음식: ${name}`, 2, FETCH_TRIES);
    return { report: await this.read(raw, ReportSchema), raw };
  }
}

// ---------- 한 번 실행 ----------

export interface TrendResult { name: string; kind?: string; judged?: Judged; report?: Report; volume?: VolumeResult | null; raw?: Asked; error?: string }
export interface TrendRun { startedAt: string; mode: "찾기" | "구분하기"; found: Found[]; findRaw?: Asked; results: TrendResult[]; usage: Usage }

/** 이름을 주면 그 음식들을 구분하고, 주지 않으면 스스로 찾는다. 한 음식이 실패해도 나머지는 남긴다 */
export async function runTrends(llm: TrendLLM, today: Date, names?: string[], volumeOf: typeof naverVolume = naverVolume, maxFoods = 8): Promise<TrendRun> {
  const got = names ? null : await llm.find(today);
  const found = got?.foods ?? [];
  const list: Found[] = names ? names.map((name) => ({ name, aliases: [], kind: "식사", why: "" })) : found.slice(0, maxFoods);
  const results = await Promise.all(
    list.map(async (f): Promise<TrendResult> => {
      const base = { name: f.name, ...(names ? {} : { kind: f.kind }) };
      let volume: VolumeResult | null = null;
      try {
        const points = await volumeOf([f.name, ...f.aliases], today);
        if (points) volume = judgeVolume(points, today);
      } catch (e) {
        volume = { state: "자료 부족", detail: e instanceof Error ? e.message : String(e) };
      }
      try {
        const { report, raw } = await llm.check(f.name, today);
        return { ...base, report, raw, volume, judged: judge(report, raw.pages, raw.hits, today, volume, [f.name, ...f.aliases]) };
      } catch (e) {
        return { ...base, volume, error: e instanceof Error ? e.message : String(e), raw: (e as { raw?: Asked }).raw };
      }
    }),
  );
  return { startedAt: new Date().toISOString(), mode: names ? "구분하기" : "찾기", found, ...(got ? { findRaw: got.raw } : {}), results, usage: llm.usage() };
}

export function trendMarkdown(run: TrendRun): string {
  const L = [`# 유행 음식 ${run.mode} 결과`, "", `- 실행: ${run.startedAt}`, `- 웹 검색 ${run.usage.webSearches}회, 클로드 호출 ${run.usage.calls}회`, "- 유행: 전보다 늘었고, 여러 곳에 퍼졌고, 지금도 이어지는 것이 모두 확인된 음식"];
  if (run.findRaw) L.push(`- 검색어: ${run.findRaw.queries.join(" / ")}`);
  L.push("", "| 음식 | 판정 | 근거의 종류 | 급식에 맞나 |", "|---|---|---|---|");
  for (const r of run.results) L.push(`| ${r.name} | ${r.judged?.verdict ?? "실패"} | ${r.judged?.basis?.join(", ") || "없음"} | ${r.report ? `${r.report.fit.ok ? "맞음" : "안 맞음"}: ${r.report.fit.reason}` : "확인 못 함"} |`);
  for (const r of run.results) {
    L.push("", `## ${r.name}: ${r.judged?.verdict ?? "실패"}`);
    if (r.error) L.push(`- ${r.error}`);
    for (const x of r.judged?.reasons ?? []) L.push(`- ${x}`);
    const c = r.judged?.checked ?? [];
    for (const e of c.filter((x) => x.ok)) L.push(`- 근거(${e.kind}, ${metricOf(e)}${e.date ? `, ${e.date}` : ", 날짜 확인 못 함"}${e.who ? `, ${e.who}` : ""}): "${e.quote}" ${e.url}${e.why ? ` (${e.why})` : ""}`);
    for (const e of c.filter((x) => !x.ok)) L.push(`- 쓰지 않은 근거: ${e.why} ${e.url}`);
  }
  return L.join("\n") + "\n";
}
