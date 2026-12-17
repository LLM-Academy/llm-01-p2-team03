import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { BLOCKED, CHECK_SYSTEM, ClaudeTrends, checkEvidence, isCompared, judge, judgeVolume, naverVolume, readJson, readPages, runTrends, trendMarkdown, type Evidence, type Point, type Report, type TrendLLM } from "../lib/special/trends";

const today = new Date("2026-12-16T00:00:00Z");
const DAY = 86_400_000;
const hit = (url: string, pageAge: string | null = "3 days ago") => ({ url, title: "", pageAge });
const ev = (kind: Evidence["kind"], url: string, quote: string, who = "", asOf = ""): Evidence => ({ kind, url, quote, who, asOf });
const GROW = "구글 트렌드에 따르면 이 음식의 검색 관심도는 11월 21일 11에서 12월 4일 100으로 높아졌다.";
const run = (evidence: Evidence[], o: { seasonal?: boolean; pageAge?: string | null; volume?: Parameters<typeof judge>[4] } = {}) =>
  judge({ evidence, seasonal: o.seasonal ?? false }, evidence.map((e) => ({ url: e.url, text: `머리말 ${e.quote} ${e.who} 꼬리말` })), evidence.map((e) => hit(e.url, o.pageAge === undefined ? "3 days ago" : o.pageAge)), today, o.volume);

