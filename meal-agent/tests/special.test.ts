import { describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ClaudeSpecial, limitsText, oilText, parseFoods, readSearchBlocks, recipeSchema, runSpecial, toMarkdown, verdict, type RunResult } from "../lib/special/agent";
import { catalogText, cjFor, findSimilar, loadCatalog, lowAmount, needsWash, seasoningLimit, type RefRecipe } from "../lib/special/catalog";
import { checkCandidate, foodWords, redoChanges, parsePageAge, siteOf, totals, type Candidate } from "../lib/special/check";
import { findSkeletons, loadFrames } from "../lib/special/frames";
import { BAD_DRAFT, GOOD_DRAFT, MOCK_FOODS, MOCK_HITS, mockSpecial } from "../lib/special/mock";
import { celsiusIn, cite, findMethods, loadMethods, minutesIn } from "../lib/special/methods";
import { CONFIRM_75, CONFIRM_85, batchPlan, COOKING_ACTIONS, coreTemp, missingOil, repeatsName, serveIssues, settleValues, stepText, tempIssues, unwashed, valueIssues, type Step } from "../lib/special/steps";

const cat = loadCatalog();
const today = new Date("2026-12-15T00:00:00Z");
// 시험용 바탕 레시피 (지어낸 것). 고추장 20 g, 설탕 6 g 까지가 상한이 된다
const REFS: RefRecipe[] = [{ name: "시험닭볶음", typ: "볶음", grams: { 닭가슴살: 80, "실속고추장,삼원": 20, 백설탕: 6 } }];
const base: Candidate = { ...GOOD_DRAFT, foodName: "매콤 닭볶음", baseRecipe: "시험닭볶음", reason: "시험", sources: MOCK_FOODS[0].sources };
const statusOf = (c: Candidate, id: string, hits = MOCK_HITS, refs = REFS) => checkCandidate(c, cat, hits, today, refs).checks.find((k) => k.id === id)!.status;

describe("재료 목록", () => {
  it("급식 재료와 CJ 제품 9개를 읽는다", () => {
    expect(cat.cj).toHaveLength(9);
    expect(cat.items.get("백설탕")?.per100?.sugarG).toBe(99.7);
    expect(cat.refCount).toBe(1849);
  });
  it("당 양념에 바꿀 CJ 제품을 짝짓는다", () => {
    expect(cjFor(cat, "백설탕")?.name).toBe("백설 알룰로스 700g (액상)");
    expect(cjFor(cat, "실속고추장,삼원")?.name).toBe("해찬들 저당 고추장 500g");
    expect(cjFor(cat, "태양초고추장,삼원")?.name).toBe("해찬들 저당 고추장 500g");
    expect(cjFor(cat, "고추지,풋고추장아찌")).toBeUndefined();
    expect(cjFor(cat, "닭가슴살")).toBeUndefined();
  });
  it("클로드에 보내는 표에는 당류 값과 g 상한이 있는 재료만 넣는다", () => {
    const t = catalogText(cat);
    expect(t).toContain("백설탕|50|99.7|백설 알룰로스 700g (액상)");
    expect(t).not.toContain("진육수,청정원");
  });
  it("비슷한 급식 레시피를 이름과 재료로 찾는다", () => {
    const r = findSimilar(cat, "닭갈비", ["닭", "고추장"]);
    expect(r.length).toBeGreaterThan(0);
    expect(r[0].name).toContain("닭");
  });
});

describe("계산", () => {
  it("재료 g × 100 g당 값", () => {
    const t = totals([{ name: "백설탕", grams: 10 }], cat);
    expect(t.sugarG).toBeCloseTo(9.97, 5);
    expect(t.priceWon).toBeCloseTo(13, 5);
  });
  it("목록에 없는 재료가 있으면 값을 내지 않는다", () => {
    const t = totals([{ name: "없는재료", grams: 10 }], cat);
    expect(t.sugarG).toBeNull();
    expect(t.kcal).toBeNull();
    expect(t.priceWon).toBeNull();
  });
  it("사이트와 게시 시점", () => {
    expect(siteOf("https://www.news.example.co.kr/a")).toBe("example.co.kr");
    expect(siteOf("https://blog.naver.com/x")).toBe("naver.com");
    expect(parsePageAge("2 weeks ago", today)?.toISOString().slice(0, 10)).toBe("2026-12-01");
    expect(parsePageAge("October 3, 2026", today)?.getMonth()).toBe(9);
    expect(parsePageAge("2026.10.03", today)?.getMonth()).toBe(9);
    expect(parsePageAge(null, today)).toBeNull();
  });
});

describe("검사", () => {
  it("모든 조건을 채우면 통과하고 당류 감소율을 낸다", () => {
    const r = checkCandidate(base, cat, MOCK_HITS, today, REFS);
    expect(r.pass).toBe(true);
    // 일반: 고추장 10 g × 23.5 + 설탕 2 g × 99.7 = 4.34 g / 저당: 10 × 3.5 + 2 × 0.3 = 0.36 g
    expect(r.regular.sugarG).toBeCloseTo(4.34, 2);
    expect(r.lowSugar.sugarG).toBeCloseTo(0.36, 2);
    expect(r.sugarCutPct).toBe(91.8);
    expect(r.checks.find((k) => k.id === "price")!.status).toBe("판정 불가");
  });
  it("당 양념이 남으면 불통과", () => {
    expect(statusOf({ ...base, lowSugar: [...base.lowSugar.slice(0, 2), { name: "백설탕", grams: 2 }] }, "cj")).toBe("불통과");
  });
  it("목록에 없는 재료는 불통과, 당류는 판정 불가", () => {
    const c = { ...base, regular: [...base.regular, { name: "트러플오일", grams: 2 }], lowSugar: [...base.lowSugar, { name: "트러플오일", grams: 2 }] };
    expect(statusOf(c, "catalog")).toBe("불통과");
    expect(statusOf(c, "sugar")).toBe("판정 불가");
    expect(checkCandidate(c, cat, MOCK_HITS, today, REFS).pass).toBe(false);
  });
  it("1인 g 상한을 넘으면 불통과", () => {
    const c = { ...base, regular: [{ name: "닭가슴살", grams: 80 }, { name: "실속고추장,삼원", grams: 15 }, { name: "백설탕", grams: 60 }] };
    expect(statusOf(c, "grams")).toBe("불통과");
  });
  it("상한의 소수 오차 때문에 같은 양이 넘는 것으로 걸리지 않는다", () => {
    const ramen = cat.items.get("오뚜기참라면(사리면)")!;
    expect(ramen.gMax).not.toBe(115);
    expect(ramen.gMax).toBeCloseTo(115, 6);
    const c = { ...base, regular: [...base.regular, { name: ramen.name, grams: 115 }], lowSugar: [...base.lowSugar, { name: ramen.name, grams: 115 }] };
    expect(checkCandidate(c, cat, MOCK_HITS, today, REFS).checks.find((k) => k.id === "grams")!.detail).not.toContain("사리면");
  });
  it("당 양념 말고 다른 재료가 다르면 불통과", () => {
    const c = { ...base, lowSugar: [{ name: "닭가슴살", grams: 60 }, ...base.lowSugar.slice(1)] };
    expect(statusOf(c, "same")).toBe("불통과");
  });
  it("당류가 25% 넘게 줄지 않으면 불통과", () => {
    const c = { ...base, regular: [{ name: "닭가슴살", grams: 80 }, { name: "실속고추장,삼원", grams: 2 }, { name: "백설탕", grams: 30 }], lowSugar: [{ name: "닭가슴살", grams: 80 }, { name: "해찬들 저당 고추장 500g", grams: 2 }, { name: "백설탕", grams: 30 }] };
    expect(statusOf(c, "sugar")).toBe("불통과");
  });
  it("출처: 검색 결과에 없던 링크, 같은 사이트, 오래된 글은 인정하지 않는다", () => {
    const s = (urls: string[]) => ({ ...base, sources: urls.map((url) => ({ url, title: "t" })) });
    expect(statusOf(s([MOCK_HITS[0].url, "https://made-up.example.org/x"]), "sources")).toBe("불통과");
    expect(statusOf(s([MOCK_HITS[0].url, "https://news.example.co.kr/a/1/"]), "sources")).toBe("불통과");
    const oldHits = [MOCK_HITS[0], { ...MOCK_HITS[1], pageAge: "5 months ago" }];
    expect(statusOf(base, "sources", oldHits)).toBe("불통과");
    expect(statusOf(s([MOCK_HITS[0].url, MOCK_HITS[2].url]), "sources")).toBe("확인 필요");
    expect(statusOf(base, "sources")).toBe("통과");
  });
  it("혈당·건강 효과 문구가 있으면 불통과", () => {
    expect(statusOf({ ...base, note: "혈당 걱정을 덜어 준다" }, "wording")).toBe("불통과");
  });
});

