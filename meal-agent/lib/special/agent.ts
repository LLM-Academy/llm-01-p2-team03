// 특식 레시피 에이전트 (2026-12-15).
// 2026-12-15 보완: 바탕 급식 레시피·조리 유형을 고르게 하고, 일반 레시피의 당 양념 상한을 알려 준다. 검색 응답 읽기를 따로 떼어 시험한다.
// 흐름: ①클로드가 웹 검색으로 요즘 유행 음식 3건을 찾는다(출처 포함) → ②코드가 급식 레시피에서 비슷한 것을 찾는다
//       → ③클로드가 일반·저당 레시피를 재료 + 1인 g 으로 쓴다 → ④코드가 계산·검사한다 → ⑤불통과면 문제점을 알려 1회 다시 쓴다.
// 숫자(당류·나트륨·단가)는 모두 check.ts 가 계산한다. 클로드가 쓴 숫자는 재료 g 뿐이다.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { catalogText, findSimilar, seasoningG, type Catalog, type RefRecipe } from "./catalog.ts";
import { findMethods, loadMethods, methodsText, type Method } from "./methods.ts";
import { findSkeletons, framesText, loadFrames, type FrameBook } from "./frames.ts";
import { type Kitchen, batchPlan, settleValues, isOil, COOKING_ACTIONS, HEATS, MIXTURES, TOOLS, DONE_SIGNS, WATER_HOW, stepText, type Step } from "./steps.ts";
import { checkCandidate, redoChanges, type Candidate, type CheckResult, type SearchHit, type Source } from "./check.ts";

export interface TrendFood {
  name: string;
  reason: string;
  /** 비슷한 급식 레시피를 찾을 때 쓰는 핵심 재료 낱말 */
  keywords: string[];
  /** 검색 결과에 나온 유행 특징 (맛·재료·모양). 못 찾았으면 빈 글 */
  feature?: string;
  sources: Source[];
}

export interface Usage {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  webSearches: number;
}

export interface RecipeDraft {
  dishName: string;
  baseRecipe: string;
  cookType: string;
  regular: { name: string; grams: number }[];
  lowSugar: { name: string; grams: number }[];
  stepTargets?: Step[];
  stepAmounts?: { regular: { name: string; grams: number }[]; lowSugar: { name: string; grams: number }[] }[];
  steps: string[];
  equipment: string[];
  featureItems?: string[];
  /** 순서와 시간을 따른 실제 레시피의 번호. 둘째는 소스나 얹는 음식처럼 다른 부분일 때만 */
  skeletons?: string[];
  note: string;
  /** 클로드가 낸 출력 형식 그대로. 다시 쓰라고 할 때 이전 레시피로 보낸다 */
  raw?: unknown;
}

/** 스스로 검토한 결과 한 줄. 질문은 모든 음식에 같다 (data/cook_frames.json) */
export interface Finding {
  question: string;
  ok: boolean;
  problem: string;
  fixed: boolean;
}

/** 클로드가 맡는 두 가지 일. 시험에서는 가짜로 바꿔 끼운다 */
export interface SpecialLLM {
  model: string;
  searchTrends(today: Date): Promise<{ foods: TrendFood[]; hits: SearchHit[]; queries: string[]; raw?: { text: string; stops: string[] } }>;
  writeRecipe(food: TrendFood, refs: RefRecipe[], catalog: string, limits: string, redo?: { previous: RecipeDraft; problems: string[] }): Promise<RecipeDraft>;
  /** 쓴 레시피를 처음부터 다시 읽고 같은 질문으로 검토해 고친다 (74번). 없으면 예전처럼 불통과만 다시 쓴다 */
  reviewRecipe?(food: TrendFood, refs: RefRecipe[], catalog: string, limits: string, previous: RecipeDraft, problems: string[]): Promise<{ draft: RecipeDraft; findings: Finding[] }>;
  usage(): Usage;
}

const FoodsSchema = z.object({
  foods: z
    .array(
      z.object({
        name: z.string(),
        reason: z.string(),
        keywords: z.array(z.string()),
        feature: z.string().default(""),
        sources: z.array(z.object({ url: z.string(), title: z.string() })),
      }),
    )
    .min(1),
});

const LineSchema = z.object({ name: z.string().describe("재료 표의 이름을 글자 그대로"), grams: z.number().describe("1인분 g") });
const recipeNotes = [
  "알레르기 표시를 확인한다.",
  "배식 전에 보온·보냉 상태를 확인한다.",
  "조리 기구의 용량과 작업 순서를 확인한다.",
] as const;
export const recipeSchema = (cookTypes: string[]) => z.object({
  dishName: z.string().describe("급식 메뉴판에 쓸 음식 이름"),
  baseRecipe: z.string().describe("바탕으로 삼은 급식 레시피 이름. 함께 준 비슷한 급식 레시피 중 1건의 이름을 글자 그대로"),
  cookType: z.enum(cookTypes as [string, ...string[]]).describe("이 음식의 조리 유형"),
  skeletons: z.array(z.string()).min(1).describe("순서와 시간을 따를 실제 레시피의 번호 1개 (예: 농정원 591, 정밀 25, 한식 2, 미군 L07800). 소스나 얹는 음식처럼 다른 부분에 다른 레시피를 따를 때만 1개 더. 규칙 번호는 적지 않는다"),
  regular: z.array(LineSchema).describe("일반 레시피. CJ 저당 제품을 쓰지 않는다"),
  lowSugar: z.array(LineSchema).describe("저당 레시피. 일반 레시피에서 당 양념만 CJ 저당 제품으로 바꾼 것"),
  featureItems: z.array(z.string()).describe("유행 특징을 나타내는 재료의 재료표 이름. 일반 레시피에 넣은 것만. 특징이 없으면 빈 배열"),
  stepAmounts: z.array(z.object({ regular: z.array(LineSchema), lowSugar: z.array(LineSchema) })).describe("조리 순서와 같은 길이. 각 단계에서 새로 꺼내 쓰는 1인분 재료와 양을 두 판별로 적는다. 이미 계량한 재료를 다시 손질하거나 익히면 중복 계량하지 않는다. 새 재료가 없으면 빈 배열. 각 재료의 단계별 합계는 재료표와 같아야 한다."),
  steps: z.array(z.object({
    regular: z.array(z.string()).describe("일반판에서 이 단계에 다루는 재료의 재료표 이름. 이미 계량한 것도 포함. uses로 부른 것의 속 재료는 다시 적지 않는다"),
    lowSugar: z.array(z.string()).describe("저당판에서 이 단계에 다루는 재료의 재료표 이름"),
    uses: z.array(z.enum(MIXTURES)).describe("앞 단계의 makes로 만든 것 중 이 단계에서 쓰는 것. 없으면 빈 배열"),
    action: z.enum(COOKING_ACTIONS),
    tool: z.enum(TOOLS).describe("이 단계에 쓰는 기구"),
    heat: z.enum(HEATS).describe("불 세기. 불을 쓰지 않거나 정할 필요가 없으면 해당 없음"),
    makes: z.enum(["없음", ...MIXTURES]).describe("이 단계에서 만들어 뒤 단계에서 이름으로 부를 것. 없으면 없음"),
    waterG: z.number().describe("이 단계에 붓는 물의 1인분 g. 밥물, 육수로 쓸 물, 면 삶는 물, 반죽 물. 쓰지 않거나 근거가 없으면 0"),
    tempC: z.number().describe("기름·팬·오븐의 조리 온도(°C). 중심온도가 아니다. 해당하지 않거나 근거가 없으면 0"),
    minMinutes: z.number().describe("조리 시간의 짧은 쪽(분). 근거가 없으면 0"),
    maxMinutes: z.number().describe("조리 시간의 긴 쪽(분). 하나뿐이면 minMinutes와 같게. 근거가 없으면 0"),
    doneWhen: z.enum(DONE_SIGNS).describe("이 단계를 끝낼 때의 상태. 익히는 단계에는 반드시 고른다. 익히지 않는 단계는 없음"),
    waterHow: z.enum(WATER_HOW).describe("물이나 육수를 넣는데 waterG의 근거가 없을 때 물의 정도. 반죽과 소스의 물도 적는다. 물을 쓰지 않거나 waterG를 적었으면 없음"),
    basis: z.array(z.string()).describe("물·온도·시간의 근거가 된 '조리법 참고 자료'의 대괄호 안 번호를 글자 그대로. 카드는 단계 번호까지 (예: 미군 L02200-3, 한식 2-2, 규칙95). 숫자를 모두 0으로 두면 빈 배열"),
  })).describe("같은 동작의 재료를 묶고 동작이 바뀌면 단계를 나눈다."),
  equipment: z.array(z.string()).describe("쓰는 조리 기구"),
  note: z.array(z.enum(recipeNotes)).describe("영양사가 확인할 안내만 고른다. 해당 사항이 없으면 빈 배열."),
});