describe("유행 판정", () => {
  it("많이 팔린 것은 늘어난 것이 아니다", () => {
    expect(isCompared("출시 일주일 만에 누적 15만 마리 판매를 넘겼다.", "증가")).toBe(false);
    expect(isCompared("누적 100만 개가 팔렸다.", "증가")).toBe(false);
    expect(isCompared("전체 판매량이 치킨의 97% 수준까지 올랐다.", "증가")).toBe(false);
    expect(isCompared(GROW, "증가")).toBe(true);
    expect(isCompared("매출이 전년 동기 대비 31% 늘었다.", "증가")).toBe(true);
    expect(isCompared("정점을 찍은 뒤 열흘 만에 검색량이 반 토막 났다.", "감소")).toBe(false); // 숫자가 없으면 수치가 아니다
    expect(isCompared("10월 언급량은 최고치의 5% 수준까지 감소했다.", "감소")).toBe(true);
  });
  it("늘고, 퍼지고, 지금인 것만 유행이다", () => {
    expect(run([ev("증가", "https://a.com/1", GROW, "구글 트렌드", "2026-12-04")]).verdict).toBe("유행");
    // 업체 2곳이 많이 팔았다는 것만으로는 유행이 아니다 (제육덮밥 사례)
    const sold = run([ev("증가", "https://a.com/1", "출시 한 달 만에 도시락이 100만 개 팔렸다.", "가편의점"), ev("출시", "https://b.com/2", "대용량 덮밥을 새로 내놓았다고 밝혔다.", "나편의점")]);
    expect(sold.rising).toBe(false);
    expect(sold.verdict).toBe("꾸준한 인기");
    // 같은 업체 소식이 매체 세 곳에 실려도 1곳이다 (간장치킨 사례)
    const pr = run([1, 2, 3].map((i) => ev("출시", `https://m${i}.com/1`, "새로운 소스를 바른 신메뉴를 출시했다고 밝혔다.", "가치킨")));
    expect(pr.spread).toBe(false);
    expect(pr.verdict).toBe("신제품");
    // 한 달보다 오래된 증가는 지금의 유행이 아니다
    expect(run([ev("증가", "https://a.com/1", GROW, "구글 트렌드", "2026-10-01")]).verdict).not.toBe("유행");
    // 날짜를 모르면 지금이라고 하지 않는다
    expect(run([ev("증가", "https://a.com/1", GROW, "구글 트렌드")], { pageAge: null }).verdict).not.toBe("유행");
    // 뒤에 줄었다는 자료가 있으면 끝난 유행이다
    expect(run([ev("증가", "https://a.com/1", GROW, "구글 트렌드", "2026-12-01"), ev("감소", "https://b.com/1", "검색량은 최고치의 5% 수준까지 감소했다.", "", "2026-12-10")]).verdict).toBe("끝난 유행");
    expect(run([ev("증가", "https://a.com/1", GROW, "구글 트렌드", "2026-12-04")], { seasonal: true }).verdict).toBe("계절 메뉴");
    expect(run([]).verdict).toBe("확인 못 함");
  });
  it("언론사는 업체로 세지 않고, 오래된 출시는 신제품이 아니다 (76번 실패)", () => {
    const launch = ev("출시", "https://a.com/1", "가업체가 새로운 볶음면을 출시한다고 밝혔다.", "가업체", "2026-12-11");
    const j = run([launch, ev("보도", "https://b.com/1", "지속적인 매출 증가로 이어질지는 불확실하다.", "나이코노뉴스"), ev("판매", "https://c.com/1", "하루에 300개가 팔렸다고 전했다.", "다일보")]);
    expect(j.spread).toBe(false);
    expect(j.verdict).toBe("신제품");
    expect(run([launch, ev("증가", "https://d.com/1", GROW, "구글 트렌드", "2026-09-30")]).verdict).toBe("확인 못 함");
    expect(run([{ ...launch, asOf: "2025-06-27" }]).verdict).toBe("확인 못 함");
    expect(run([launch], { pageAge: null }).verdict).toBe("신제품");
    expect(run([{ ...launch, asOf: "" }], { pageAge: null }).verdict).toBe("확인 못 함");
  });
  it("정점에 견준 수준과 관심도 지수를 읽는다", () => {
    expect(isCompared("현재는 정점의 100분의 1 수준이다.", "감소")).toBe(true);
    expect(isCompared("현재는 정점의 90% 수준이다.", "감소")).toBe(false);
    expect(isCompared("검색 지수가 수직 상승하며 지난 12일 98까지 올랐다.", "증가")).toBe(true);
    expect(isCompared("전체 판매량이 97까지 올랐다.", "증가")).toBe(false);
  });
  it("지어낸 문장, 열지 않은 글, 순위 사이트는 근거로 세지 않는다", () => {
    const pages = [{ url: "https://a.com/1", text: GROW }, { url: "https://dessertradar.com/x", text: GROW }];
    const c = checkEvidence([ev("증가", "https://a.com/1", "검색량이 전월 대비 300% 늘어났다고 한다."), ev("증가", "https://z.com/1", GROW), ev("증가", "https://dessertradar.com/x", GROW), ev("증가", "https://a.com/1", GROW, "없는 업체"), ev("증가", "https://a.com/1", GROW, "구글 트렌드", "2027-01-01")], pages, [hit("https://a.com/1")], today);
    expect(c.map((e) => e.ok)).toEqual([false, false, false, false, true]);
    expect(c[4].date).toBe("2026-12-13"); // 글보다 늦은 날짜는 글 날짜로
  });

  const series = (f: (ago: number) => number): Point[] => Array.from({ length: 760 }, (_, i) => ({ period: new Date(+today - (i + 1) * DAY).toISOString().slice(0, 10), ratio: f(i + 1) }));
  it("네이버 검색량의 모양으로 흐름을 나눈다", () => {
    const s = (f: (ago: number) => number) => judgeVolume(series(f), today).state;
    expect(s((a) => (a < 14 ? 100 : 5))).toBe("늘고 있음");
    expect(s((a) => (a > 60 && a < 90 ? 100 : 5))).toBe("끝남");
    expect(s((a) => 60 + (a % 7))).toBe("꾸준함");
    expect(s((a) => (a % 365 < 25 ? 100 : 10))).toBe("계절");
    expect(s((a) => (a % 365 > 120 && a % 365 < 200 ? 100 : 10))).toBe("계절"); // 여름 음식을 겨울에 봄
    expect(s(() => 0)).toBe("자료 부족");
    // 검색량이 있으면 기사보다 먼저 본다
    const e = [ev("증가", "https://a.com/1", GROW, "구글 트렌드", "2026-12-04")];
    expect(run(e, { volume: { state: "끝남", detail: "" } }).verdict).toBe("끝난 유행");
    expect(run(e, { volume: { state: "꾸준함", detail: "" } }).verdict).toBe("꾸준한 인기");
  });
  it("내내 천천히 줄어든 음식은 계절이 아니라 끝난 유행이다 (82번)", () => {
    const s = (f: (ago: number) => number) => judgeVolume(series(f), today).state;
    expect(s((a) => 20 + a / 10)).toBe("끝남");
    expect(s((a) => 90 + a / 10)).toBe("꾸준함"); // 절반까지 줄지 않은 것
  });
  it("한 업체의 새 상품은 검색이 줄어도 끝난 유행이 아니다 (82번)", () => {
    const launch = ev("출시", "https://a.com/1", "가업체가 새로운 볶음면을 출시한다고 밝혔다.", "가업체", "2026-11-02");
    const gone = (peakDate: string) => ({ volume: { state: "끝남" as const, detail: "", peakDate } });
    expect(run([launch], gone("2026-11-08")).verdict).toBe("신제품");
    expect(run([launch], gone("2026-09-14")).verdict).toBe("끝난 유행"); // 내놓기 전에 이미 정점이 있었음
  });
  it("는 관심은 기사든 직접 조회든 똑같이 세고, 한 업체 상품이면 세지 않는다 (82번)", () => {
    const up = { volume: { state: "늘고 있음" as const, detail: "" } };
    const talk = ev("보도", "https://b.com/1", "이 음식은 사회관계망에서 열풍을 일으켰다고 한다.");
    const launch = ev("출시", "https://a.com/1", "가업체가 새로운 볶음면을 출시한다고 밝혔다.", "가업체", "2026-12-01");
    expect(run([talk], up).verdict).toBe("유행");
    expect(run([talk, launch], up).verdict).toBe("신제품");
    expect(run([], up).verdict).toBe("확인 못 함");
    const grow = ev("증가", "https://c.com/1", GROW, "구글 트렌드", "2026-12-04");
    expect(run([grow, launch]).verdict).toBe("신제품");
    expect(run([grow, { ...launch, asOf: "2026-12-11" }]).verdict).toBe("유행"); // 관심이 는 뒤에 따라 낸 업체
  });
  it("기간의 숫자, 일부 고객, 업체 전체 매출은 음식이 늘거나 준 수치가 아니다 (82번)", () => {
    expect(isCompared("약 1개월 만에 검색량이 큰 폭으로 떨어졌다.", "감소")).toBe(false);
    expect(isCompared("6개월 만인 지난해 9월 고점을 찍고 이후 빠르게 줄어들었다.", "감소")).toBe(false);
    expect(isCompared("전월 대비 1800% 이상 관심도가 급등했다.", "증가")).toBe(true);
    const q = ["볶음면 외국인 매출은 1분기 대비 328.7% 급증했다.", "가맹점 합산 매출은 전년 같은 기간보다 2억원 이상 늘었다.", "볶음면 매출은 전년 대비 31% 늘었다."];
    const c = checkEvidence(q.map((x, i) => ev("증가", `https://a.com/${i}`, x)), q.map((text, i) => ({ url: `https://a.com/${i}`, text })), [], today, ["볶음면"]);
    expect(c.map((e) => e.kind)).toEqual(["보도", "보도", "증가"]);
    // 검색량을 재는 서비스는 업체로 세지 않는다
    expect(run([ev("증가", "https://a.com/1", "전월 대비 3488% 증가한 수준이다.", "가키워드분석"), ev("출시", "https://b.com/1", "가업체가 새로운 볶음면을 출시한다고 밝혔다.", "가업체")]).spread).toBe(false);
  });
  it("정점을 지나 줄고 있는 새 음식은 늘고 있는 것이 아니다 (85번)", () => {
    const week = (w: number[]) => judgeVolume(series((a) => w[Math.floor((a - 1) / 7)] ?? 0), today);
    expect(week([23, 35, 62, 4, 1]).state).toBe("끝남");
    expect(week([80, 40, 20, 4, 1]).state).toBe("늘고 있음");
    expect(week([40, 30, 100, 4, 1]).state).toBe("늘고 있음"); // 한 주 줄었다가 다시 오름
    // 한 업체가 낸 뒤에 늘었다가 준 것은 끝난 유행이 아니라 신제품이다
    const launch = ev("출시", "https://a.com/1", "가업체가 새로운 볶음면을 출시한다고 밝혔다.", "가업체", "2026-11-24");
    const grow = ev("증가", "https://b.com/1", "볶음면 판매량은 전년 동기 대비 77% 늘었다.", "가업체", "2026-12-10");
    expect(run([launch, grow], { volume: week([23, 35, 62, 4, 1]) }).verdict).toBe("신제품");
    expect(run([launch, { ...grow, who: "나마트" }], { volume: week([23, 35, 62, 4, 1]) }).verdict).toBe("끝난 유행");
  });
  describe("저장된 결과에 없던 어려운 입력 12가지 (83번)", () => {
    const up = { volume: { state: "늘고 있음" as const, detail: "" } };
    const s = (f: (ago: number) => number) => judgeVolume(series(f), today).state;
    it("1. 낸 곳을 모르는 출시도 한 업체 상품으로 본다", () => {
      expect(run([ev("출시", "https://a.com/1", "한 식품회사가 새로운 볶음면을 출시한다고 밝혔다.", "", "2026-12-01")], up).verdict).toBe("신제품");
    });
    // 아직 못 고친 잘못. 고쳐지면 이 시험이 실패로 바뀌어 알려 준다
    it.fails("2. 같은 회사의 두 이름은 1곳이다", () => {
      expect(run([ev("출시", "https://a.com/1", "가회사는 볶음면을 새로 출시했다고 밝혔다.", "가회사", "2026-12-01"), ev("출시", "https://b.com/1", "나식당은 신메뉴 볶음면을 출시했다고 전했다.", "나식당", "2026-12-01"), ev("증가", "https://c.com/1", GROW, "구글 트렌드", "2026-12-04")]).verdict).toBe("신제품");
    });
    it("3. 동났다고 쓴 곳도 판 업체로 센다", () => {
      expect(run([ev("판매", "https://a.com/1", "볶음면 300개가 2시간 만에 동났다고 전했다.", "가식당"), ev("증가", "https://b.com/1", "볶음면 매출은 전월 대비 80% 늘었다고 밝혔다.", "나마트", "2026-12-04")]).verdict).toBe("유행");
    });
    it("4. 트렌드라는 낱말만으로 검색 관심도로 세지 않는다", () => {
      expect(run([ev("증가", "https://a.com/1", "외식 트렌드에 맞춰 가맹점 합산 매출은 전년 대비 30% 늘었다.", "다본부", "2026-12-04")]).verdict).toBe("확인 못 함");
    });
    it("5. 이름 속 숫자는 늘어난 수치가 아니다", () => {
      expect(run([ev("증가", "https://a.com/1", "GS25의 볶음면 검색량이 지난해보다 크게 늘었다고 한다.", "GS25", "2026-12-04")]).verdict).toBe("확인 못 함");
      expect(isCompared("GS25의 볶음면 검색량이 지난해보다 40% 늘었다.", "증가", "GS25")).toBe(true);
    });
    it("6. 상관없는 문장 하나로는 네이버 검색량만 는 것을 유행이라 하지 않는다", () => {
      expect(run([ev("보도", "https://a.com/1", "볶음면은 면 위에 채소를 올려 먹는 음식이라고 한다.")], up).verdict).toBe("확인 못 함");
    });
    it("7~8. 늘 비슷한 음식은 잠깐 튀어도 꾸준함이다", () => {
      expect(s((a) => (a > 200 && a <= 207 ? 150 : 50))).toBe("꾸준함");
      expect(s((a) => (a > 728 && a < 757 ? 150 : 50))).toBe("꾸준함");
    });
    it("9. 천천히 줄다가 한 주만 뚝 떨어져도 끝남이다", () => {
      expect(s((a) => (a > 300 && a <= 307 ? 5 : 20 + a / 10))).toBe("끝남");
    });
    it("10~12. 해마다 오르내리는 음식은 유행도 끝난 유행도 아니다", () => {
      expect(["계절", "꾸준함"]).toContain(s((a) => 30 + 25 * Math.cos((2 * Math.PI * (a + 20)) / 365)));
      expect(s((a) => 100 + 50 * Math.cos((2 * Math.PI * (a - 182)) / 365))).toBe("계절");
      expect(s((a) => (a % 365 > 120 && a % 365 < 200 ? 100 : 10))).toBe("계절");
    });
    it("계절 음식은 어느 시기에 보아도 끝남이나 유행이 아니다", () => {
      for (const amp of [0.2, 0.5, 0.7, 0.9]) for (let p = 0; p < 365; p += 7) expect(["계절", "꾸준함"]).toContain(s((a) => 100 * (1 + amp * Math.cos((2 * Math.PI * (a - p)) / 365))));
    });
  });
  it("네이버 키가 없으면 부르지 않고, 있으면 공식 형식으로 부른다", async () => {
    const get = vi.fn(async () => ({ ok: true, json: async () => ({ results: [{ data: [{ period: "2026-12-15", ratio: 100 }] }] }) }));
    vi.stubEnv("NAVER_HUB_ID", "");
    expect(await naverVolume(["가 나"], today, get as never)).toBeNull();
    expect(get).not.toHaveBeenCalled();
    vi.stubEnv("NAVER_HUB_ID", "a");
    vi.stubEnv("NAVER_HUB_SECRET", "b");
    expect(await naverVolume(["가 나"], today, get as never)).toHaveLength(1);
    const body = JSON.parse((get.mock.calls as unknown as [string, { body: string }][])[0][1].body);
    expect(body).toMatchObject({ endDate: "2026-12-15", timeUnit: "date", keywordGroups: [{ keywords: ["가 나", "가나"] }] });
    vi.unstubAllEnvs();
  });
});