describe("보완 검사 (2026-12-15)", () => {
  it("일반 레시피의 당 양념이 비슷한 급식 레시피의 최댓값을 넘으면 불통과", () => {
    const sweet = { ...base, regular: [base.regular[0], base.regular[1], { name: "백설탕", grams: 7 }] };
    expect(statusOf(sweet, "seasoning")).toBe("불통과");
    expect(checkCandidate(sweet, cat, MOCK_HITS, today, REFS).pass).toBe(false);
    expect(statusOf(base, "seasoning")).toBe("통과");
    // 같은 제품으로 바뀌는 양념은 합쳐서 본다 (설탕 4 + 물엿 3 = 7 g > 6 g)
    const syrup = [...cat.items.keys()].find((n) => /물엿/.test(n) && cjFor(cat, n))!;
    const mixed = { ...base, regular: [base.regular[0], base.regular[1], { name: "백설탕", grams: 4 }, { name: syrup, grams: 3 }] };
    expect(statusOf(mixed, "seasoning")).toBe("불통과");
  });
  it("비슷한 레시피에 그 양념이 없으면 같은 조리 유형으로 견주고, 그것도 없으면 판정 불가", () => {
    const noSugarRefs: RefRecipe[] = [{ name: "시험닭볶음", typ: "볶음", grams: { 닭가슴살: 80, "실속고추장,삼원": 20 } }];
    const sugar = cjFor(cat, "백설탕")!;
    const lim = seasoningLimit(cat, sugar, noSugarRefs, "볶음");
    expect(lim?.basis).toContain("유형 급식 레시피");
    expect(seasoningLimit(cat, sugar, noSugarRefs, "없는유형")).toBeNull();
    expect(statusOf({ ...base, cookType: "없는유형" }, "seasoning", MOCK_HITS, noSugarRefs)).toBe("판정 불가");
  });
  it("바탕 레시피가 코드가 준 것에 없거나 조리 유형이 급식에 없으면 불통과", () => {
    expect(statusOf(base, "base")).toBe("통과");
    expect(statusOf({ ...base, baseRecipe: "지어낸레시피" }, "base")).toBe("불통과");
    expect(statusOf({ ...base, cookType: "분자요리" }, "base")).toBe("불통과");
    expect(statusOf(base, "base", MOCK_HITS, [])).toBe("불통과");
    const d = checkCandidate(base, cat, MOCK_HITS, today, REFS).checks.find((k) => k.id === "base")!.detail;
    expect(d).toContain("3가지 중 3가지");
  });
  it("출처 제목에 음식 낱말이 없으면 확인 필요로만 표시하고 통과는 막지 않는다", () => {
    expect(foodWords("매콤 홍간장 치킨")).toEqual(["홍간장", "치킨"]);
    expect(foodWords("통영 굴 요리(굴솥밥·굴국밥)")).toEqual(["통영", "굴솥밥", "굴국밥"]);
    const r = checkCandidate(base, cat, MOCK_HITS, today, REFS);
    expect(r.checks.find((k) => k.id === "trend")!.status).toBe("확인 필요");
    expect(r.pass).toBe(true);
    // 확인 필요 2건: 출처 제목, 나트륨(저당 고추장으로 바꾸면 늘어남)
    expect(r.needsReview).toBe(2);
    expect(verdict({ food: MOCK_FOODS[0], refs: [], candidate: base, result: r })).toBe("통과(확인 필요 2건)");
    const hits = MOCK_HITS.map((h) => ({ ...h, title: "요즘 닭볶음 신메뉴 인기" }));
    expect(statusOf(base, "trend", hits)).toBe("통과");
  });
  it("당류가 줄어든 양을 바꾼 제품별로 나눈다", () => {
    const r = checkCandidate(base, cat, MOCK_HITS, today, REFS);
    // 고추장 10 g × (23.5 − 3.5) = 2.0 / 설탕 2 g × 99.7 − 알룰로스 2 g × 0.3 = 1.99 → 2.0
    expect(r.cutBy).toEqual([
      { from: "실속고추장,삼원", to: "해찬들 저당 고추장 500g", cutG: 2 },
      { from: "백설탕", to: "백설 알룰로스 700g (액상)", cutG: 2 },
    ]);
  });
  it("클로드에 알려 주는 상한은 검사 기준과 같은 값", () => {
    const t = limitsText(cat, REFS);
    expect(t).toContain("해찬들 저당 고추장 500g 로 바뀌는 당 양념(합계): 1인 20 g 까지");
    expect(t).toContain("백설 알룰로스 700g (액상) 로 바뀌는 당 양념(합계): 1인 6 g 까지");
  });
});