const SEARCH_SYSTEM = `너는 대전 지역 위탁급식 구내식당 영양사를 돕는 조사 담당이다.
웹 검색으로 요즘 한국에서 유행하는 음식을 찾아, 구내식당 점심 특식으로 낼 만한 것 3가지를 고른다.

규칙
- 최근 3개월 안에 나온 글·기사에서 확인되는 유행만 고른다.
- 음식마다 서로 다른 사이트의 출처를 2개 이상 붙인다. 출처 링크는 검색 결과에 나온 주소를 글자 그대로 쓴다. 기억으로 주소를 만들지 않는다.
- 검색은 5번만 할 수 있다. 6번째부터는 실패하므로 검색어를 나눠 쓴다: 전체 유행 1~2번, 외식·편의점 신메뉴나 식사 메뉴 유행 2~3번. 같은 뜻의 검색어를 되풀이하지 않는다.
- 단체급식 주방(솥, 대형 팬, 오븐, 튀김기)에서 수백 인분을 만들 수 있는 음식만 고른다. 유행하는 모양 그대로가 아니어도, 급식에서 만들 수 있는 형태로 바꿔 낼 수 있으면 된다. 음료·주류는 뺀다.
- 후식(찹쌀떡, 케이크, 머랭, 쿠키, 빙수 같은 것)은 당분간 고르지 않는다. 밥·면·반찬처럼 점심 식사로 먹는 음식만 고른다. 떡볶이처럼 식사로 먹는 떡 요리는 된다.
- 규칙을 채운 음식이 3가지가 안 되면 채운 것만 쓴다. 채우려고 지어내지 않는다.
- 설탕·물엿·고추장·굴소스·불고기양념·갈비양념·칠리소스·드레싱 같은 당이 든 양념을 쓰는(또는 급식용으로 바꿀 때 쓰게 되는) 음식을 고른다. 이 양념을 저당 제품으로 바꾼 레시피를 만들 것이기 때문이다.
- 방송 프로그램 이름은 쓰지 않는다. 건강 효과(혈당, 체중 등)는 쓰지 않는다.
- keywords 에는 그 음식의 주재료와 핵심 양념을 한국어 낱말로 3~6개 쓴다 (예: 닭, 고추장, 떡).
- feature 에는 그 음식이 유행하는 모습의 특징(맛, 들어가는 재료, 모양)을 짧게 쓴다 (예: 땅콩을 뿌린 매콤한 맛). 검색 결과에 나온 내용만 쓰고, 나오지 않으면 빈 글("")로 둔다. 지어내지 않는다. 음식 이름을 되풀이한 말(제육덮밥에 "덮밥 형태의 제육")은 특징이 아니므로 쓰지 않는다. 상표와 회사 이름은 쓰지 않는다.

마지막에 아래 형식의 JSON 을 \`\`\`json 코드 블록 하나로 쓴다. 그 뒤에는 아무것도 쓰지 않는다.
{"foods":[{"name":"음식 이름","reason":"유행이라고 본 이유 한두 문장","keywords":["주재료"],"feature":"검색 결과에 나온 특징","sources":[{"url":"검색 결과의 주소","title":"글 제목"}]}]}`;

