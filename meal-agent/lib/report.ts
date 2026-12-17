import standards from "@/data/standards.json";
import daejeon from "@/data/daejeon.json";
import type { AgentResult } from "./agent";
import type { MetricKey } from "./types";

type Src = { title: string; url: string };
const stdSrc = (keys: string[]): Src[] => keys.map((k) => (standards.sourceList as Record<string, Src>)[k]).filter(Boolean);
const djSrc = (k: string): Src | undefined => (daejeon.sourceList as Record<string, Src>)[k];

export interface Report {
  title: string;
  generatedAt: string;
  region: { label: string; value: string | null; compare: string | null; year: string; verified: boolean; pending?: string; source?: Src }[];
  priorities: { factor: string; why: string; metrics: MetricKey[] }[];
  criteria: { metric: string; core: boolean; mealTarget: string; basis: string; verified: boolean; sources: Src[] }[];
  sourceCaveat: string;
  assumptions: string[];
  dataNotes: string[];
  limits: string[];
  notDoing: string[];
}

/** 근거 리포트. 숫자는 전부 코드 계산값·기준표에서 가져온다 (LLM 이 쓰지 않는다) */
export function buildReport(r: AgentResult): Report {
  const t = r.targets;
  const age = r.input.ageGroup ?? standards.defaultAgeGroup;
  const ratio = r.input.mealRatio;
  const ov = r.input.overrides ?? {};
  const edited = (k: keyof typeof ov) => (k in ov && typeof ov[k] === "number" ? " · 영양사가 직접 수정한 값" : "");

  const e = standards.energy_kcal.byAge[age as "30-49"];
  const f = standards.fiber_g.byAge[age as "30-49"];

  return {
    title: "구내식당 주간 점심 식단 근거 리포트",
    generatedAt: new Date().toISOString().slice(0, 16).replace("T", " "),
    region: daejeon.indicators.map((i) => ({
      label: i.label, value: i.daejeon, compare: i.compare, year: i.year, verified: i.verified,
      pending: "pending" in i ? (i.pending as string) : undefined, source: djSrc(i.source),
    })),
    priorities: daejeon.priorityFactors.map((p) => ({ factor: p.factor, why: p.why, metrics: p.metrics as MetricKey[] })),
    criteria: [
      {
        metric: "당류 에너지 비율", core: true, mealTarget: `${t.sugarMaxPct}% 이하${edited("sugarMaxPct")}`,
        basis: `${standards.sugar_pct_energy_max.label}: 총당류 ${standards.sugar_pct_energy_max.value}% 이내 (첨가당은 10% 이내 — 이 데이터에 첨가당 값이 없어 총당류로 판정)`,
        verified: standards.sugar_pct_energy_max.verified, sources: stdSrc(standards.sugar_pct_energy_max.sources),
      },
      {
        metric: "식이섬유", core: true, mealTarget: `${t.fiberMinG}g 이상${edited("fiberMinG")}`,
        basis: `${standards.fiber_g.label} ${age}세 남 ${f.male}g·여 ${f.female}g → 인원 가중평균 × ${ratio}`,
        verified: standards.fiber_g.verified, sources: stdSrc(standards.fiber_g.sources),
      },
      {
        metric: "탄수화물 에너지 비율", core: true, mealTarget: `${t.carbMinPct}~${t.carbMaxPct}%${edited("carbMinPct") || edited("carbMaxPct")}`,
        basis: `${standards.carb_pct_energy.label} ${standards.carb_pct_energy.min}~${standards.carb_pct_energy.max}% (2020판 55~65%에서 하한이 낮아짐)`,
        verified: standards.carb_pct_energy.verified, sources: stdSrc(standards.carb_pct_energy.sources),
      },
      {
        metric: "나트륨", core: false, mealTarget: `${t.sodiumMaxMg}mg 이하${edited("sodiumMaxMg")}`,
        basis: `${standards.sodium_mg_max.label} ${standards.sodium_mg_max.value}mg × ${ratio}`,
        verified: standards.sodium_mg_max.verified, sources: stdSrc(standards.sodium_mg_max.sources),
      },
      {
        metric: "열량", core: false, mealTarget: `${t.kcal}kcal ±${t.kcalTolerancePct}%${edited("kcal")}`,
        basis: `${standards.energy_kcal.label} ${age}세 남 ${e.male}·여 ${e.female}kcal → 인원 가중평균 × ${ratio}`,
        verified: standards.energy_kcal.verified, sources: stdSrc(standards.energy_kcal.sources),
      },
    ],
    sourceCaveat: standards.sourceCaveat,
    assumptions: [
      `한 끼 목표 = 하루 섭취기준 × ${ratio}. 점심 한 끼를 하루의 ${ratio}로 둔 근거 문헌은 아직 없다 (PRD 기본값, 영양사가 조정 가능).`,
      `남·녀 기준이 다른 지표는 입력 인원(남 ${r.input.male}명, 여 ${r.input.female}명) 비율로 가중평균했다.`,
      `연령 구분이 없는 대상이라 ${age}세 기준값을 대표로 썼다.`,
      "화면의 20-29세는 섭취기준의 19-29세 구간 값을 그대로 쓴다(구내식당 이용자가 성인 직원이라 표시만 20세부터로 함).",
      "한 끼 구성: 밥 1 + 국·찌개 1 + 주찬 1 + 부찬 2 + 김치 1.",
      `열량 허용 폭 ±${t.kcalTolerancePct}%는 팀이 정한 값이다.`,
      r.foodIsPublic
        ? "1인분 영양값 = 원본 식품중량 ÷ 영양성분함량기준량(100g) × 성분값. 산업체급식 식품중량이 ml로 적혀 있어 1ml = 1g으로 보았다. 식품중량·당류·식이섬유 값이 없는 음식은 후보에서 뺐다."
        : "1인분 영양값은 원본에 적힌 1인분 값을 그대로 썼다.",
      `재조합은 최대 2회. 나트륨·열량 위반도 재조합 대상에 ${standards.assumptions.recompose_on_aux ? "넣었다" : "넣지 않았다"}.`,
      `식단 규칙(구내식당 위탁 문서 20건·식당 14곳 기준, 공공기관 위주): 국·주찬·부찬은 ${r.input.rules?.repeatDays ?? 3}일 이내 같은 메뉴 금지(문서는 '김치를 제외한 찬류'라고만 해서 국 포함은 이 서비스의 판단), 한 끼에 같은 주재료로 반찬 2개 이상 금지, 매끼 단백질 ${r.input.rules?.protein === "off" ? "검사 안 함" : r.input.rules?.protein === "plant" ? "(두부·콩 인정)" : "(동물성)"}. 반복 기간은 급식일(월~금)로 센다(가정).`,
      "주재료는 메뉴 이름에서 뽑았다(data/ingredients.json). 이름에 재료가 없는 메뉴는 '재료 미상'으로 두고 같은 재료·단백질 검사에서 빠진다.",
    ],
    dataNotes: [
      `음식 영양 데이터: ${r.foodSource} (후보 ${r.candidateCount}개를 이번 조합에 사용)`,
      ...(r.foodIsPublic ? [] : ["⚠ 이번 결과는 로컬 개발용 데이터로 만들었다. 이 데이터에는 식이섬유 값이 없어 식이섬유를 판정하지 못했다. 고객사 제출 전 공개 데이터(전국통합식품영양성분정보)로 다시 만든다."]),
      ...(r.foodIsPublic ? ["음식 후보는 식약처 표준데이터의 '산업체급식(재료량 기반 산출 함량)' 음식이다. 산업체급식 김치가 4종뿐이라 김치만 가정식·외식 분석값으로 보충했다. 재료량 기반 값은 실제 분석값과 다를 수 있다(예: 김치 나트륨)."] : []),
      `메뉴 조합: ${r.composer}. 영양값 계산과 기준 판정은 코드가 했다.`,
    ],
    limits: [
      "건강검진 데이터에는 직업 정보가 없고, 지역사회건강조사는 시·도 단위 설문이라 구내식당 직원 집단에 그대로 적용할 수 없다. 문제 제기의 근거로만 쓴다.",
      "이 식단은 치료·예방 목적이 아니다. 건강 개선 효과를 주장하지 않는다.",
      "영양값은 표준 레시피 기준이다. 실제 조리량·간·배식량에 따라 달라진다.",
      "주 안에서 주재료를 다시 쓰면 발주 품목이 줄어든다는 것은 추정이다. 효과를 수치로 확인하지 않았다.",
      "주재료 단가는 한국농수산식품유통공사(KAMIS)가 대전에서 조사한 소매 가격의 평균이다. 발주 사이트 가격이나 급식 계약 단가가 아니고, 재료마다 대표 품목 하나의 값이며, 고기·계란·가공품·나물류는 단가가 없고, 1인 재료량 자료가 없어 한 끼 식단가는 계산하지 않는다.",
    ],
    notDoing: ["개인 진단·처방", "병원 치료식·환자 개별 식단", "직원 안내문 작성", "한 끼 식단가(식재료 원가)·발주량 계산", "특식 메뉴 자동 구성"],
  };
}