describe("다시 쓸 때 당 양념 외 재료를 바꾸지 않음", () => {
  const first = [{ name: "닭가슴살", grams: 80 }, { name: "깐당근,씻은당근", grams: 15 }, { name: "백설탕", grams: 2 }];
  it("지적받지 않은 재료를 줄이거나 빼거나 넣으면 잡는다. 당 양념과 지적받은 재료는 바꿔도 된다", () => {
    expect(redoChanges(cat, first, first, [], false)).toEqual([]);
    expect(redoChanges(cat, first, [first[0], { name: "깐당근,씻은당근", grams: 10 }, { name: "백설탕", grams: 1 }], [], false)).toEqual(["깐당근,씻은당근 15 g → 10 g"]);
    expect(redoChanges(cat, first, [first[0], first[2]], [], false)).toEqual(["깐당근,씻은당근 뺌(15 g)"]);
    expect(redoChanges(cat, first, [...first, { name: "피양파", grams: 5 }], [], false)).toEqual(["피양파 새로 넣음(5 g)"]);
    expect(redoChanges(cat, first, [...first, { name: "피양파", grams: 5 }], [], true)).toEqual([]);
    expect(redoChanges(cat, first, [first[0], { name: "깐당근,씻은당근", grams: 10 }, first[2]], ["일반 깐당근,씻은당근 15 g (급식 레시피 상한 12 g)"], false)).toEqual([]);
  });
  it("실제 사례(11-44-22 라구 소스 햄버거스테이크)를 넣으면 잡는다", () => {
    const run = JSON.parse(readFileSync(join(process.cwd(), "data", "special-runs", "2026-12-15T11-44-22.json"), "utf-8")) as RunResult;
    const c = run.candidates[0];
    const problems = c.firstTry!.result.checks.filter((k) => k.id === "sugar").map((k) => k.detail);
    expect(redoChanges(cat, c.firstTry!.candidate.regular, c.candidate!.regular, problems, false).sort()).toEqual(["깐당근,씻은당근 15 g → 10 g", "토마토페이스트 10 g → 4 g"]);
  });
  it("한 번 실행에서 불통과로 기록된다", async () => {
    const u = { calls: 0, inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, webSearches: 0 };
    const run = await runSpecial(
      {
        model: "시험",
        searchTrends: async () => ({ foods: [MOCK_FOODS[1]], hits: MOCK_HITS, queries: [] }),
        writeRecipe: async (_f, refs, _c, _l, redo) => {
          const d = redo ? GOOD_DRAFT : BAD_DRAFT;
          const chicken = { name: "닭가슴살", grams: redo ? 60 : 80 };
          return { ...d, baseRecipe: refs[0].name, regular: [chicken, ...d.regular.slice(1)], lowSugar: [chicken, ...d.lowSugar.slice(1)] };
        },
        usage: () => u,
      },
      cat,
      today,
    );
    const r = run.candidates[0].result!;
    expect(r.checks.find((k) => k.id === "redo-same")?.detail).toContain("닭가슴살 80 g → 60 g");
    expect(r.pass).toBe(false);
  });
});

describe("응답 읽기 (저장된 실제 응답)", () => {
  const dir = join(process.cwd(), "data", "special-runs");
  it("검색 응답 블록에서 검색어·결과·글을 모은다", () => {
    const got = readSearchBlocks([
      { type: "server_tool_use", name: "web_search", input: { query: "검색어" } },
      { type: "web_search_tool_result", content: [{ url: "https://a.example.com/1", title: "제목", page_age: "2 weeks ago" }, { url: "https://b.example.com/2", title: "제목2" }] },
      { type: "web_search_tool_result", content: { type: "web_search_tool_result_error", error_code: "max_uses_exceeded" } },
      { type: "thinking", thinking: "" },
      { type: "text", text: "가" },
      { type: "text", text: "나" },
    ]);
    expect(got.queries).toEqual(["검색어"]);
    expect(got.hits).toEqual([{ url: "https://a.example.com/1", title: "제목", pageAge: "2 weeks ago" }, { url: "https://b.example.com/2", title: "제목2", pageAge: null }]);
    expect(got.text).toBe("가나");
  });
  it("실패한 실제 응답 원문(11-14-22): 빈 목록은 형식 오류로 읽는다", () => {
    const f = JSON.parse(readFileSync(join(dir, "2026-12-15T11-14-22-failed.json"), "utf-8")) as { raw: { text: string } };
    expect(() => parseFoods(f.raw.text)).toThrow("형식이 맞지 않습니다");
  });
  it("JSON 블록이 없거나 깨졌으면 이유를 알린다. 여러 블록이면 마지막 것을 읽는다", () => {
    expect(() => parseFoods("블록 없음")).toThrow("JSON 블록이 없습니다");
    expect(() => parseFoods("```json\n{깨짐\n```")).toThrow("읽지 못했습니다");
    const one = (n: string) => "```json\n" + JSON.stringify({ foods: [{ name: n, reason: "r", keywords: ["k"], sources: [] }] }) + "\n```";
    expect(parseFoods(one("앞") + "\n설명\n" + one("뒤"))[0].name).toBe("뒤");
  });
  it("저장된 실제 실행의 후보를 다시 검사하면, 그때 있던 검사 항목의 판정이 그대로 나온다", () => {
    const files = readdirSync(dir).filter((f) => /^\d{4}-.*\d\d\.json$/.test(f) && !/mock|failed/.test(f));
    expect(files.length).toBeGreaterThanOrEqual(5);
    let compared = 0;
    for (const f of files) {
      const run = JSON.parse(readFileSync(join(dir, f), "utf-8")) as RunResult;
      for (const c of run.candidates) {
        if (!c.candidate || !c.result) continue;
        const refs = c.refs.map((n) => cat.refs.find((r) => r.name === n)!).filter(Boolean);
        const cand = { ...c.candidate, foodName: c.candidate.foodName ?? c.food.name, baseRecipe: c.candidate.baseRecipe ?? "", cookType: c.candidate.cookType ?? "" };
        const now = checkCandidate(cand, cat, run.hits, new Date(run.startedAt), refs);
        for (const old of c.result.checks) {
          if (old.id === "regular-fixed") continue;
          // 66번 실행 뒤 기준을 바꾼 항목: 이름을 되풀이한 특징은 통과가 아니라 확인 필요
          if (old.id === "feature" && f === "2026-12-16T05-18-50.json" && cand.dishName === "제육덮밥") {
            expect(now.checks.find((k) => k.id === "feature")?.status).toBe("확인 필요");
            continue;
          }
          // 72번에서 넣은 검사: 넓은 시간 범위(1~5분)와 우유 든 소스 졸이기를 이제 잡는다
          if (old.id === "cook-values" && f === "2026-12-16T05-56-10.json" && cand.dishName === "로제 마라샹궈 덮밥") {
            const k = now.checks.find((x) => x.id === "cook-values");
            expect(k?.status).toBe("불통과");
            expect(k?.detail).toContain("1~5분은 범위가 너무 넓음");
            expect(k?.detail).toContain("우유가 든 것을");
            continue;
          }
          expect(`${f} ${cand.dishName} ${old.id} ${now.checks.find((k) => k.id === old.id)?.status}`).toBe(`${f} ${cand.dishName} ${old.id} ${old.status}`);
          compared += 1;
        }
      }
    }
    expect(compared).toBeGreaterThan(50);
  });
});

describe("한 번 실행 (모의)", () => {
  it("후보 3건을 내고, 불통과한 것만 1회 다시 쓴다", async () => {
    const llm = mockSpecial();
    const run = await runSpecial(llm, cat, today);
    expect(run.candidates).toHaveLength(3);
    expect(run.passed).toBe(2);
    expect(run.meetsGoal).toBe(true);
    expect(llm.writes).toBe(5);
    // 다시 쓰면서 일반 레시피 설탕을 늘린 후보는 불통과
    expect(run.candidates[2].result?.checks.find((k) => k.id === "regular-fixed")?.status).toBe("불통과");
    expect(run.candidates[2].result?.pass).toBe(false);
    expect(run.candidates[0].firstTry?.result.pass).toBe(false);
    expect(run.candidates[1].firstTry).toBeUndefined();
  });
});