const RECIPE_SYSTEM = `너는 대전 지역 위탁급식 구내식당의 조리 담당이다. 유행 음식 하나를 구내식당 점심 특식 레시피로 쓴다.
같은 음식을 두 가지로 쓴다: 일반 레시피, 그리고 일반 레시피에서 당 양념만 CJ 저당 제품으로 바꾼 저당 레시피.

규칙
- 재료는 아래 "재료 표"에 있는 이름만 글자 그대로 쓴다. 표에 없는 재료는 쓸 수 없다. 꼭 맞는 재료가 없으면 표에서 가장 가까운 것을 고른다.
- grams 는 1인분 g 이다. 재료마다 표의 "1인 g 상한"을 넘지 않는다. 한 재료는 한 번만 쓴다.
- 일반 레시피에는 CJ 저당 제품을 쓰지 않는다. "바꿀 CJ 제품" 칸이 채워진 당 양념을 1가지 이상 쓴다.
- 저당 레시피는 일반 레시피와 재료·양이 같되, "바꿀 CJ 제품" 칸이 채워진 재료를 모두 그 CJ 제품으로 바꾼다. 알룰로스 제품은 바꾸는 당 양념의 무게를 더한 값과 똑같은 g으로 쓴다(예: 설탕 4g과 물엿 3g을 바꾸면 알룰로스 제품 7g). 다른 CJ 제품은 바꾼 뒤 양을 맛이 맞게 정한다. 그 밖의 재료는 종류와 양을 그대로 둔다.
- 함께 주는 "비슷한 급식 레시피" 중 조리 방식이 가장 가까운 1건을 바탕으로 고르고(baseRecipe 에 그 이름을 글자 그대로), 그 레시피의 조리 방식·재료 구성·1인 g 을 따라 급식에서 실제로 쓰는 양에 맞춘다. 바탕 레시피 없이 새로 쓰지 않는다.
- "유행 특징"이 있으면 그 특징을 나타내는 재료를 재료 표에서 1가지 이상 골라 두 레시피에 같은 양으로 넣고 featureItems 에 적는다. 주재료(제육의 돼지고기 같은 것)는 특징 재료가 아니다. 특징과 맞는 재료만 고르고, 맞는 것이 없으면 빈 배열로 둔다. 바탕 레시피를 재료와 양까지 그대로 옮기지 않는다.
- 특징 재료는 저당 레시피에도 남는 것(땅콩, 고추, 치즈, 채소 등)을 먼저 고른다. 특징이 엿이나 조청뿐이면 조청을 쓰되 저당 레시피에서는 규칙대로 CJ 제품으로 바꾼다. 꿀은 바꿀 CJ 제품이 없으므로 특징 재료로 쓰지 않는다.
- 음식 이름에 상표와 회사 이름을 쓰지 않는다.
- 볶거나 튀기거나 부치는 음식은 재료에 기름을 넣는다. 바탕 레시피에 기름이 적혀 있지 않아도 넣고, 양은 함께 주는 "기름 양"을 따른다.
- 일반 레시피의 당 양념 양은 급식에서 실제로 쓰는 양을 넘지 않는다. 함께 주는 "당 양념 상한"을 넘으면 코드 검사에서 불통과다. 당류 감소율을 키우려고 일반 레시피를 달게 쓰지 않는다.
- 조리 순서(steps)는 정해진 동작·기구·불 세기에서 고른다. 아래에서 "쓴다"고 한 내용은 알맞은 동작의 단계를 넣는다는 뜻이다.
- 재료는 처음 다루는 단계에서 계량한다. 씻거나 썰 때 처음 다루면 그 단계의 stepAmounts에 적는다. 계량한 재료는 그 단계의 재료 칸에도 적는다. 여러 단계에 나눠 쓰는 재료는 쓸 때마다 그만큼만 계량한다.
- 위생·보온·보냉 단계는 재료 칸을 비워도 되고 계량하지 않는다. 그 밖의 단계는 재료나 uses가 하나 이상 있어야 한다.
- 양념장·소스·반죽처럼 만들어 두고 뒤에서 쓰는 것은 makes로 이름을 붙이고, 뒤 단계에서는 uses로 부른다. 만들기 전에 부르지 않고, 서로 다른 것에 같은 이름을 붙이지 않는다. 이름은 내용에 맞게 고른다(달걀 부침은 "부친 달걀", 고기와 채소를 함께 볶은 것은 "볶은 고기와 채소").
- 한 솥이나 팬에서 이어서 끓이거나 졸이거나 버무릴 때도 앞에서 만든 것을 uses로 부르고, 나온 것을 다시 makes로 적는다(예: "끓이는 찜·국물"을 uses와 makes에 모두 적는다).
- 마지막 "배식한다" 단계에는 uses로 "완성한 음식"과 따로 내는 양념장을 부른다. 재료표의 모든 재료가 여기까지 이어져야 한다. 덮밥은 "지은 밥"과 덮을 음식을 부르는 "얹는다" 단계를 넣는다.
- 물은 재료표에 없으므로 재료로 적지 않고, 물을 쓰는 동작(물을 붓고 끓인다, 물에 푼다 등)을 고른다.
- 고기를 볶을 때는 "볶는다"가 아니라 나누어 볶는 동작을 고르고, 배식 앞에는 2시간 안에 배식을 마친다는 단계를 항상 넣는다.
- 고기·달걀·조개류는 익히는 단계 뒤에 중심온도 확인 단계를 따로 넣는다. 고기 종류가 다르면 모두 확인 단계의 재료 칸에 적는다.
- 각 단계는 stepAmounts의 재료 또는 앞서 준비한 재료만 사용한다. 재료를 넣거나 양을 조정하는 지시는 조리 단계와 계량으로 표현한다. note는 정해진 확인 안내에서만 고른다. 일반·저당의 계량은 코드가 단계 앞에 표시한다.
- 조리 순서는 단체급식 대량조리 기준으로 쓴다 (솥, 대형 팬, 오븐, 튀김기). 한 접시씩 만드는 방법은 쓰지 않는다.
- 숫자 계산과 판정은 코드가 한다. 당류·열량 같은 영양 숫자를 쓰지 않는다.
- 혈당, 체중, 질병 같은 건강 효과를 쓰지 않는다. 방송 프로그램 이름을 쓰지 않는다.
- 조리 순서와 note에 알룰로스의 색·갈변·타는 정도·농도·윤기가 설탕이나 물엿과 어떻게 다른지 쓰지 않는다. 볶음과 소스에서 확인된 근거가 없다.

조리 순서를 짜는 법 (모든 음식에 같다)
- 먼저 아래 "조리 유형별 틀"에서 이 음식이 드는 유형을 찾아 순서·익은 상태·물과 농도·흔한 실패를 따른다. 강정이나 덮밥처럼 두 유형이 섞이면 두 틀을 이어 쓴다.
- 함께 주는 "실제 레시피" 중 가장 비슷한 1건을 뼈대로 고르고(skeletons) 그 순서를 따른다. 소스나 얹는 음식처럼 다른 부분이면 1건을 더 고를 수 있다. 재료의 양은 뼈대가 아니라 급식 레시피를 따른다.
- 시간과 온도는 뼈대 레시피의 그 단계나 규칙 번호에 있는 값만 쓰고, basis에 단계 번호까지 적는다(예: 농정원 591-4, 미군 L02200-3, 규칙95). 여러 레시피의 시간을 이어 붙이지 않는다. 뼈대에 없는 시간은 0으로 둔다. 다른 레시피의 숫자는 코드가 지운다.
- 근거의 재료가 우리 것과 부위·크기·상태(뼈 있음, 덩어리, 냉동, 이미 익힘)나 조리 방식이 다르면 그 시간을 쓰지 않고 0으로 둔다.
- 익히는 단계마다 doneWhen에 끝낼 때의 상태를 고른다. 시간이 있어도 고른다. 큰 솥에서는 시간이 달라지므로 상태가 먼저다.
- 물이나 육수를 쓰는 단계(반죽, 소스, 조림, 국물, 삶기)에는 waterG나 waterHow 중 하나를 반드시 적는다. 근거 자료에서 고기와 물의 비율을 알 수 있으면 1인분 g으로 계산해 waterG에 적는다.
- 튀기는 단계에는 기름 온도를 반드시 적는다(뼈대나 규칙71·76). 쌀로 밥을 지을 때는 밥물을 규칙95에서 마른 쌀 g의 배수로 계산해 적는다. 스파게티면과 마카로니는 삶는 물을 규칙97에서 계산해 적는다.
- 자료에 맞는 값이 없으면 기억으로 숫자를 채우지 않는다.
- 시간은 한 번에 조리하는 시간이다. 인원수로 곱하지 않는다. 몇 번에 나눌지와 한 번에 넣을 kg은 쓰지 않는다.
- 위생 온도(중심온도 75°C·85°C, 보온 60°C)는 아래 위생 규칙만 따르고 tempC에 적지 않는다.
- 날채소는 썰기 전에 씻는 단계를 넣고, 씻는 채소를 모두 재료 칸에 적는다.

위생 (해당하는 재료가 있으면 조리 순서의 알맞은 단계에 쓴다. 근거: data/cooking_rules.json 규칙 22~24, 27, 35, 37, 38)
- 고기·다진 고기·달걀을 익히는 단계에는 가장 두꺼운 곳의 중심온도가 75°C 이상으로 1분 이상 유지됐는지 온도계로 확인한다고 쓴다.
- 굴·조개·홍합을 익히는 단계에는 중심온도 85°C 이상으로 1분 이상 익힌다고 쓴다. 짧게 익히라고만 쓰지 않는다.
- 조리한 뒤 바로 내지 않으면 따뜻한 음식은 60°C 이상, 찬 음식은 10°C 이하로 보관하고, 온도를 관리하지 않으면 조리 뒤 2시간 안에 배식을 마친다고 쓴다. 가열 온도 75°C를 보온 온도로 쓰지 않는다.
- 날로 내는 채소·과일은 식품용으로 허용된 살균제로 소독하고 충분히 헹군다고 쓴다.
- 생고기, 해산물, 채소는 따로 씻고 칼·도마도 따로 쓰며, 익힌 음식이 익히지 않은 재료와 닿지 않게 한다고 쓴다.

음식별 (해당하는 음식에만 조리 순서의 알맞은 단계에 쓴다. 근거: data/cooking_rules.json 규칙 02, 06, 09, 87, 94, 96, 118)
- 볶음은 한 번에 다 넣지 않고 여러 번에 나눠 볶는다고 쓴다. 채소를 찔 때도 나눠 찐다고 쓴다. 한 번에 몇 kg인지는 쓰지 않는다.
- 볶음 채소는 당근처럼 익는 데 오래 걸리는 것을 먼저 넣고, 양배추·호박·피망처럼 빨리 익는 것을 나중에 넣는다고 쓴다.
- 흰쌀로 밥을 지으면 쌀을 씻어 30분 이상 불린 뒤 물을 빼고, 밥물은 따로 재어 넣는다고 쓴다.
- 스파게티면과 마카로니는 펄펄 끓는 넉넉한 물에 나눠 넣고 저으며 삶는다고 쓴다. 스파게티면은 10분, 마카로니는 8분을 넘기지 않고, 조금 일찍 익힘을 확인한다고 쓴다. 다른 면에는 이 시간을 쓰지 않는다.
- 옥수수전분으로 소스 농도를 낼 때는 전분을 찬물에 풀어 끓는 소스에 저으며 넣고, 걸쭉해질 때까지 약하게 더 끓인다고 쓴다. 다른 전분에는 이 문장을 쓰지 않는다.`;

