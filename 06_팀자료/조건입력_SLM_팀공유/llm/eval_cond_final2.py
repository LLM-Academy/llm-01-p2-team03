# 조건 입력 최종 확인 세트 2차 — 2차·3차 개선 뒤, 개발 중에 한 번도 안 쓴 요청. 결과를 보고 고치지 않는다 (한 번만 실행)
from eval_conditions import run                          # 같은 프롬프트·형식·보정·채점 사용

# 정답 표기는 eval_conditions.py 와 같음. None = 그 칸을 채우면 안 됨
TESTS_FINAL2 = [
    ("목요일은 빼고 다음 주 평일 석식", {"period": "다음 주", "meal": "dinner", "days": [0, 1, 2, 4]}),
    ("화요일부터 토요일까지 아침", {"days": [1, 2, 3, 4, 5], "meal": "breakfast"}),
    ("남직원 비중 55%", {"male": 55}),
    ("한 끼 단가 6천원, 재료비는 그중 45%", {"price": 6000, "foodPct": 45}),
    ("견과류랑 오이는 넣지 마", {"exclude": ["견과", "오이"]}),
    ("목요일 반찬은 시금치 나물", {"swaps": [(3, "side1", "시금치")], "days": None}),
    ("금요일 밥은 비빔밥으로", {"swaps": [(4, "rice", "비빔밥")], "days": None}),
    ("두부 요리 좀 늘려 주고 오리고기는 쓰지 마", {"prefer": ["두부"], "exclude": ["오리"]}),
    ("같은 메뉴가 일주일 안에 다시 나오지 않게", {"repeat": 7}),
    ("다음 달 점심, 2주만", {"period": "다음 달", "meal": "lunch", "weeks": 2}),
    ("화요일 특식, 수요일 국은 육개장", {"special": 1, "swaps": [(2, "soup", "육개장")]}),
    ("조건은 따로 없어요", {"_none": True}),
    ("점심 비중 35%, 여자 직원 80%", {"meal": "lunch", "share": 35, "male": 20}),
    ("2월 1일부터 3주, 월수금", {"start": [2, 1], "weeks": 3, "days": [0, 2, 4]}),
]

if __name__ == "__main__":
    run(TESTS_FINAL2, tag="cond_final2")