it("두 판의 단계별 계량, 표에 없는 재료, 과다 배분을 구분한다", () => {
  const amounts = { regular: base.regular, lowSugar: base.lowSugar };
  const targets = { regular: base.regular.map(r => r.name), lowSugar: base.lowSugar.map(r => r.name) };
  const candidate = { ...base, steps: ["섞는다"], stepAmounts: [amounts], stepTargets: [targets] };
  expect(statusOf(candidate, "step-amounts")).toBe("통과");
  expect(statusOf({ ...candidate, stepTargets: [{ ...targets, regular: [...targets.regular, "소금"] }] }, "step-amounts")).toBe("불통과");
  expect(statusOf({ ...candidate, stepAmounts: [{ ...amounts, lowSugar: [...amounts.lowSugar, amounts.lowSugar[0]] }] }, "step-amounts")).toBe("불통과");
});

describe("조리 단계 형식 (2026-12-16)", () => {
  const CHICKEN = "닭가슴살";
  const OIL_LINE = { name: "식용유, 대두유, 동원", grams: 5 };
  const dish = { ...base, regular: [...base.regular, OIL_LINE], lowSugar: [...base.lowSugar, OIL_LINE] };
  const step = (names: string[], action: string, extra: Partial<Step> = {}): Step => ({ regular: names, lowSugar: names, uses: [], action, tool: "없음", heat: "해당 없음", makes: "없음", ...extra });
  const none = { regular: [], lowSugar: [] };
  const seasoning: Step = { regular: ["실속고추장,삼원", "백설탕"], lowSugar: ["해찬들 저당 고추장 500g", "백설 알룰로스 700g (액상)"], uses: [], action: "섞는다", tool: "대형 볼", heat: "해당 없음", makes: "양념장" };
  const rows: [Step, { regular: typeof base.regular; lowSugar: typeof base.lowSugar }][] = [
    [step([CHICKEN], "따로 씻고 칼과 도마도 따로 쓰며 익힌 음식이 익히지 않은 재료와 닿지 않게 한다"), none],
    [step([CHICKEN], "썬다"), { regular: [base.regular[0]], lowSugar: [base.lowSugar[0]] }],
    [seasoning, { regular: base.regular.slice(1), lowSugar: base.lowSugar.slice(1) }],
    [step([CHICKEN, OIL_LINE.name], "볶는다", { uses: ["양념장"], tool: "대형 팬", heat: "센 불", makes: "익힌 고기" }), { regular: [OIL_LINE], lowSugar: [OIL_LINE] }],
    [step([], CONFIRM_75, { uses: ["익힌 고기"] }), none],
    [step([], "온도를 관리하지 않으면 조리 뒤 2시간 안에 배식을 마친다"), none],
    [step([], "배식한다", { uses: ["익힌 고기"] }), none],
  ];
  const make = (r: typeof rows) => ({ ...dish, stepTargets: r.map((x) => x[0]), stepAmounts: r.map((x) => x[1]), steps: r.map((x) => stepText(x[0])) });

  it("배식·위생 단계는 재료 칸이 비거나 계량 전이어도 되고, 다른 단계는 안 된다", () => {
    expect(checkCandidate(make(rows), cat, MOCK_HITS, today, REFS).pass).toBe(true);
    expect(statusOf(make([...rows, [step([], "얹는다"), none]]), "step-amounts")).toBe("불통과");
    expect(statusOf(make([[step([CHICKEN], "썬다"), none], ...rows]), "step-amounts")).toBe("불통과");
    expect(statusOf(make([[step(["재렴,가는소금"], "배식한다"), none], ...rows]), "step-amounts")).toBe("불통과");
  });
  it("중간 혼합물을 만들기 전에 부르면 불통과", () => {
    expect(statusOf(make([rows[0], rows[1], rows[3], rows[2], ...rows.slice(4)]), "step-amounts")).toBe("불통과");
  });
  it("고기 확인 단계가 없거나 익히기 전에 있으면 불통과", () => {
    expect(statusOf(make(rows), "core-temp")).toBe("통과");
    expect(statusOf(make(rows.filter((_, i) => i !== 4)), "core-temp")).toBe("불통과");
    const early = [...rows.filter((_, i) => i !== 4)];
    early.splice(2, 0, [step([CHICKEN], CONFIRM_75), none]);
    expect(statusOf(make(early), "core-temp")).toBe("불통과");
  });
  it("조개류는 85°C, 고기는 종류마다, 튀김옷 달걀은 고기와 함께 확인한다", () => {
    const oyster = "굴,깐것,양식산";
    expect(tempIssues([step([oyster], "끓인다"), step([oyster], CONFIRM_75)], "regular", [oyster])).toHaveLength(1);
    expect(tempIssues([step([oyster], "끓인다"), step([oyster], CONFIRM_85)], "regular", [oyster])).toEqual([]);
    const pork = "돼지고기,등심";
    expect(tempIssues([step([pork, CHICKEN], "재운다"), step([pork, CHICKEN], "볶는다"), step([pork], CONFIRM_75)], "regular", [pork, CHICKEN])).toEqual([`${CHICKEN} 익힌 뒤 75°C 1분 확인 단계 없음`]);
    const egg = "계란,대란,달걀";
    expect(tempIssues([step([egg, CHICKEN], "옷을 입힌다", { makes: "밑간한 고기" }), step([], "나누어 튀긴다", { uses: ["밑간한 고기"] }), step([CHICKEN], CONFIRM_75)], "regular", [egg, CHICKEN])).toEqual([]);
    expect(["굴소스,오뚜기(프리미엄)", "쇠고기다시다", "돈까스소스,오뚜기", "돼지불고기양념,제일제당", "어리굴젓", "굴비,백조기(소)", "알감자,조림용"].map(coreTemp)).toEqual(Array(7).fill(null));
  });
  it("기구·불 세기·만든 것이 문장에 나오고, 지시문에 있는 동작이 목록에 있다", () => {
    expect(stepText(rows[3][0])).toBe("(대형 팬 · 센 불) 양념장, 닭가슴살, 식용유, 대두유, 동원 — 볶는다. → 익힌 고기");
    expect(stepText(rows[5][0])).toBe("온도를 관리하지 않으면 조리 뒤 2시간 안에 배식을 마친다.");
    expect(stepText(rows[6][0])).toBe("익힌 고기 — 배식한다.");
    expect(new Set(COOKING_ACTIONS).size).toBe(COOKING_ACTIONS.length);
    for (const w of ["해동", "물을 붓고", "물에 푼다", "기름을 뺀다", "펼쳐 식힌다", "빚는다", "건져", "2시간 안에", "살균제", "10분을 넘기지 않고", "8분을 넘기지 않고"]) expect(COOKING_ACTIONS.some((a) => a.includes(w))).toBe(true);
  });

  /** 실제 요청을 만드는 코드를 그대로 돌리되 응답만 가짜로 준다 (네트워크 없음) */
  const drive = async (make2: (d: Record<string, unknown>) => Record<string, unknown>, first?: (d: Record<string, unknown>) => Record<string, unknown>, opt: { review?: boolean; findings?: unknown[]; stop?: string } = {}) => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test");
    const llm = new ClaudeSpecial(cat.cookTypes);
    vi.unstubAllEnvs();
    const review = opt.review ?? true;
    if (!review) (llm as unknown as { reviewRecipe?: unknown }).reviewRecipe = undefined;
    const sent: { messages: { role: string; content: string }[] }[] = [];
    const food = MOCK_FOODS[0];
    const refs = findSimilar(cat, food.name, food.keywords);
    const skeleton = findSkeletons(loadFrames(), loadMethods(), food.name, food.keywords, refs)[0].id;
    const good = { skeletons: [skeleton], dishName: "모의 닭볶음", baseRecipe: refs[0].name, cookType: "볶음", regular: dish.regular, lowSugar: dish.lowSugar, featureItems: [], stepAmounts: rows.map((r) => r[1]), steps: rows.map((r) => ({ ...r[0], waterG: 0, tempC: 0, minMinutes: 0, maxMinutes: 0, doneWhen: "양념이 고루 묻을 때까지", waterHow: "없음", basis: [] as string[] })), equipment: ["대형 팬"], note: ["알레르기 표시를 확인한다."] };
    const drop = <T,>(a: T[]) => a.filter((_, i) => i !== 4);
    const bad = { ...good, steps: drop(good.steps), stepAmounts: drop(good.stepAmounts) };
    llm.searchTrends = async () => ({ foods: [food], hits: MOCK_HITS, queries: [], raw: { text: "", stops: [] } });
    const client = (llm as unknown as { client: { beta: { messages: { stream: unknown } } } }).client;
    client.beta.messages.stream = (p: (typeof sent)[number]) => {
      sent.push(p);
      const made = sent.length === 1 ? (first ? first(good) : bad) : make2(good);
      // 시험마다 단계를 새로 만들 때 빠진 칸은 기본값으로 채운다
      const recipe = { ...made, steps: (made.steps as object[]).map((x) => ({ waterG: 0, tempC: 0, minMinutes: 0, maxMinutes: 0, doneWhen: "양념이 고루 묻을 때까지", waterHow: "없음", basis: [], ...x })) };
      const out = sent.length > 1 && review ? { review: opt.findings ?? [], recipe } : recipe;
      const text = JSON.stringify(out);
      return { finalMessage: async () => ({ usage: { input_tokens: 10, output_tokens: 20 }, stop_reason: opt.stop ?? "end_turn", content: [{ type: "text", text: opt.stop ? text.slice(0, 50) : text }] }) };
    };
    return { run: await runSpecial(llm, cat, today), sent, bad };
  };
  it("다시 쓰라고 할 때 이전 레시피를 새 출력 형식 그대로 보낸다", async () => {
    const { run, sent, bad } = await drive((d) => d);
    expect(sent).toHaveLength(2);
    const previous = JSON.parse(sent[1].messages[1].content);
    expect(previous).toEqual(bad);
    expect(recipeSchema(cat.cookTypes).safeParse(previous).success).toBe(true);
    expect(sent[1].messages[2].content).toContain("75°C 1분 확인 단계 없음");
    expect(run.candidates[0].result?.pass).toBe(true);
    expect(run.candidates[0].candidate?.note).toBe("알레르기 표시를 확인한다.");
  });
  it("단계 문제에 이름이 나온 재료라도 다시 쓰면서 양을 바꾸면 불통과", async () => {
    const less = (l: { name: string; grams: number }[]) => l.map((x) => (x.name === CHICKEN ? { ...x, grams: 60 } : x));
    const { run } = await drive((d) => ({ ...d, regular: less(dish.regular), lowSugar: less(dish.lowSugar), stepAmounts: rows.map((r) => ({ regular: less(r[1].regular), lowSugar: less(r[1].lowSugar) })) }));
    expect(run.candidates[0].result?.checks.find((k) => k.id === "step-amounts")?.status).toBe("통과");
    expect(run.candidates[0].result?.checks.find((k) => k.id === "redo-same")?.detail).toContain("닭가슴살 80 g → 60 g");
  });

  it("기름 없이 볶으면 불통과이고, 지적받아 기름만 새로 넣는 것은 막지 않는다", async () => {
    const noOil = (l: { name: string; grams: number }[]) => l.filter((x) => x.name !== OIL_LINE.name);
    const strip = (d: Record<string, unknown>) => ({ ...d, regular: base.regular, lowSugar: base.lowSugar, stepAmounts: rows.map((r) => ({ regular: noOil(r[1].regular), lowSugar: noOil(r[1].lowSugar) })), steps: rows.map(([s]) => ({ ...s, regular: s.regular.filter((n) => n !== OIL_LINE.name), lowSugar: s.lowSugar.filter((n) => n !== OIL_LINE.name) })) });
    const { run, sent } = await drive((d) => d, strip);
    const c = run.candidates[0];
    expect(c.firstTry?.result.checks.filter((k) => k.status === "불통과").map((k) => k.id)).toEqual(["oil"]);
    expect(sent[0].messages[0].content).toContain("기름 양");
    expect(c.result?.checks.some((k) => k.id === "redo-same")).toBe(false);
    expect(c.result?.pass).toBe(true);
    // 기름이 아닌 재료를 함께 넣으면 여전히 막는다
    expect(redoChanges(cat, base.regular, [...dish.regular, { name: "피양파", grams: 5 }], [], false, true)).toEqual(["피양파 새로 넣음(5 g)"]);
    expect(missingOil([step([CHICKEN], "볶는다")], [CHICKEN, "향이진한참기름, 동원", "땅콩버터"])).toEqual(["볶는다"]);
    expect(oilText(cat, [{ name: "기름 안 적힌 튀김", typ: "튀김,구이", grams: { 닭가슴살: 90 } }])).toMatch(/같은 조리 유형.*가운데 값 1인 \d+/);
  });
  it("배식까지 이어지지 않은 재료와, 밥에 얹지 않은 덮밥을 잡는다", () => {
    expect(statusOf(make(rows), "served")).toBe("통과");
    expect(statusOf(make([...rows.slice(0, 6), [step([], "배식한다"), none]]), "served")).toBe("불통과");
    const rice = "쌀,일반미";
    const bowl = [step([rice], "끓인다", { makes: "지은 밥" }), step([CHICKEN], "볶는다", { makes: "익힌 고기" })];
    const serve = step([], "배식한다", { uses: ["지은 밥", "익힌 고기"] });
    expect(serveIssues([...bowl, serve], "regular", [rice, CHICKEN], "닭덮밥")).toEqual(["덮밥인데 밥 위에 얹는 단계 없음"]);
    expect(serveIssues([...bowl, step([], "얹는다", { uses: ["지은 밥", "익힌 고기"] }), serve], "regular", [rice, CHICKEN], "닭덮밥")).toEqual([]);
    expect(serveIssues([...bowl, serve], "regular", [rice, CHICKEN], "닭볶음과 밥")).toEqual([]);
  });
  it("유행 특징과 바탕 복사는 확인 필요로만 표시하고 막지 않는다", () => {
    const peanut = { name: "땅콩가루", grams: 2 };
    const cand = (feature: string, featureItems: string[], extra = [peanut]) => ({ ...base, feature, featureItems, regular: [...base.regular, ...extra], lowSugar: [...base.lowSugar, ...extra] });
    expect(statusOf(cand("땅콩을 뿌린 맛", ["땅콩가루"]), "feature")).toBe("통과");
    expect(statusOf(cand("", []), "feature")).toBe("확인 필요");
    expect(statusOf(cand("땅콩을 뿌린 맛", []), "feature")).toBe("확인 필요");
    const syrup = "맥아물엿,조청";
    const taffy = { ...base, feature: "갱엿으로 꾸덕한 맛", featureItems: [syrup], regular: [base.regular[0], base.regular[1], { name: syrup, grams: 2 }] };
    const k = checkCandidate(taffy, cat, MOCK_HITS, today, REFS);
    expect(k.checks.find((x) => x.id === "feature")?.detail).toContain("저당판에서 특징이 유지되는지 확인 못 함");
    expect(k.pass).toBe(true);
    const copied = REFS.map((r) => ({ ...r, grams: Object.fromEntries(base.regular.map((l) => [l.name, l.grams])) }));
    expect(statusOf(base, "copy", MOCK_HITS, copied)).toBe("확인 필요");
    expect(statusOf(base, "copy")).toBe("통과");
  });
  it("64번 실제 결과를 다시 검사하면 사람이 읽고 찾은 문제를 잡는다", () => {
    const run = JSON.parse(readFileSync(join(process.cwd(), "data", "special-runs", "2026-12-16T05-10-18.json"), "utf-8")) as RunResult;
    const got = run.candidates.map((c) => {
      const refs = c.refs.map((n) => cat.refs.find((r) => r.name === n)!);
      const checks = checkCandidate(c.candidate!, cat, run.hits, new Date(run.startedAt), refs).checks;
      return ["copy", "oil", "served"].filter((id) => checks.find((k) => k.id === id)?.status !== "통과");
    });
    expect(got).toEqual([["copy", "served"], ["copy", "served"], ["copy", "oil"]]);
  });

  it("음식 이름을 되풀이한 특징, 주재료뿐인 특징 재료는 확인 필요", () => {
    expect(repeatsName("덮밥 형태의 제육 메뉴", "제육덮밥")).toBe(true);
    expect(repeatsName("땅콩을 뿌린 매콤한 맛", "닭강정")).toBe(false);
    const only = checkCandidate({ ...dish, feature: "바삭하고 매콤한 맛", featureItems: [CHICKEN] }, cat, MOCK_HITS, today, REFS);
    expect(only.checks.find((k) => k.id === "feature")).toMatchObject({ status: "확인 필요", detail: expect.stringContaining("주재료") });
    expect(only.pass).toBe(true);
  });
  it("2시간 안 배식이 없거나 고기를 한꺼번에 볶으면 확인 필요로만 표시한다", () => {
    const good = rows.map(([s, a]) => [s.action === "볶는다" ? { ...s, action: "먼저 나누어 볶는다" } : s, a]) as typeof rows;
    expect(statusOf(make(good), "care")).toBe("통과");
    expect(statusOf(make(rows), "care")).toBe("확인 필요");
    expect(statusOf(make(good.filter((_, i) => i !== 5)), "care")).toBe("확인 필요");
    expect(checkCandidate(make(rows), cat, MOCK_HITS, today, REFS).pass).toBe(true);
  });
  it("당류 감소율만 모자라면 다시 쓰지 않고, 다른 문제가 함께 있으면 다시 쓴다", async () => {
    // 당 양념은 조금만 쓰고 바꿀 제품이 없는 케첩을 두 판에 똑같이 넣어 감소율만 낮춘다
    const ketchup = { name: "토마토케첩,오뚜기(식당용)", grams: 30 };
    const small = (l: { name: string; grams: number }[]) => l.map((x) => (x.name === CHICKEN || x.name === OIL_LINE.name ? x : { ...x, grams: 1 }));
    const add = (d: Record<string, unknown>) => ({ ...d, regular: [...small(dish.regular), ketchup], lowSugar: [...small(dish.lowSugar), ketchup], steps: rows.map(([s], i) => (i === 3 ? { ...s, regular: [...s.regular, ketchup.name], lowSugar: [...s.lowSugar, ketchup.name] } : s)), stepAmounts: rows.map(([, a], i) => ({ regular: [...small(a.regular), ...(i === 3 ? [ketchup] : [])], lowSugar: [...small(a.lowSugar), ...(i === 3 ? [ketchup] : [])] })) });
    const one = await drive((d) => d, add, { review: false });
    expect(one.run.candidates[0].result!.checks.filter((k) => k.status === "불통과").map((k) => k.id)).toEqual(["sugar"]);
    expect(one.sent).toHaveLength(1);
    expect(one.run.candidates[0].redoSkipped).toContain("당류 감소율만");
    expect(one.run.candidates[0].result!.pass).toBe(false);
    const two = await drive((d) => d, (d) => { const x = add(d); return { ...x, steps: x.steps.filter((_, i) => i !== 4), stepAmounts: x.stepAmounts.filter((_, i) => i !== 4) }; }, { review: false });
    expect(two.sent).toHaveLength(2);
  });
  it("스스로 검토: 이름을 적어 지적한 재료만 바꿀 수 있고, 고친 것이 검사에 걸리면 첫 작성본을 쓴다", async () => {
    const q = loadFrames().questions[3];
    const less = (l: { name: string; grams: number }[]) => l.map((x) => (x.name === CHICKEN ? { ...x, grams: 70 } : x));
    const cut = (d: Record<string, unknown>) => ({ ...d, regular: less(dish.regular), lowSugar: less(dish.lowSugar), stepAmounts: rows.map((r) => ({ regular: less(r[1].regular), lowSugar: less(r[1].lowSugar) })) });
    const ok = await drive(cut, (d) => d, { findings: [{ question: q, ok: false, problem: `양념에 견줘 ${CHICKEN}이 많음`, fixed: true }] });
    expect(ok.sent).toHaveLength(2);
    expect(ok.run.candidates[0].candidate?.regular.find((l) => l.name === CHICKEN)?.grams).toBe(70);
    expect(ok.run.candidates[0].reviewDropped).toBeUndefined();
    expect(toMarkdown(ok.run)).toContain(`비율: 양념에 견줘 ${CHICKEN}이 많음`);
    // 말하지 않고 바꾼 것은 버린다
    const no = await drive(cut, (d) => d);
    expect(no.run.candidates[0].reviewDropped).toContain("첫 작성본");
    expect(no.run.candidates[0].candidate?.regular.find((l) => l.name === CHICKEN)?.grams).toBe(80);
  });
  it("응답이 길이 제한에서 잘려도 이유와 사용량이 남는다", async () => {
    const { run } = await drive((d) => d, undefined, { stop: "max_tokens" });
    expect(run.candidates[0].error).toContain("길이 제한에서 잘렸습니다 (출력 20토큰)");
    expect(run.usage.outputTokens).toBe(20);
  });
  it("조리 틀과 뼈대 레시피: 같은 음식의 국내 레시피를 찾고, 고르지 않은 레시피의 시간은 지운다", () => {
    const f = loadFrames();
    expect(f.frames).toHaveLength(8);
    expect(f.recipes.length).toBeGreaterThan(500);
    const book = loadMethods();
    // 틀에 적은 근거는 모두 실제로 있다
    const known = new Set([...f.recipes.map((r) => r.id), ...book.korean.map((c) => c.id), ...book.rules.keys()]);
    expect(f.frames.flatMap((t) => t.근거).filter((b) => !known.has(b))).toEqual([]);
    const ms = findSkeletons(f, book, "제육덮밥", ["돼지고기", "고추장"], findSimilar(cat, "제육덮밥", ["돼지고기", "고추장"]));
    expect(ms[0].title).toBe("제육덮밥");
    expect(ms.some((m) => /단계만/.test(m.title))).toBe(false);
    const part = Object.entries(ms[0].parts!).find(([, t]) => /약 3분간 볶는다/.test(t))![0];
    const s: Step = { ...step([CHICKEN], "볶는다"), minMinutes: 3, maxMinutes: 3, waterG: 0, tempC: 0, doneWhen: "고기 겉면의 붉은색이 없어질 때까지", waterHow: "없음", basis: [`${ms[0].id}-${part}`] };
    expect(settleValues([s], ms, [ms[0].id]).steps[0].maxMinutes).toBe(3);
    const other = settleValues([s], ms, [ms[1].id]);
    expect(other.steps[0].maxMinutes).toBe(0);
    expect(other.dropped[0]).toContain("뼈대로 고르지 않은");
    expect(stepText(other.steps[0])).toContain("[고기 겉면의 붉은색이 없어질 때까지]");
    // 시간도 상태도 없으면 불통과, 물을 쓰는데 정도가 없어도 불통과
    const bad = valueIssues([{ ...s, minMinutes: 0, maxMinutes: 0, basis: [], doneWhen: "없음" }, { ...s, action: "삶는다", minMinutes: 0, maxMinutes: 0, basis: [] }], ms, [{ name: CHICKEN, grams: 80 }]);
    expect(bad.fail.join()).toContain("언제 끝나는지 알 수 없음");
    expect(bad.fail.join()).toContain("양도 정도도 없음");
  });
});

