// 클로드를 부르지 않고 흐름만 확인하는 가짜 (MOCK_LLM=1, 시험용). 여기 음식·출처는 지어낸 것이며 결과로 쓰지 않는다.
import type { RefRecipe } from "./catalog.ts";
import type { SearchHit } from "./check.ts";
import type { RecipeDraft, SpecialLLM, TrendFood, Usage } from "./agent.ts";

export const MOCK_HITS: SearchHit[] = [
  { url: "https://news.example.co.kr/a/1", title: "모의 기사 1", pageAge: "2 weeks ago" },
  { url: "https://blog.example.com/b/2", title: "모의 글 2", pageAge: "1 month ago" },
  { url: "https://mag.example.net/c/3", title: "모의 글 3", pageAge: null },
];

export const MOCK_FOODS: TrendFood[] = ["모의 닭볶음", "모의 고추장덮밥", "모의 매운닭"].map((name) => ({
  name,
  reason: "모의 실행용 문장",
  keywords: ["닭", "고추장"],
  sources: [
    { url: MOCK_HITS[0].url, title: MOCK_HITS[0].title },
    { url: MOCK_HITS[1].url, title: MOCK_HITS[1].title },
  ],
}));

/** 검사를 통과하도록 쓴 초안 (당 양념은 비슷한 급식 레시피에서 쓰는 양 안: 고추장 10 g, 설탕 2 g) */
export const GOOD_DRAFT: RecipeDraft = {
  dishName: "모의 닭볶음",
  baseRecipe: "",
  cookType: "볶음",
  regular: [
    { name: "닭가슴살", grams: 80 },
    { name: "실속고추장,삼원", grams: 10 },
    { name: "백설탕", grams: 2 },
  ],
  lowSugar: [
    { name: "닭가슴살", grams: 80 },
    { name: "해찬들 저당 고추장 500g", grams: 10 },
    { name: "백설 알룰로스 700g (액상)", grams: 2 },
  ],
  steps: ["닭가슴살을 썬다.", "대형 팬에 양념과 함께 볶는다."],
  equipment: ["대형 팬"],
  note: "모의 실행용",
};

/** 설탕을 그대로 둔 초안 (CJ 교체 검사에서 불통과) */
export const BAD_DRAFT: RecipeDraft = { ...GOOD_DRAFT, lowSugar: [GOOD_DRAFT.lowSugar[0], GOOD_DRAFT.lowSugar[1], { name: "백설탕", grams: 2 }] };

/** 첫 음식은 처음에 틀리게 쓰고, 다시 쓰라고 하면 고친다 */
export function mockSpecial(): SpecialLLM & { writes: number } {
  const u: Usage = { calls: 0, inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, webSearches: 0 };
  return {
    model: "mock",
    writes: 0,
    async searchTrends() {
      u.calls += 1;
      return { foods: MOCK_FOODS, hits: MOCK_HITS, queries: ["모의 검색어"] };
    },
    async writeRecipe(food: TrendFood, refs: RefRecipe[], _catalog: string, _limits: string, redo) {
      u.calls += 1;
      this.writes += 1;
      // 바탕 레시피는 코드가 준 비슷한 레시피의 첫 건으로 한다
      const based = (d: RecipeDraft): RecipeDraft => ({ ...d, baseRecipe: refs[0]?.name ?? "" });
      const draft = based(food.name === MOCK_FOODS[0].name && !redo ? BAD_DRAFT : GOOD_DRAFT);
      // 셋째 음식: 다시 쓰면서 일반 레시피의 설탕을 늘린다 (막혀야 한다)
      if (food.name === MOCK_FOODS[2].name) {
        const sugar = redo ? 20 : 2;
        return { ...based(BAD_DRAFT), dishName: food.name, regular: [BAD_DRAFT.regular[0], BAD_DRAFT.regular[1], { name: "백설탕", grams: sugar }], lowSugar: redo ? GOOD_DRAFT.lowSugar : BAD_DRAFT.lowSugar };
      }
      return { ...draft, dishName: food.name };
    },
    usage: () => ({ ...u }),
  };
}