function refText(refs: RefRecipe[]): string {
  if (!refs.length) return "(비슷한 급식 레시피를 찾지 못함)";
  return refs.map((r) => `- ${r.name} (${r.typ}): ${Object.entries(r.grams).map(([n, g]) => `${n} ${g}g`).join(", ")}`).join("\n");
}

/** 검색 응답의 블록에서 검색어·검색 결과·글을 모은다 (실제 호출 없이 시험할 수 있게 떼어 둠) */
export function readSearchBlocks(content: readonly unknown[]): { hits: SearchHit[]; queries: string[]; text: string } {
  const hits: SearchHit[] = [];
  const queries: string[] = [];
  let text = "";
  for (const raw of content) {
    const b = raw as { type?: string; name?: string; input?: { query?: unknown }; content?: unknown; text?: string };
    if (b.type === "server_tool_use" && b.name === "web_search") {
      if (typeof b.input?.query === "string") queries.push(b.input.query);
    } else if (b.type === "web_search_tool_result" && Array.isArray(b.content)) {
      for (const r of b.content as { url: string; title: string; page_age?: string | null }[]) hits.push({ url: r.url, title: r.title, pageAge: r.page_age ?? null });
    } else if (b.type === "text" && typeof b.text === "string") text += b.text;
  }
  return { hits, queries, text };
}

/** 검색 응답 글의 마지막 JSON 블록에서 음식 목록을 읽는다. 읽지 못하면 이유를 던진다 */
export function parseFoods(text: string): TrendFood[] {
  const blocks = [...text.matchAll(/```json\s*([\s\S]*?)```/g)];
  const last = blocks[blocks.length - 1];
  if (!last) throw new Error("유행 음식 검색 응답에 JSON 블록이 없습니다.");
  let json: unknown;
  try {
    json = JSON.parse(last[1]);
  } catch {
    throw new Error("유행 음식 검색 응답의 JSON 을 읽지 못했습니다.");
  }
  const parsed = FoodsSchema.safeParse(json);
  if (!parsed.success) throw new Error(`유행 음식 검색 응답 형식이 맞지 않습니다: ${parsed.error.issues.map((i) => i.message).join(", ")}`);
  return parsed.data.foods;
}

/** 클로드에 알려 주는 당 양념 상한 글 (검사 기준과 같은 값: 비슷한 급식 레시피에서 쓴 최댓값) */
export function limitsText(cat: Catalog, refs: RefRecipe[]): string {
  const lines: string[] = [];
  for (const p of cat.cj) {
    let best = 0;
    for (const r of refs) best = Math.max(best, seasoningG(cat, r.grams, p));
    if (best > 0) lines.push(`- ${p.name} 로 바뀌는 당 양념(합계): 1인 ${best} g 까지`);
  }
  lines.push("- 위에 없는 당 양념은 고른 조리 유형의 급식 레시피에서 쓴 최댓값과 견준다. 급식에서 쓰는 보통 양으로 쓴다.");
  return lines.join("\n");
}

/** 클로드에 알려 주는 기름 양. 비슷한 급식 레시피에 있으면 그 값, 없으면 같은 조리 유형의 값 */
export function oilText(cat: Catalog, refs: RefRecipe[]): string {
  const oils = (rs: RefRecipe[]) => rs.map((r) => Object.entries(r.grams).reduce((s, [n, g]) => s + (isOil(n) ? g : 0), 0)).filter((g) => g > 0).sort((a, b) => a - b);
  const near = oils(refs);
  if (near.length) return `비슷한 급식 레시피 ${near.length}건에서 1인 ${near[0]}~${near[near.length - 1]} g`;
  const typ = refs[0]?.typ;
  const same = oils(cat.refs.filter((r) => r.typ === typ));
  return same.length ? `비슷한 급식 레시피에는 없음. 같은 조리 유형(${typ}) 급식 레시피 ${same.length}건의 가운데 값 1인 ${same[Math.floor(same.length / 2)]} g` : "자료 없음";
}