describe("물·온도·시간과 근거 (2026-12-16, 68번)", () => {
  const book = loadMethods();
  const st = (action: string, v: Partial<Step> = {}, names: string[] = []): Step => ({ regular: names, lowSugar: names, uses: [], action, tool: "없음", heat: "해당 없음", makes: "없음", waterG: 0, tempC: 0, minMinutes: 0, maxMinutes: 0, basis: [], ...v });
  const find = (name: string, keywords: string[]) => findMethods(book, name, keywords, findSimilar(cat, name, keywords));
  const fry = find("닭강정", ["닭"]);

  it("음식에 맞는 조리법 카드를 찾고, 미군 위생 온도 문장은 들어 있지 않다", () => {
    expect(fry.map((m) => m.id)).toEqual(expect.arrayContaining(["미군 L15500", "규칙71", "규칙76"]));
    // 이미 익힌 냉동 닭을 데우는 카드(4분)는 생닭 튀김의 근거로 쓰지 않는다
    expect(fry.map((m) => m.id)).not.toContain("미군 L10901");
    expect(book.army.find((c) => c.id === "미군 L07800")!.method).toContain("marinate under refrigeration at 5°C or lower for 45 minutes");
    expect(find("간장찜닭", ["닭"]).map((m) => m.id)).toContain("한식 2");
    const l = book.army.find((c) => c.id === "미군 L02200")!;
    expect(l.ingredients.find((i) => i.name === "WATER")?.g).toBe(7598);
    expect(book.army.some((c) => /CC[PF]:|\d{2,3} ?F\b|emperature[^.]*must reach/.test(c.method))).toBe(false);
  });
  it("글에서 시간과 온도를 읽는다", () => {
    expect(minutesIn("Simmer 1 hour 40 minutes; simmer 3 to 5 minutes")).toEqual([100, 3, 5]);
    expect(minutesIn("170°C 7분 30초")).toEqual([7.5]);
    expect(minutesIn("saute 1-1/2 minutes; bake for 1-1/2 hours; 20-25 minutes")).toEqual([1.5, 90, 20, 25]);
    expect(celsiusIn("150~180°C, 163°C")).toEqual([150, 180, 163]);
  });
  const CH = "닭가슴살";
  const RICE_NAME = "쌀,일반미";
  const table = [{ name: CH, grams: 100 }, { name: RICE_NAME, grams: 90 }, { name: "식용유, 대두유, 동원", grams: 8 }];
  const ok = st("나누어 튀긴다", { tempC: 170, minMinutes: 4, maxMinutes: 7, basis: ["규칙71"] }, [CH]);

  it("튀김 온도·밥물이 없거나 밥물 배수가 벗어나면 불통과", () => {
    const rice = COOKING_ACTIONS.find((a) => a.startsWith("씻어 30분"))!;
    expect(valueIssues([ok, st(rice, { waterG: 101.25, basis: ["규칙95"] }, [RICE_NAME])], fry, table)).toEqual({ fail: [], note: [] });
    expect(valueIssues([st("나누어 튀긴다")], fry, table).fail).toHaveLength(1);
    expect(valueIssues([st(rice, {}, [RICE_NAME])], fry, table).fail).toHaveLength(1);
    expect(valueIssues([st(rice, { waterG: 180, basis: ["규칙95"] }, [RICE_NAME])], fry, table).fail[0]).toContain("2배");
  });
  it("근거가 받쳐 주지 않는 숫자는 지운다: 근거 없음, 없는 번호, 범위 밖, 다른 조리 방식, 단계 번호 없음", () => {
    const one = (s: Step) => settleValues([s], fry);
    expect(one(ok)).toEqual({ steps: [ok], dropped: [] });
    for (const [bad, why] of [[{ ...ok, basis: [] }, "적지 않음"], [{ ...ok, basis: ["미군 Z99999-1"] }, "없는 근거"], [{ ...ok, basis: ["미군 L15500"] }, "없는 근거"], [{ ...ok, action: "볶는다" }, "방식이 다름"]] as [Step, string][]) {
      const got = one(bad);
      expect(got.dropped[0]).toContain(why);
      expect(got.steps[0]).toMatchObject({ tempC: 0, minMinutes: 0, maxMinutes: 0, basis: [] });
    }
    const far = one({ ...ok, maxMinutes: 90 });
    expect(far.steps[0]).toMatchObject({ tempC: 170, maxMinutes: 0, basis: ["규칙71"] });
    // 온도는 3단계, 시간은 주1에 있는 카드
    expect(one({ ...ok, tempC: 163, minMinutes: 10, maxMinutes: 15, basis: ["미군 L15500-3", "미군 L15500-주1"] }).dropped).toEqual([]);
    expect(stepText(one({ ...ok, basis: [] }).steps[0])).toContain("근거 없음, 영양사 확인");
    expect(stepText(st("나누어 튀긴다", { tempC: 170, minMinutes: 4, maxMinutes: 7, basis: ["규칙71"] }))).toBe("나누어 튀긴다. [조리 온도 170°C · 4~7분 · 근거: 규칙71 · 시험 조리 전 이론값]");
  });
  it("자료의 고기가 우리 고기와 다르거나 물 비율이 크게 다르면 어디가 다른지 적는다", () => {
    const mala = find("로제 마라샹궈", ["마라"]);
    const pork = "돼지고기,등심";
    const v = valueIssues([st("볶는다", { minMinutes: 1.5, maxMinutes: 1.5, basis: ["미군 L00600-5"] }, [pork])], mala, [{ name: pork, grams: 80 }]);
    expect(v.fail).toEqual([]);
    expect(v.note).toEqual(["1단계 시간은 소고기 자료(미군 L00600-5)의 값. 우리 재료는 돼지고기"]);
    const stew = find("간장찜닭", ["닭"]);
    expect(valueIssues([st("물을 붓고 끓인다", { waterG: 100, minMinutes: 8, maxMinutes: 10, basis: ["미군 L07800-7"] }, [CH])], stew, table).note[0]).toContain("물이 고기의 1배");
  });
  it("꼭 맞는 카드가 없는 음식은 국내 급식 순서와 재료별 단계로 채운다", () => {
    const m = find("로제 마라샹궈", ["마라"]);
    expect(m.map((x) => x.id)).toEqual(expect.arrayContaining(["급식 1", "미군 Q01500"]));
    expect(cite(m, "급식 1-6")?.text).toContain("양배추");
    expect(cite(m, "미군 Q01500-3")?.text).toContain("25 portion batches");
  });
  it("숫자를 다시 확인하지 못한 카드는 쓰지 않는다", () => {
    expect(book.army.every((c) => c.checked)).toBe(true);
    expect(book.army.length).toBeGreaterThan(1400);
  });
  it("71번 실행의 문제 4가지를 잡는다: 다른 재료의 시간, 덜 익는 감자, 넓은 범위, 우유와 소고기", () => {
    const stew = find("간장찜닭", ["닭", "감자", "당면"]);
    expect(stew.map((m) => m.id)).toEqual(expect.arrayContaining(["한식 8"]));
    // 당면을 불리는 1시간은 삶는 시간으로 읽지 않는다
    expect(minutesIn(cite(stew, "한식 8-1")!.text)).toEqual([5, 8]);
    const potato = stew.flatMap((m) => Object.entries(m.parts ?? {}).map(([n, t]) => ({ id: `${m.id}-${n}`, t }))).find((x) => /potatoes[^]*tender/i.test(x.t))!;
    const boil = (names: string[], lo: number, hi: number, basis: string[]) => st("끓인다", { minMinutes: lo, maxMinutes: hi, basis }, names);
    const bad = valueIssues([boil(["감자"], 10, 10, [potato.id]), boil(["감자", "양반당면, 동원", "표고버섯,참나무"], 8, 10, ["미군 L07800-7"])], stew, table);
    expect(bad.fail.join()).toContain("당면이(가) 없음. 한식 8-1");
    expect(bad.fail.join()).toContain("감자 익히는 시간의 합이 18분부터라");
    expect(bad.note.join()).toContain("버섯의 근거가 아님");
    expect(valueIssues([boil(["감자"], 20, 20, [potato.id]), st("삶는다", { minMinutes: 5, maxMinutes: 8, basis: ["한식 8-1"] }, ["양반당면, 동원"])], stew, table).fail).toEqual([]);

    const mala = find("로제 마라샹궈", ["쇠고기", "마라"]);
    expect(mala.map((m) => m.id)).toEqual(expect.arrayContaining(["규칙05", "규칙08", "규칙100"]));
    const BEEF = "수입쇠고기,등심(불고기감)";
    const fry2 = (names: string[], lo: number, hi: number) => st("나중에 나누어 볶는다", { minMinutes: lo, maxMinutes: hi, basis: ["규칙06", "미군 Q01500-3"] }, names);
    const v = valueIssues([fry2([BEEF], 1.5, 1.5), fry2([BEEF, "양배추"], 1, 5), st("졸인다", {}, [BEEF, "우유,서울1L", "토마토"])], mala, table);
    expect(v.fail.join()).toContain("2단계 시간 1~5분은 범위가 너무 넓음");
    expect(v.fail.join()).toContain('3단계 우유가 든 것을 "졸인다"');
    expect(v.note.join()).toContain("더 볶음 (규칙08");
    expect(v.note.join()).toContain("규칙100");
    expect(valueIssues([fry2(["양배추"], 5, 5), st("끓기 직전까지만 저으며 데운다", {}, ["우유,서울1L"])], mala, table).fail).toEqual([]);
    // 생닭 튀김 3~7.5분은 한 자료의 조각 크기 차이라 그대로 둔다
    expect(valueIssues([{ ...ok, minMinutes: 3, maxMinutes: 7.5 }], fry, table).fail).toEqual([]);
  });
  it("한 번에 조리할 양을 기구 크기마다 계산하고, 앞 단계에서 만든 것도 무게에 넣는다", () => {
    const rice = COOKING_ACTIONS.find((a) => a.startsWith("씻어 30분"))!;
    const plan = batchPlan([st("밑간한다", { makes: "밑간한 고기" }, [CH]), { ...ok, regular: ["식용유, 대두유, 동원"], uses: ["밑간한 고기"] }, st(rice, { waterG: 101 }, [RICE_NAME]), st("볶는다", {}, [CH])], table);
    expect(plan[0]).toContain("모두 10 kg → 기름 18 L면 5 kg씩 2번 / 기름 36 L면 10 kg씩 1번");
    expect(plan[1]).toContain("쌀 9 kg → 취반기 2단");
    expect(plan[2]).toContain("2~4번에 나눔 (한 번에 2.5~5 kg");
    const ours = batchPlan([ok, st("볶는다", {}, [CH])], table, 100, { fryerOilL: 18, stirFryKg: 4 });
    expect(ours[0]).toContain("모두 10 kg → 기름 18 L면 5 kg씩 2번.");
    expect(ours[1]).toContain("4 kg씩 3번 (급식소가 적어 준 1회 양)");
  });
  it("굴과 떡볶이떡은 검색으로 찾은 근거를 주고, 굴소스만 쓴 음식에는 굴 근거를 주지 않는다", () => {
    const oyster = find("굴짬뽕", ["굴"]);
    const boil = st("물을 붓고 끓인다", { waterG: 300, minMinutes: 3, maxMinutes: 3, basis: ["규칙126"] }, ["굴,깐것,양식산"]);
    expect(settleValues([boil], oyster).dropped).toEqual([]);
    // 미국 중심온도나 어긋나는 튀김 10분이 범위에 섞여 들어가지 않는다
    expect(minutesIn(cite(oyster, "규칙126")!.text)).toEqual([3, 3]);
    expect(celsiusIn(cite(oyster, "규칙126")!.text)).toEqual([191]);
    expect(celsiusIn(cite(fry, "규칙71")!.text)).toEqual([170, 170, 170]);
    expect(minutesIn(cite(find("제육덮밥", ["돼지"]), "규칙16")!.text)).toEqual([]);
    const tteok = find("마라 떡볶이", ["떡볶이"]);
    expect(settleValues([st("끓인다", { minMinutes: 3, maxMinutes: 3, basis: ["규칙127"] }, ["떡볶이떡"])], tteok).dropped).toEqual([]);
    expect(settleValues([st("끓인다", { minMinutes: 10, maxMinutes: 10, basis: ["규칙127"] }, ["떡볶이떡"])], tteok).dropped).toHaveLength(1);
    expect(find("소고기볶음", ["굴소스"]).map((m) => m.id)).not.toContain("규칙126");
  });
  it("씻지 않은 채소와 너무 적은 양을 잡는다", () => {
    const needs = (n: string) => needsWash(cat, n);
    expect(unwashed([st("씻는다", {}, ["대파"])], ["대파", "피양파", "토마토케첩,오뚜기(식당용)", "막김치,배추김치", "감자전분,(100%)녹말가루", "닭가슴살"], needs)).toEqual(["피양파"]);
    const low = lowAmount(cat, "닭가슴살", "볶음")!;
    expect(low.n).toBeGreaterThanOrEqual(10);
    const tiny = { ...base, regular: base.regular.map((l) => (l.name === "닭가슴살" ? { ...l, grams: 1 } : l)) };
    expect(statusOf(tiny, "grams-low")).toBe("확인 필요");
    expect(statusOf(base, "grams-low")).toBe("통과");
  });
});