describe("유행 찾기 흐름", () => {
  const report: Report = { evidence: [ev("증가", "https://a.com/1", GROW, "구글 트렌드", "2026-12-04")], seasonal: false, feature: "", keywords: [], fit: { ok: false, reason: "후식이라 점심 식사가 아님" } };
  const raw = { text: "", hits: [hit("https://a.com/1")], queries: ["q"], pages: [{ url: "https://a.com/1", text: GROW }], stops: [] };
  const usage = { calls: 0, inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, webSearches: 0 };
  const llm: TrendLLM = {
    find: async () => ({ foods: [{ name: "가", aliases: [], kind: "후식·간식", why: "" }, { name: "나", aliases: [], kind: "식사", why: "" }], raw }),
    check: async (n) => { if (n === "나") throw new Error("안 됨"); return { report, raw }; },
    usage: () => usage,
  };
  it("급식에 안 맞아도 유행은 유행으로 남기고, 하나가 실패해도 나머지는 남는다", async () => {
    const r = await runTrends(llm, today, undefined, async () => null);
    expect(r.results.map((x) => x.judged?.verdict ?? "실패")).toEqual(["유행", "실패"]);
    expect(trendMarkdown(r)).toContain("| 가 | 유행 | 검색 관심도 증가 1건 | 안 맞음: 후식이라 점심 식사가 아님 |");
    expect((await runTrends(llm, today, ["가"], async () => null)).mode).toBe("구분하기");
  });
  it("본문 읽기와 JSON 읽기", () => {
    expect(readPages([{ type: "web_fetch_tool_result", content: { type: "web_fetch_result", url: "u", content: { title: "t", source: { type: "text", data: "d" } } } }, { type: "web_fetch_tool_result", content: { type: "web_fetch_tool_result_error" } }])).toEqual([{ url: "u", text: "t\nd" }]);
    expect(() => readJson("없음", {} as never)).toThrow("JSON 이 없습니다");
  });
  it("정답표의 음식 이름이 지시문과 코드에 새지 않는다", () => {
    const src = readFileSync("lib/special/trends.ts", "utf-8");
    const key = JSON.parse(readFileSync("data/trend_answer_key.json", "utf-8")) as { 정답: { 음식: string }[] };
    expect(key.정답.filter((x) => src.includes(x.음식))).toEqual([]);
    expect(BLOCKED).toContain("wikipedia.org");
  });
  it("실패한 열기도 횟수에 세고, 이어서 부를 때 그만큼 뺀다", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test");
    const llm = new ClaudeTrends();
    const tries = { type: "server_tool_use", name: "web_fetch", id: "a", input: {} };
    const failed = { type: "web_fetch_tool_result", tool_use_id: "a", content: { type: "web_fetch_tool_result_error", error_code: "url_not_accessible" } };
    const done = { type: "text", text: '```json\n{"evidence":[],"seasonal":false,"feature":"","keywords":[],"fit":{"ok":false,"reason":""}}\n```' };
    const usage = { input_tokens: 0, output_tokens: 0 };
    const create = vi
      .fn()
      .mockResolvedValueOnce({ stop_reason: "pause_turn", content: [tries, failed, tries, failed], usage })
      .mockResolvedValueOnce({ stop_reason: "end_turn", content: [done], usage });
    (llm as unknown as { client: unknown }).client = { beta: { messages: { create } } };
    await llm.check("아무 음식", today);
    const left = create.mock.calls.map(([a]) => (a as { tools: { name: string; max_uses: number }[] }).tools.find((x) => x.name === "web_fetch")?.max_uses);
    expect(left).toEqual([6, 4]);
    expect(CHECK_SYSTEM).toContain("실패까지 합쳐 6번");
    vi.unstubAllEnvs();
  });
});