export class ClaudeSpecial implements SpecialLLM {
  model = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";
  private client = new Anthropic();
  private u: Usage = { calls: 0, inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, webSearches: 0 };
  /** 실행당 웹 검색 최대 횟수 (사용자 결정: 5회) */
  private maxSearches = 5;

  /** cookTypes: 급식 레시피에 있는 조리 유형. 클로드는 이 안에서만 고른다 */
  private cookTypes: string[];
  private frames: FrameBook;
  constructor(cookTypes: string[], frames = loadFrames()) {
    this.cookTypes = cookTypes;
    this.frames = frames;
  }

  usage(): Usage {
    return { ...this.u };
  }

  private count(usage: Anthropic.Beta.Messages.BetaUsage): void {
    this.u.calls += 1;
    this.u.inputTokens += usage.input_tokens;
    this.u.outputTokens += usage.output_tokens;
    this.u.cacheWriteTokens += usage.cache_creation_input_tokens ?? 0;
    this.u.cacheReadTokens += usage.cache_read_input_tokens ?? 0;
    this.u.webSearches += usage.server_tool_use?.web_search_requests ?? 0;
  }

  async searchTrends(today: Date): Promise<{ foods: TrendFood[]; hits: SearchHit[]; queries: string[]; raw: { text: string; stops: string[] } }> {
    const day = today.toISOString().slice(0, 10);
    const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [{ role: "user", content: `오늘은 ${day}이다. 요즘 유행하는 음식을 검색해 구내식당 점심 특식 후보 3가지를 골라 줘.` }];
    const hits: SearchHit[] = [];
    const queries: string[] = [];
    let text = "";
    const stops: string[] = [];
    // 서버 도구 실행이 길어지면 pause_turn 으로 멈춘다. 받은 응답을 그대로 붙여 이어 간다 (최대 3번)
    for (let i = 0; i < 4; i++) {
      const res = await this.client.beta.messages.create({
        model: this.model,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium" },
        system: SEARCH_SYSTEM,
        tools: [{ type: "web_search_20260318", name: "web_search", max_uses: this.maxSearches }],
        messages,
      });
      this.count(res.usage);
      stops.push(`${res.stop_reason} [${res.content.map((b) => b.type).join(",")}]`);
      const got = readSearchBlocks(res.content);
      hits.push(...got.hits);
      queries.push(...got.queries);
      text += got.text;
      if (res.stop_reason === "refusal") throw new Error(`Claude가 요청을 거절했습니다: ${res.stop_details?.explanation ?? ""}`);
      if (res.stop_reason === "max_tokens") throw new Error("유행 음식 검색 응답이 길이 제한에서 잘렸습니다.");
      if (res.stop_reason !== "pause_turn") break;
      messages.push({ role: "assistant", content: res.content as Anthropic.Beta.Messages.BetaContentBlockParam[] });
    }
    // 실패해도 원문·검색 결과·사용량을 남길 수 있게 오류에 실어 보낸다
    const fail = (msg: string) => Object.assign(new Error(msg), { raw: { text, hits, queries, stops }, usage: this.usage() });
    try {
      return { foods: parseFoods(text), hits, queries, raw: { text, stops } };
    } catch (e) {
      throw fail(e instanceof Error ? e.message : String(e));
    }
  }

  private ask(food: TrendFood, refs: RefRecipe[], limits: string): string {
    return `음식: ${food.name}\n고른 이유: ${food.reason}\n유행 특징: ${food.feature?.trim() || "확인 못 함"}\n\n비슷한 급식 레시피 (재료와 1인 g)\n${refText(refs)}\n\n당 양념 상한 (일반 레시피)\n${limits}`;
  }

  /** 정한 형식의 JSON 을 받는다. 잘리거나 거절돼도 사용량과 이유가 남는다 (73번에서 라이브러리가 먼저 오류를 내 남지 않았음) */
  private async structured<T extends z.ZodType>(schema: T, catalog: string, messages: Anthropic.Beta.Messages.BetaMessageParam[]): Promise<z.infer<T>> {
    const { type, schema: json } = betaZodOutputFormat(schema) as { type: "json_schema"; schema: Record<string, unknown> };
    const res = await this.client.beta.messages
      .stream({
        model: this.model,
        max_tokens: 30000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "high", format: { type, schema: json } },
        // 재료 표와 조리 틀은 호출마다 같으므로 캐시한다
        system: [{ type: "text", text: `${RECIPE_SYSTEM}\n\n조리 유형별 틀\n${framesText(this.frames)}\n\n재료 표\n${catalog}`, cache_control: { type: "ephemeral" } }],
        messages,
      })
      .finalMessage();
    this.count(res.usage);
    if (res.stop_reason === "refusal") throw new Error(`Claude가 요청을 거절했습니다: ${res.stop_details?.explanation ?? ""}`);
    if (res.stop_reason === "max_tokens") throw new Error(`레시피 응답이 길이 제한에서 잘렸습니다 (출력 ${res.usage.output_tokens}토큰).`);
    const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      throw new Error(`레시피 응답을 JSON 으로 읽지 못했습니다 (멈춘 이유: ${res.stop_reason}, 출력 ${res.usage.output_tokens}토큰).`);
    }
    const parsed = schema.safeParse(raw);
    if (!parsed.success) throw new Error(`레시피 응답이 정한 형식과 다릅니다: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")} ${i.message}`).join(" / ")}`);
    return parsed.data;
  }

  private toDraft(draft: z.infer<ReturnType<typeof recipeSchema>>): RecipeDraft {
    return { ...draft, note: [...new Set(draft.note)].join(" "), stepTargets: draft.steps, steps: draft.steps.map(stepText), raw: draft };
  }

  async writeRecipe(food: TrendFood, refs: RefRecipe[], catalog: string, limits: string, redo?: { previous: RecipeDraft; problems: string[] }): Promise<RecipeDraft> {
    const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [{ role: "user", content: this.ask(food, refs, limits) }];
    if (redo) {
      messages.push({ role: "assistant", content: JSON.stringify(redo.previous.raw ?? redo.previous) });
      messages.push({ role: "user", content: `코드 검사에서 아래 문제가 나왔다. 이 문제만 고쳐서 전체를 다시 써 줘.\n${redo.problems.map((p) => `- ${p}`).join("\n")}\n\n${KEEP}` });
    }
    return this.toDraft(await this.structured(recipeSchema(this.cookTypes), catalog, messages));
  }

  async reviewRecipe(food: TrendFood, refs: RefRecipe[], catalog: string, limits: string, previous: RecipeDraft, problems: string[]): Promise<{ draft: RecipeDraft; findings: Finding[] }> {
    const questions = this.frames.questions;
    const schema = z.object({
      review: z.array(z.object({
        question: z.enum(questions as [string, ...string[]]),
        ok: z.boolean().describe("문제가 없으면 true"),
        problem: z.string().describe("문제가 있으면 몇 단계의 무엇이 왜 문제인지 한 문장. 고칠 재료가 있으면 재료표 이름을 글자 그대로 쓴다. 없으면 빈 글"),
        fixed: z.boolean().describe("아래 recipe에서 고쳤으면 true. 자료가 없어 고치지 못했으면 false"),
      })).describe("질문마다 1줄 이상. 한 질문에 문제가 여럿이면 줄을 나눈다"),
      recipe: recipeSchema(this.cookTypes).describe("고친 레시피 전체"),
    });
    const content = `위 레시피는 다른 사람이 쓴 것이다. 너는 이 레시피를 받아 내일 100인분을 만들어야 하는 조리 책임자다. 적힌 대로만 했을 때 음식이 되는지 첫 단계부터 끝까지 머릿속으로 조리해 보고, 아래 질문에 하나씩 답한 뒤 고친 레시피 전체를 써 줘.
