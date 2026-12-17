export type Role = "rice" | "soup" | "main" | "side" | "kimchi";

export const ROLE_LABEL: Record<Role, string> = {
  rice: "밥",
  soup: "국·찌개",
  main: "주찬",
  side: "부찬",
  kimchi: "김치",
};

/** 한 끼 구성 (가정: 밥 1 + 국·찌개 1 + 주찬 1 + 부찬 2 + 김치 1) */
export const MEAL_STRUCTURE: Record<Role, number> = { rice: 1, soup: 1, main: 1, side: 2, kimchi: 1 };

export const DAYS = ["월", "화", "수", "목", "금"] as const;
export type Day = (typeof DAYS)[number];

/** 1인분 기준 영양값. null 은 원본에 값이 없다는 뜻 */
export interface Food {
  id: string;
  name: string;
  role: Role;
  servingG: number;
  kcal: number;
  carbG: number;
  sugarG: number | null;
  fiberG: number | null;
  sodiumMg: number;
  /** 원본의 식품기원명 (예: 산업체급식) */
  origin?: string;
}

export interface FoodDb {
  source: string;
  builtAt: string;
  count: number;
  foods: Food[];
  /** 저장소에 올릴 수 있는 공개 데이터인지 */
  isPublic?: boolean;
}

export interface DayMenu {
  day: Day;
  items: { id: string; role: Role }[];
  /** Claude 가 쓴 구성 의도 (숫자 없음) */
  note?: string;
}

export type AgeGroup = "19-29" | "30-49" | "50-64";

export interface GenerateInput {
  /** 기준값을 가져올 연령대 (PRD: 연령 구분 없음 → 대표 연령대 하나를 고른다) */
  ageGroup?: AgeGroup;
  male: number;
  female: number;
  /** 한 끼 = 하루 기준 × mealRatio (기본 0.5) */
  mealRatio: number;
  /** 영양사가 직접 고친 한 끼 목표 (없으면 기준에서 계산) */
  overrides?: Partial<MealTargets>;
  /** 버전 4: 식단 규칙 (없으면 DEFAULT_RULES) */
  rules?: MenuRules;
  /** 버전 4: 지난 확정 식단 (최근 것부터). 주를 넘는 반복 검사·이력 표시에 쓴다 */
  history?: ConfirmedWeek[];
  /** 영양사가 뺀 메뉴 ID (재고 없음·알레르기·선호도 낮음 등). 조합·바꾸기 후보에서 모두 뺀다 */
  excluded?: string[];
}

/**
 * 버전 4 식단 규칙. 근거: 구내식당 위탁 문서 20건 (research/구내식당_위탁문서_식단조항.md)
 * - repeatDays: "김치를 제외한 찬류는 N일 이내 동일 메뉴 금지" — 문서 기준 3일 9건(식당 7곳), 5일 1건
 * - protein: 매끼 단백질 포함 — 12건 (동물성 11건, 식물성 인정 1건)
 */
export interface MenuRules {
  repeatDays: number;
  protein: "animal" | "plant" | "off";
}
export const DEFAULT_RULES: MenuRules = { repeatDays: 3, protein: "animal" };

/** 영양사가 '확정'한 한 주 식단 (브라우저에 저장) */
export interface ConfirmedWeek {
  savedAt: string;
  days: { day: Day; foods: { id: string; name: string; role: Role }[] }[];
  /** 영양사 확인 기록: 바꿀 메뉴로 표시한 것 (확인할 숫자 '30개 중 바꾼 메뉴 수'용) */
  review?: { changed: { day: Day; id: string; name: string }[]; replaced?: { day: Day; from: string; to: string }[]; totalMenus: number };
}

/** 한 끼 영양 목표 */
export interface MealTargets {
  kcal: number | null;
  /** 열량 허용 폭 (±%) */
  kcalTolerancePct: number;
  fiberMinG: number | null;
  /** 당류 에너지 비율 상한 (%) */
  sugarMaxPct: number | null;
  carbMinPct: number | null;
  carbMaxPct: number | null;
  sodiumMaxMg: number | null;
}

export type MetricKey = "sugar" | "fiber" | "carb" | "sodium" | "kcal";
export type Verdict = "ok" | "over" | "under" | "unknown";

export interface MetricResult {
  key: MetricKey;
  label: string;
  core: boolean;
  value: number | null;
  unit: string;
  /** 사람이 읽는 기준 문구 */
  target: string;
  verdict: Verdict;
  /** 판정할 수 없는 이유 */
  reason?: string;
}

export interface DayResult {
  day: Day;
  foods: Food[];
  totals: { kcal: number; carbG: number; sugarG: number | null; fiberG: number | null; sodiumMg: number };
  metrics: MetricResult[];
  /** 구성 오류 (없는 ID, 역할 불일치 등) */
  errors: string[];
  note?: string;
}

export interface AttemptLog {
  attempt: number;
  /** 이번 시도에서 새로 조합한 요일 */
  composedDays: Day[];
  /** 이번 시도 검증 후 남은 위반 */
  violations: { day: Day; issues: string[] }[];
}
