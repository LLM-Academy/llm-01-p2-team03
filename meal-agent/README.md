# 대전 구내식당 주간 점심 식단 설계 AI 에이전트 (MVP)

대전 위탁급식업체 영양사가 식사 대상(남·녀 인원)을 넣으면, 영양 기준에 맞춘 월~금 점심 식단표와 고객사 제출용 근거 리포트를 만든다.

- 메뉴 조합: Claude (음식 **ID로만** 고른다. 없는 ID는 코드가 거부한다)
- 영양 계산·기준 판정: 코드 (`lib/validate.ts`)
- 기준 초과 시 문제 요일만 다시 조합 (최대 2회). 끝내 남은 문제는 '기준 초과'로 표시한다.

## 이용 흐름

```
입력(남·녀 인원, 연령대, 한 끼 비율, 목표 수정값)
 → 한 끼 목표 계산 (2025 한국인 영양소 섭취기준 × 한 끼 비율)
 → 메뉴 후보 추리기 (역할별 35~40개)
 → Claude 조합 (월~금)
 → 코드 검증 (당류·식이섬유·탄수화물 비율 = 핵심, 나트륨·열량 = 보조)
 → 문제 요일만 재조합 (최대 2회)
 → 주간 식단표 + 근거 리포트 (인쇄·PDF 저장)
```

## 실행

```bash
npm install
cp .env.example .env.local   # ANTHROPIC_API_KEY 입력
npm run dev                  # http://localhost:3000
```

- Claude 없이 흐름만 보려면 `.env.local`에 `MOCK_LLM=1` (무작위 조합, 결과로 쓰지 않음).
- 모델은 `CLAUDE_MODEL`(기본 `claude-sonnet-5-5`), 깊이는 `CLAUDE_EFFORT`(기본 `medium`).
- 안전 분류기 거절 시 서버가 다른 모델로 다시 시도하도록 `fallbacks: "default"`를 켜 두었다.
- 주재료 단가를 보려면 `.env.local`에 `DATA_GO_KR_KEY`(공공데이터포털에서 "한국농수산식품유통공사_일별 도,소매 가격정보 조회" 활용신청)를 넣고 화면의 "단가 새로 받기"를 누른다. 없으면 단가 없이 동작한다. 받은 값은 `data/prices.json`에 저장되며 저장소에는 올리지 않는다.
- 테스트: `npm test`

## 데이터

| 파일 | 내용 | 출처 | 저장소 |
|---|---|---|---|
| `data/standards.json` | 2025 한국인 영양소 섭취기준 성인값 | 한국영양학회 요약표 PDF 원문, 보건복지부 활용 요약본, 보건복지부 보도자료 | 포함 |
| `data/daejeon.json` | 대전 건강 지표, 우선 관리 요인 | 질병관리청 2025 지역사회건강조사 | 포함 |
| `data/foods.json` | 1인분 음식 영양값 666개 (산업체급식 + 김치 보충) | 식약처 전국통합식품영양성분정보(음식) 표준데이터 (2026-12-09 받음) | 포함 (이용허락 조건 확인 필요) |
| `data/foods.local.json` | 1인분 음식 영양값 (개발용) | AI 허브 음식 영양정보 | **제외** (제3자 제공 금지) |

공개 데이터 다시 만들기:

1. `node scripts/fetch-foods.mjs` → `data/raw/foods_mfds.csv` (포털 CSV 버튼과 같은 요청, 저장소 제외)
2. `node scripts/build-foods.mjs mfds data/raw/foods_mfds.csv` → `data/foods.json`
3. 경고(`⚠ 열을 찾지 못함`)가 나오면 `scripts/build-foods.mjs`의 열 이름을 실제 파일에 맞춘다.

변환 규칙: '산업체급식' 음식만 쓰고(김치류만 가정식·외식 분석값 보충), 역할은 식품대분류명으로 나눈다. 1인분 = 식품중량 ÷ 100g × 성분값(ml = g으로 봄).

`data/foods.json`이 있으면 그것을 쓰고, 없으면 `data/foods.local.json`을 쓴다. 개발용 데이터로 만든 결과에는 화면과 리포트에 경고가 붙는다.

## 가정 (팀 확정 전)

`data/standards.json`의 `assumptions`와 리포트 '가정' 항목에 있다.

- 한 끼 = 하루 기준 × 0.5
- 남·녀 기준은 인원 비율 가중평균
- 대표 연령대 30-49세 (화면에서 바꿀 수 있음)
- 한 끼 구성: 밥 1 + 국·찌개 1 + 주찬 1 + 부찬 2 + 김치 1
- 열량 허용 폭 ±10%
- 나트륨·열량 위반도 재조합 대상

## 폴더

```
app/page.tsx               입력·식단표·리포트 화면
app/api/generate/route.ts  진행 단계·결과를 NDJSON으로 보냄
lib/targets.ts             한 끼 목표 계산
lib/candidates.ts          후보 추리기
lib/compose.ts             Claude 조합 (구조화 출력)
lib/mockCompose.ts         모의 조합기
lib/validate.ts            5개 지표 계산·판정, 구성 규칙 확인
lib/agent.ts               조합 → 검증 → 재조합 루프
lib/report.ts              근거 리포트
scripts/build-foods.mjs    원본 CSV → 음식 JSON
tests/                     계산·루프 테스트
```

## 배포 (Vercel)

1. 이 폴더를 저장소에 올린다 (`.env.local`, `data/foods.local.json`은 `.gitignore`로 제외됨).
2. Vercel에서 저장소를 가져오고 Root Directory를 `meal-agent`로 둔다.
3. Environment Variables에 `ANTHROPIC_API_KEY`를 넣는다.