${questions.map((q) => `- ${q}`).join("\n")}

${problems.length ? `코드 검사에서 나온 문제 (반드시 고친다)\n${problems.map((p) => `- ${p}`).join("\n")}\n\n` : ""}고칠 때 지킬 것
- 문제가 없으면 고치지 않는다. 억지로 문제를 만들지 않는다.
- 조리 유형별 틀의 "흔한 실패"에 하나씩 견줘 본다.
- 재료의 종류와 양은 review의 problem에 그 재료 이름을 적은 것만 바꾼다. 바꾸면 두 레시피를 똑같이 바꾸고, 양은 비슷한 급식 레시피에서 쓰는 범위에 맞춘다.
- 새 시간이나 온도를 지어내지 않는다. 시간이 맞지 않으면 0으로 두고 doneWhen으로 적는다.
- problem에 근거 없는 숫자, 건강 효과, 알룰로스의 색·농도·윤기 차이를 쓰지 않는다.
- ${KEEP}`;
    const out = await this.structured(schema, catalog, [
      { role: "user", content: this.ask(food, refs, limits) },
      { role: "assistant", content: JSON.stringify(previous.raw ?? previous) },
      { role: "user", content },
    ]);
    return { draft: this.toDraft(out.recipe), findings: out.review };
  }
}

const KEEP = "일반 레시피의 당 양념 양을 늘려서 감소율을 맞추면 안 된다. 일반 레시피는 문제로 지적된 부분만 고친다. 지적되지 않은 재료는 종류와 양을 그대로 둔다(당 양념이 아닌 재료를 줄이거나 빼서 당류를 낮추면 불통과다). 조리 단계·계량·중심온도·배식·씻기·물·온도·시간 문제는 steps와 stepAmounts만 고치고 재료표는 그대로 둔다. 기름이 없다는 문제면 기름만 새로 넣는다. 당류가 충분히 줄지 않는 음식이면 그대로 두어도 된다(불통과로 기록된다).";

export interface CandidateResult {
  food: TrendFood;
  /** 코드가 찾아 클로드에 준 급식 레시피 이름 */
  refs: string[];
  /** 레시피 작성에 실패하면 null */
  candidate: Candidate | null;
  result: CheckResult | null;
  /** 다시 쓰기 전 결과 (다시 썼을 때만) */
  firstTry?: { candidate: Candidate; result: CheckResult };
  /** 스스로 검토한 결과 (74번) */
  findings?: Finding[];
  /** 검토한 레시피를 쓰지 않은 이유 */
  reviewDropped?: string;
  /** 고칠 문제가 있지만 다시 쓰지 않은 이유 */
  redoSkipped?: string;
  error?: string;
}

export interface RunResult {
  startedAt: string;
  seconds: number;
  model: string;
  /** 참고 자료로 쓴 급식 레시피 건수 */
  refCount: number;
  queries: string[];
  hits: SearchHit[];
  candidates: CandidateResult[];
  passed: number;
  /** 완료 기준(후보 3건, 1건 이상 통과)을 채웠는지 */
  meetsGoal: boolean;
  usage: Usage;
  /** 검색 응답 원문 (응답 읽기 시험에 쓴다) */
  raw?: { searchText: string; searchStops: string[] };
}

function toCandidate(food: TrendFood, d: RecipeDraft): Candidate {
  return { dishName: d.dishName, foodName: food.name, baseRecipe: d.baseRecipe, cookType: d.cookType, reason: food.reason, feature: food.feature, featureItems: d.featureItems, sources: food.sources, regular: d.regular, lowSugar: d.lowSugar, stepTargets: d.stepTargets, stepAmounts: d.stepAmounts, steps: d.steps.map((s, i) => { 
    const amounts = d.stepAmounts?.[i];
    if (!amounts) return s;
    const format = (rows: RecipeDraft["regular"]) => rows.map(r => r.name + " " + r.grams + "g").join(", ") || "없음";
    return amounts.regular.length || amounts.lowSugar.length ? `[1인 계량 · 일반 ${format(amounts.regular)} / 저당 ${format(amounts.lowSugar)}] ${s}` : s;
  }), equipment: d.equipment, note: d.note };
}

type Tried = { candidate: Candidate; result: CheckResult };
/** 다시 쓰거나 검토하면서 비교 기준(일반 레시피)을 바꿔 감소율을 맞추는 것을 막는다. 문제가 있으면 second 의 결과에 불통과를 더한다 */
function guardRedo(cat: Catalog, first: Tried, second: Tried, fixable: CheckResult["checks"], named: string[]): void {
  // 첫 실제 실행에서 일반 레시피 당류를 12.9 g → 14.9 g 로 늘린 사례가 나옴
  const before = first.result.regular.sugarG;
  const after = second.result.regular.sugarG;
  const fail = (id: string, label: string, detail: string) => {
    second.result.checks.push({ id, label, status: "불통과", detail });
    second.result.pass = false;
  };
  if (before !== null && after !== null && after > before + 0.05) fail("regular-fixed", "다시 쓸 때 일반 레시피 당류를 늘리지 않음", `일반 레시피 1인분 당류가 ${Math.round(before * 10) / 10} g → ${Math.round(after * 10) / 10} g 로 늘어남 (비교 기준을 바꿔 감소율을 맞춘 것으로 봄)`);
  // 당 양념이 아닌 재료를 바꿔 감소율을 맞추는 것도 막는다 (토마토페이스트 10 g → 4 g 으로 줄여 통과한 사례가 나옴).
  // 조리 단계 문제에 이름이 나왔다고 양을 바꿔도 되는 것은 아니다. 검토에서 이름을 적어 지적한 재료는 바꿔도 된다
  const said = [...fixable.filter((k) => !["step-amounts", "core-temp", "served", "oil", "wash", "cook-values"].includes(k.id)).map((k) => k.detail), ...named];
  const changed = redoChanges(cat, first.candidate.regular, second.candidate.regular, said, fixable.some((k) => k.id === "catalog"), fixable.some((k) => k.id === "oil"));
  if (changed.length) fail("redo-same", "다시 쓸 때 당 양념 외 재료를 바꾸지 않음", `일반 레시피에서 지적받지 않은 재료를 바꿈: ${changed.join(", ")}`);
}

/** 한 번 실행: 검색 → 후보 3건 레시피 → 검사 → 불통과만 1회 다시 쓰기 */
export async function runSpecial(llm: SpecialLLM, cat: Catalog, today = new Date(), book = loadMethods(), maxFoods = 3): Promise<RunResult> {
  const t0 = Date.now();
  const { foods, hits, queries, raw } = await llm.searchTrends(today);
  const table = catalogText(cat);
  const frames = llm.reviewRecipe ? loadFrames() : null;
  const makeOne = async (food: TrendFood): Promise<CandidateResult> => {
      const refs = findSimilar(cat, food.name, food.keywords);
      const out: CandidateResult = { food, refs: refs.map((r) => r.name), candidate: null, result: null };
      try {
        const methods: Method[] = frames ? findSkeletons(frames, book, food.name, food.keywords, refs) : findMethods(book, food.name, food.keywords, refs);
        const limits = `${limitsText(cat, refs)}\n\n기름 양\n${oilText(cat, refs)}\n\n${frames ? "실제 레시피 (뼈대로 고를 것. 순서·시간·온도만 보고 재료의 양은 쓰지 않는다)와 규칙" : "조리법 참고 자료 (물·온도·시간의 근거. 재료와 양을 정하는 데 쓰지 않는다)"}\n${methodsText(methods)}`;
        // 근거 없이 적은 숫자를 지운 뒤 검사한다
        const settle = (d: RecipeDraft): Candidate => {
          if (!d.stepTargets) return toCandidate(food, d);
          const { steps, dropped } = settleValues(d.stepTargets, methods, frames ? (d.skeletons ?? []).slice(0, 2) : undefined);
          return { ...toCandidate(food, { ...d, stepTargets: steps, steps: steps.map(stepText) }), methods, dropped, ...(frames ? { skeletons: (d.skeletons ?? []).slice(0, 2) } : {}) };
        };
        const draft = await llm.writeRecipe(food, refs, table, limits);
        out.candidate = settle(draft);
        out.result = checkCandidate(out.candidate, cat, hits, today, refs);
        // 레시피를 고쳐서 풀 수 있는 문제만 다시 쓴다 (출처 문제는 다시 써도 그대로다)
        const fixable = out.result.checks.filter((k) => k.status !== "통과" && k.status !== "확인 필요" && !["sources", "trend", "sodium", "price"].includes(k.id));
        if (llm.reviewRecipe) {
          // 코드 검사 문제와 조리 문제를 한 번에 고친다. 음식마다 호출은 최대 2회다
          const first = { candidate: out.candidate, result: out.result };
          out.firstTry = first;
          try {
            const { draft: draft2, findings } = await llm.reviewRecipe(food, refs, table, limits, draft, fixable.map((k) => `${k.label}: ${k.detail}`));
            out.findings = findings;
            out.candidate = settle(draft2);
            out.result = checkCandidate(out.candidate, cat, hits, today, refs);
            guardRedo(cat, first, { candidate: out.candidate, result: out.result }, fixable, findings.filter((f) => !f.ok).map((f) => f.problem));
            if (first.result.pass && !out.result.pass) {
              out.reviewDropped = `고친 레시피가 코드 검사에 걸려 첫 작성본을 씀 (${out.result.checks.filter((k) => k.status === "불통과").map((k) => `${k.label}: ${k.detail}`).join(" / ")})`;
              out.candidate = first.candidate;
              out.result = first.result;
              out.findings = findings.map((f) => ({ ...f, fixed: false }));
            }
          } catch (e) {
            out.reviewDropped = `검토 실패, 첫 작성본을 씀 (${e instanceof Error ? e.message : String(e)})`;
          }
          return out;
        }
        // 당류 감소율만 모자라면 다시 쓰지 않는다. 일반 레시피를 바꾸지 않고는 맞출 수 없어 요금만 든다 (실패노트 66번)
        if (fixable.length && fixable.every((k) => k.id === "sugar" && k.status === "불통과")) out.redoSkipped = "당류 감소율만 모자라 다시 쓰지 않음";
        else if (fixable.length) {
          out.firstTry = { candidate: out.candidate, result: out.result };
          const draft2 = await llm.writeRecipe(food, refs, table, limits, { previous: draft, problems: fixable.map((k) => `${k.label}: ${k.detail}`) });
          out.candidate = settle(draft2);
          out.result = checkCandidate(out.candidate, cat, hits, today, refs);
          guardRedo(cat, out.firstTry, { candidate: out.candidate, result: out.result }, fixable, []);
        }
      } catch (e) {
        out.error = e instanceof Error ? e.message : String(e);
      }
      return out;
  };
  // 첫 음식을 먼저 끝내 재료 표와 틀을 캐시에 올린 뒤 나머지를 함께 돌린다
  const list = foods.slice(0, maxFoods);
  const candidates = frames ? [await makeOne(list[0]), ...(await Promise.all(list.slice(1).map(makeOne)))] : await Promise.all(list.map(makeOne));
  const passed = candidates.filter((c) => c.result?.pass).length;
  return {
    startedAt: new Date(t0).toISOString(),
    seconds: Math.round((Date.now() - t0) / 1000),
    model: llm.model,
    refCount: cat.refCount,
    queries,
    hits,
    candidates,
    passed,
    meetsGoal: candidates.length >= 3 && passed >= 1,
    usage: llm.usage(),
    ...(raw ? { raw: { searchText: raw.text, searchStops: raw.stops } } : {}),
  };
}

/** 요금표 기준 추정 비용(달러). Sonnet 5.5: 입력 2, 출력 10, 캐시 쓰기 2.5, 캐시 읽기 0.1 달러/백만 토큰 + 웹 검색 1,000회당 10달러 */
export function estimateCostUsd(u: Usage): number {
  return (u.inputTokens * 2 + u.outputTokens * 10 + u.cacheWriteTokens * 2.5 + u.cacheReadTokens * 0.1) / 1e6 + u.webSearches * 0.01;
}

/** 통과에 "확인 필요" 건수를 붙여 적는다 (사용자 결정 2026-12-15) */
export function verdict(c: CandidateResult): string {
  if (c.error || !c.result) return "작성 실패";
  if (!c.result.pass) return "불통과";
  return c.result.needsReview ? `통과(확인 필요 ${c.result.needsReview}건)` : "통과";
}

const mark = (s: string) => (s === "통과" ? "✅" : s === "불통과" ? "❌" : s === "판정 불가" ? "⬜ 판정 불가" : "⚠️ 확인 필요");

/** 사람이 읽는 결과 문서 (화면 대신) */
export function toMarkdown(run: RunResult, kitchen: Kitchen = {}): string {
  const L: string[] = [];
  L.push(`# 특식 레시피 후보 (${run.startedAt.slice(0, 16).replace("T", " ")} UTC 실행)`, "");
  L.push(`- 모델: ${run.model} · 걸린 시간 ${run.seconds}초 · 웹 검색 ${run.usage.webSearches}회 · 호출 ${run.usage.calls}회`);
  L.push(`- 토큰: 입력 ${run.usage.inputTokens} · 출력 ${run.usage.outputTokens} · 캐시 쓰기 ${run.usage.cacheWriteTokens} · 캐시 읽기 ${run.usage.cacheReadTokens} → 요금표 기준 추정 ${estimateCostUsd(run.usage).toFixed(3)}달러`);
  L.push(`- 참고 자료: 일반 산업체 급식 레시피 ${run.refCount}건 중 음식마다 비슷한 것을 코드가 찾아 클로드에 줌 (학습이 아니라 찾아서 참고)`);
  L.push(`- 결과: 후보 ${run.candidates.length}건 중 ${run.passed}건 통과 → 완료 기준(3건 중 1건 이상 통과) ${run.meetsGoal ? "충족" : "미충족"}`);
  L.push(`- 검색어: ${run.queries.join(" / ") || "(기록 없음)"}`, "");
  run.candidates.forEach((c, i) => {
    L.push(`## ${i + 1}. ${c.candidate?.dishName ?? c.food.name} — ${verdict(c)}`, "");
    L.push(`- 최근 3개월 기사에 나온 음식: ${c.food.name}`, `- 고른 이유(클로드 작성): ${c.food.reason}`, `- 유행 특징(검색 결과를 보고 클로드가 작성): ${c.food.feature?.trim() || "확인 못 함"}`);
    for (const s of c.food.sources) L.push(`- 출처: [${s.title}](${s.url})`);
    L.push(`- 참고한 급식 레시피(코드가 찾음): ${c.refs.join(", ") || "없음"}`);
    if (c.error) {
      L.push(`- 오류: ${c.error}`, "");
      return;
    }
    const cand = c.candidate!;
    const res = c.result!;
    const named = (id: string) => cand.methods?.find((m) => m.id === id)?.title ?? "이름 확인 못 함";
    if (cand.skeletons) L.push(`- 조리 순서의 뼈대로 삼은 실제 레시피: ${cand.skeletons.map((id) => `${named(id)}(${id})`).join(", ") || "없음"}`);
    if (c.reviewDropped) L.push(`- ${c.reviewDropped}`);
    if (c.findings) {
      const bad = c.findings.filter((f) => !f.ok);
      const list = (rows: Finding[]) => rows.map((f) => `- ${f.question.split(":")[0]}: ${f.problem}`);
      L.push("", "스스로 검토해 고친 것 (클로드 작성)", ...(bad.some((f) => f.fixed) ? list(bad.filter((f) => f.fixed)) : ["- 없음"]));
      L.push("", "**영양사가 확인할 것** (고치지 못했거나 자료가 없는 것)", ...(bad.some((f) => !f.fixed) ? list(bad.filter((f) => !f.fixed)) : ["- 검토에서 남은 것 없음. 아래 표의 확인 필요를 본다"]));
    }
    if (c.firstTry && !c.findings && !c.reviewDropped) L.push(`- 첫 작성은 불통과여서 1회 다시 씀. 첫 작성의 문제: ${c.firstTry.result.checks.filter((k) => k.status === "불통과" || k.status === "판정 불가").map((k) => `${k.label}(${k.detail})`).join(" / ")}`);
    if (c.redoSkipped) L.push(`- ${c.redoSkipped}`);
    L.push("", "| 검사 | 결과 | 내용 |", "|---|---|---|");
    for (const k of res.checks) L.push(`| ${k.label} | ${mark(k.status)} | ${k.detail.replace(/\|/g, "/")} |`);
    L.push("", "| 재료 | 일반 (1인 g) | 저당 (1인 g) | 일반 100인분 (kg) | 저당 100인분 (kg) |", "|---|---|---|---|---|");
    const names = [...new Set([...cand.regular, ...cand.lowSugar].map((l) => l.name))];
    const kg = (g?: number) => (g === undefined ? "" : String(Math.round(g * 10) / 100));
    for (const n of names) {
      const [a, b] = [cand.regular, cand.lowSugar].map((rows) => rows.find((l) => l.name === n)?.grams);
      L.push(`| ${n} | ${a ?? ""} | ${b ?? ""} | ${kg(a)} | ${kg(b)} |`);
    }
    for (const [j, s] of (cand.stepTargets ?? []).entries()) if (s.waterG) L.push(`| 물 (${j + 1}단계) | ${s.waterG} | ${s.waterG} | ${kg(s.waterG)} | ${kg(s.waterG)} |`);
    L.push("", "100인분은 1인 g에 100을 곱한 값이다. 다른 인원도 재료는 같은 배수로 곱하고, 조리 시간은 곱하지 않는다(규칙01·123). 물은 끓이는 양에 따라 날아가는 비율이 달라 조리하면서 맞춘다(규칙120).");
    if (cand.stepTargets?.some((s) => s.action === "나누어 튀긴다")) L.push("재료표의 기름은 튀김기에 채우는 양이 아니다. 채우는 양은 튀김기 용량에 맞춘다(규칙124).");
    const batches = cand.stepTargets?.every((s) => s.basis) ? batchPlan(cand.stepTargets, cand.regular, 100, kitchen) : [];
    if (batches.length) L.push("", "한 번에 조리할 양 (100인분, 일반 레시피 기준 계산값)", ...batches.map((b) => `- ${b}`));
    L.push("", `조리 기구: ${cand.equipment.join(", ")}`, "", "조리 순서");
    cand.steps.forEach((s, j) => L.push(`${j + 1}. ${s.replace(/^\d+[.)]\s*/, "")}`));
    const cited = (cand.methods ?? []).filter((m) => cand.stepTargets?.some((s) => s.basis?.some((b) => b === m.id || b.startsWith(`${m.id}-`))));
    if (cited.length) L.push("", "물·온도·시간의 근거 (모두 시험 조리 전 이론값)", ...cited.map((m) => `- ${m.id}: ${m.title} — ${m.where}`));
    L.push("", `메모(클로드 작성): ${cand.note}`, "");
  });
  L.push("---", "일반 레시피는 AI가 쓴 것이며, 당류 비교는 \"일반 레시피(AI 작성) 기준\"이다. 영양값은 재료 g × 식약처 성분표(CJ 제품은 라벨 표시값)로 코드가 계산했다. 출처는 \"최근 3개월 안에 그 음식이 기사에 나왔다\"는 것까지만 보여 주며, 널리 유행한다는 뜻은 아니다. 기름 양은 급식 레시피를 따른 것이며, 쓴 양인지 음식에 남는 양인지는 확인하지 못했다. 조리 가능 여부는 코드가 판단하지 않았고, 승인할 때 사람이 확인한다.");
  return L.join("\n");
}
