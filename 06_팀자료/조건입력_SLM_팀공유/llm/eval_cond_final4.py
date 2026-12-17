# 조건 입력 최종 확인 세트 4차 — 6차 개선(빨간 날, 매끼 뜻의 "매일", 특정 달, 단백질 문장, 더 넣기 놓침) 뒤.
# 개발 중에 한 번도 안 쓴 요청. 결과를 보고 고치지 않는다 (한 번만 실행)
from eval_conditions import run                          # 같은 프롬프트·형식·보정·채점 사용

TESTS_FINAL4 = [
    ("빨간 날에는 문 닫아요", {"pubHol": True}),
    ("공휴일엔 급식 없고 4월 한 달 중식", {"pubHol": True, "month": 4, "meal": "lunch", "period": None}),
    ("동물성 단백질은 매일 꼭 들어가게", {"protein": "animal", "days": None}),
    ("6월 전체 석식, 평일만", {"month": 6, "meal": "dinner", "days": [0, 1, 2, 3, 4]}),
    ("나물 반찬 위주로, 오리고기는 빼 줘", {"prefer": ["나물"], "exclude": ["오리"]}),
    ("단백질은 소고기랑 두부를 같이", {"protein": "both", "prefer": None}),
    ("매일 아침 급식", {"days": [0, 1, 2, 3, 4, 5, 6], "meal": "breakfast"}),
    ("연어 요리 많이 넣어 주세요", {"prefer": ["연어"]}),
    ("화요일은 쉬고 나머지 평일 점심", {"days": [0, 2, 3, 4], "meal": "lunch"}),
    ("다음 달, 메뉴 다섯 가지", {"period": "다음 달", "menuN": 5}),
    ("12월 24일이랑 12월 31일은 쉬어요", {"holidays": [[12, 24], [12, 31]], "start": None}),
    ("과일 매일 넣고 국은 맑은 국 위주", {"days": None, "prefer": ["맑은국"]}),
    ("그냥 알아서 짜 줘", {"_none": True}),
    ("여자 직원 75%, 반복은 3일", {"male": 25, "repeat": 3}),
]

if __name__ == "__main__":
    run(TESTS_FINAL4, tag="cond_final4")
