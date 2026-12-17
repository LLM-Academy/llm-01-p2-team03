# 조건 입력 최종 확인 세트 — 개발 중에 한 번도 안 쓴 요청. 결과를 보고 프롬프트·코드를 고치지 않는다 (한 번만 실행)
from eval_conditions import run                          # 같은 프롬프트·형식·보정·채점 사용

# 정답 표기는 eval_conditions.py 와 같음 (요일 0=월 … 6=일, swaps는 (요일, 자리, 키워드에 들어갈 말))
TESTS_FINAL = [
    ("다음 달 조식으로 매일 짜 줘", {"period": "다음 달", "meal": "breakfast", "days": [0, 1, 2, 3, 4, 5, 6]}),
    ("석식만, 평일 중에 화목은 빼고", {"meal": "dinner", "days": [0, 2, 4]}),
    ("여성 직원이 70% 정도야", {"male": 30}),
    ("1인 단가는 5천5백원", {"price": 5500}),
    ("식재료비는 60% 이내, 같은 반찬 3일 안에 또 나오면 안 돼", {"foodPct": 60, "repeat": 3}),
    ("오징어랑 새우는 못 먹는 사람이 많아서 빼야 해", {"exclude": ["오징어", "새우"]}),
    ("금요일엔 특식 넣어 주고 월요일 국은 된장국", {"special": 4, "swaps": [(0, "soup", "된장")]}),
    ("다음 주 중식, 남녀 비율은 4대6", {"period": "다음 주", "meal": "lunch", "male": 40}),
    ("콩밥 자주 넣고 매운 건 빼 줘", {"prefer": ["콩"], "exclude": ["매운"]}),
    ("점심 한 끼에 하루 열량의 40%", {"meal": "lunch", "share": 40}),
    ("수요일 과일은 딸기로", {"swaps": [(2, "fruit", "딸기")], "meal": None}),
    ("요일은 상관없고 그냥 기본으로", {"_none": True}),
    ("이번 주부터 3주 치", {"period": "이번 주", "weeks": 3}),
    ("1월 11일부터 석식 4주", {"start": [1, 11], "weeks": 4, "meal": "dinner"}),
]

if __name__ == "__main__":
    run(TESTS_FINAL, tag="cond_final")
