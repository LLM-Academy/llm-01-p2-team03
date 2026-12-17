# 조건 한 줄 입력 시험 — 조건입력_SLM_v1.html 과 같은 프롬프트·형식·코드 보정으로 채점
import csv                                               # 결과 CSV 저장
import json                                              # 모델 답 읽기
import re                                                # 프롬프트 꺼내기, 요청 글자 찾기
import time                                              # 시간 재기
from datetime import datetime                            # 파일 이름 날짜
from pathlib import Path                                 # 경로
import ollama                                            # 로컬 모델 호출

# 설정값
HTML = Path(__file__).parent.parent / "agent" / "조건입력_SLM_v1.html"  # 프롬프트를 가져올 화면
MODELS = ["exaone", "exaone3.5:2.4b"]                    # 시험할 모델 (없으면 건너뜀)
DAYS = ["월", "화", "수", "목", "금", "토", "일"]         # 요일
SLOTK = ["rice", "soup", "main", "side", "fruit"]        # 자리
html = HTML.read_text(encoding="utf-8")                  # 화면 파일 읽기
template = re.search(r"function condPrompt\(text\)\{return `(.*?)`\}", html, re.S).group(1)  # 프롬프트 부분
ANI_RE = re.compile(re.search(r"const ANI_RE=/(.*?)/;", html).group(1))  # 동물성 단백질 메뉴 말 (HTML과 같은 목록)
PLA_RE = re.compile(re.search(r"const PLA_RE=/(.*?)/;", html).group(1))  # 식물성 단백질 메뉴 말
SHARE_RE = re.compile(r"(하루|비중|몫|열량)[^,.]{0,15}?\d+\s*(%|퍼센트|프로)|\d+\s*(%|퍼센트|프로)[^,.]{0,6}(비중|몫)")  # 하루 몫 근거 (HTML과 같은 규칙)

# HTML과 같은 JSON 형식
DL = {"type": "array", "items": {"type": "string", "enum": DAYS}}
WL = {"type": "array", "items": {"type": "string"}}
SCHEMA = {"type": "object", "properties": {
    "period": {"type": "string", "enum": ["이번 주", "다음 주", "다음 달"]}, "weeks": {"type": "integer"},
    "meal": {"type": "string", "enum": ["breakfast", "lunch", "dinner"]}, "meal_share": {"type": "number"},
    "days": DL, "male": {"type": "number"}, "female": {"type": "number"},
    "price": {"type": "number"}, "food_pct": {"type": "number"}, "repeat_days": {"type": "integer"},
    "special_day": {"type": "string", "enum": DAYS}, "exclude": WL, "prefer": WL,
    "menu_count": {"type": "integer"}, "protein": {"type": "string", "enum": ["animal", "both", "plant"]},
    "swaps": {"type": "array", "items": {"type": "object", "properties": {
        "day": {"type": "string", "enum": DAYS}, "slot": {"type": "string", "enum": SLOTK}, "keyword": {"type": "string"}},
        "required": ["day", "slot", "keyword"]}}}}


# ---------- HTML의 splitReq · mergeParts · cleanKw · normCond 와 같은 코드 ----------
def split_req(t):                                        # 문장·쉼표 단위로 쪼개기
    t = re.sub(r"(\d),(?=\d{3})", r"\1", t)          # 6,500 → 6500 (숫자 속 쉼표에서 자르지 않게)
    return [x.strip() for x in re.split(r"[.!?\n]+|,\s*|，", t) if len(x.strip()) >= 2]


DAYM_RE = re.compile(r"(?<![가-힣])([월화수목금토일]{1,6})(?=요일|은|는|이랑|랑|과|와|만|도|에|엔|\s|,|~|-|$)")


def days_mentioned(t):                                   # 글에서 실제로 말한 요일 ("매일"의 '일'은 아님)
    return {ch for m in DAYM_RE.finditer(t) for ch in m.group(1)}


NEG_RE = re.compile(r"빼|말고|없이|제외|넣지|쓰지|사용하지|안\s?쓰|안\s?넣")
EXW_RE = re.compile(r"([가-힣]{2,}?)(?:은|는|을|를|이랑|랑|도)?\s*(?:쓰지|넣지|빼|말고|제외|사용하지|안\s?쓰|안\s?넣)")  # "오리고기는 쓰지 마" → 오리고기
NOTMENU_RE = re.compile(r"요일$|^[월화수목금토일]+$|^(평일|주말|매일|반찬|메뉴|음식|요리|같은|건|것|공휴일|휴일|휴무|빨간날|급식)$")
PREFW_RE = re.compile(r"([가-힣]{2,}?)(?:\s*(?:요리|반찬|메뉴))?(?:은|는|을|를|이|가|도|로|으로)?\s*(?:좀\s*)?(?:자주|많이|늘려|위주)")  # "닭가슴살 자주" → 닭가슴살
FOOD_RE = re.compile("단백질|넣|같이|자주|많이|나오|반찬|메뉴|위주|과일|국|밥|주찬|부찬")  # 이런 문장의 "매일"은 매끼 뜻


def part_fix(o, p):                                      # 문장 하나의 답을 그 문장 글로 검사
    o = dict(o or {}); fx = []
    dt = re.sub("금지", "", re.sub(r"\d+\s*[월일]", "", p))
    if o.get("special_day") and not re.search("특식|특별식|이벤트", p):
        del o["special_day"]                             # 특식이라는 말 없으면 버림
    if o.get("repeat_days") and not re.search(r"반복|또|겹|연속|중복|다시|나오지|안\s?나오", p):
        del o["repeat_days"]                             # 반복이라는 말 없으면 버림
    sw = o.get("swaps")
    if isinstance(sw, list) and sw:
        keep, ex = [], []
        for x in sw:
            if isinstance(x, dict) and x.get("day") and x["day"] in days_mentioned(dt):
                keep.append(x)
            elif isinstance(x, dict) and x.get("keyword") and NEG_RE.search(p):
                ex.append(x["keyword"])                  # "빼 줘" 문장의 요일 지정은 빼기로 옮김
        if len(keep) < len(sw):
            fx.append("swaps")
        o["swaps"] = keep
        if ex:
            o["exclude"] = (o.get("exclude") or []) + ex; fx.append("exclude")
    # 빼라는 문장인데 모델이 뺄 말을 하나도 안 적었으면, 글에서 "○○은 쓰지/빼" 앞말을 꺼냄
    if NEG_RE.search(p) and not (o.get("exclude") or []):
        m = EXW_RE.search(p)
        if m and not NOTMENU_RE.search(m.group(1)):
            o["exclude"] = [m.group(1)]; fx.append("exclude")
    # "화요일 과일은 사과"를 '더 넣기'로 적었으면 요일·자리 지정으로 바꿈
    one = list(dict.fromkeys(re.findall(r"[월화수목금토일](?=요일)", dt)))
    sm = re.search(r"(밥|국|주찬|부찬|반찬|과일)(?:은|는)", p)
    if not (o.get("swaps") or []) and len(one) == 1 and sm and len(o.get("prefer") or []) >= 1:
        slot = {"밥": "rice", "국": "soup", "주찬": "main", "부찬": "side", "반찬": "side", "과일": "fruit"}[sm.group(1)]
        o["swaps"] = [{"day": one[0], "slot": slot, "keyword": o["prefer"][0]}]; del o["prefer"]; fx.append("swaps")
    # 급식 요일을 정하는 말이 없는 문장의 days는 버림 ("목요일 국은 미역국" → 급식 요일을 목요일만으로 바꾸지 않게)
    # 단백질 문장의 고기·두부는 단백질 규칙이지 '더 넣기'가 아님
    if "단백질" in p and (o.get("prefer") or []):
        del o["prefer"]; fx.append("prefer")
    # "○○ 자주/많이/늘려/위주"인데 모델이 더 넣기를 안 적었으면 글에서 꺼냄
    if not (o.get("prefer") or []) and "단백질" not in p:
        m = PREFW_RE.search(p)
        if m and not NOTMENU_RE.search(m.group(1)) and m.group(1) not in (o.get("exclude") or []):
            o["prefer"] = [m.group(1)]; fx.append("prefer")
    dtd = dt.replace("매일", "") if FOOD_RE.search(p) else dt
    if o.get("days") and not re.search(r"만|평일|매일|주말|[~\-]|급식|부터|까지|중에|빼고|제외|[월화수목금토일]{2,}", dtd):
        del o["days"]
    if fx:
        o["__fix"] = fx
    return o


def merge_parts(objs):                                   # 목록은 모으고, 하나짜리 값은 뒤 문장이 이김
    m = {}
    for o in objs:
        for k, v in (o or {}).items():
            if v is None or v == "":
                continue
            m[k] = (m.get(k, []) + v) if isinstance(v, list) else v
    return m


def clean_kw(k):                                         # '돼지고기 요리' → '돼지고기'
    w = str(k or "").strip()
    while True:
        n = re.sub(r"\s*(요리|메뉴|음식|반찬|종류|위주|것|거|들)$", "", w).strip()
        if n == w:
            break
        w = n
    if w.endswith("류") and len(w) >= 3:
        w = w[:-1]
    return re.sub(r"\s+", "", w)


def is_num(v):                                           # 숫자인지 (참/거짓 제외)
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def norm_cond(o, text):
    c, src = {}, {}
    def put(k, v, s):
        c[k] = v; src[k] = s
    # 요청 글에 근거가 없는 기간·끼니·요일은 모델이 지어낸 것으로 보고 버림
    day_txt = re.sub(r"금지", "", re.sub(r"\d+\s*[월일]", "", text))
    # 기간
    if o.get("period") and re.search("이번|다음", text):
        put("period", o["period"], "slm")
    else:
        p = "다음 달" if re.search(r"다음\s?달", text) else "이번 주" if re.search(r"이번\s?주", text) else "다음 주" if re.search(r"다음\s?주", text) else None
        if p:
            put("period", p, "fix")
    # "3월 한 달" → 그 달 전체 (기간 칸보다 우선)
    mo = re.search(r"(\d{1,2})\s*월\s*(?:한\s*달|한달|전체|내내|동안|치)", text)
    if mo and 1 <= int(mo.group(1)) <= 12:
        put("month", int(mo.group(1)), "fix"); c.pop("period", None); src.pop("period", None)
    # 날짜: '휴무·쉬는' 문장의 날짜는 휴무일, '부터'가 붙은 날짜(없으면 휴무 아닌 첫 날짜)는 시작일
    HOL_RE = r"휴무|쉬|쉽|쉰|쉴|휴일|쉼|문\s?닫"; hol, other = [], []
    for part in split_req(text):
        for m in re.finditer(r"(\d{1,2})\s*월\s*(\d{1,2})\s*일", part):
            v = [int(m.group(1)), int(m.group(2))]
            is_start = "부터" in part[m.start():m.end() + 4]
            (hol if re.search(HOL_RE, part) and not is_start else other).append(v)
    sm0 = re.search(r"(\d{1,2})\s*월\s*(\d{1,2})\s*일\s*부터", text)
    st = [int(sm0.group(1)), int(sm0.group(2))] if sm0 else (other[0] if other else None)
    if st:
        put("start", st, "fix")
    if hol:
        put("holidays", hol, "fix")
    if re.search(r"공휴일|빨간\s?날", text) and re.search(r"휴무|쉬|쉽|쉰|쉴|휴일|쉼|문\s?닫|없|안\s?해|안\s?함|빼|제외", text):
        put("pubHol", True, "fix")
    # 주 수: 글에 "3주"가 있으면 글의 숫자가 이김
    wm = None if re.search(r"\d\s*주\s*차", text) else re.search(r"(\d)\s*주(?!\s*차)", text)
    wt = min(5, max(1, int(wm.group(1)))) if wm else None
    if wt and wt != o.get("weeks"):
        put("weeks", wt, "fix")
    elif is_num(o.get("weeks")) and o["weeks"] > 0 and wt:
        put("weeks", wt, "slm")
    # 끼니
    if o.get("meal") and re.search("아침|조식|점심|중식|저녁|석식", text):
        put("meal", o["meal"], "slm")
    else:
        m = "breakfast" if re.search("아침|조식", text) else "dinner" if re.search("저녁|석식", text) else "lunch" if re.search("점심|중식", text) else None
        if m:
            put("meal", m, "fix")
    if is_num(o.get("meal_share")) and o["meal_share"] > 0 and SHARE_RE.search(text):  # 글에 몫 근거가 있을 때만
        v = o["meal_share"] * 100 if o["meal_share"] <= 1 else o["meal_share"]
        put("share", min(100, max(5, round(v))), "slm" if v == o["meal_share"] and 5 <= v <= 100 else "fix")
    # 요일
    kw_txt = ",".join(x.replace("매일", "") if FOOD_RE.search(x) else x for x in split_req(text))
    kw = [0, 1, 2, 3, 4, 5, 6] if re.search(r"매일|주말\s*포함|월\s*[~\-]\s*일", kw_txt) else [0, 1, 2, 3, 4, 5] if re.search(r"월\s*[~\-]\s*토", kw_txt) else [0, 1, 2, 3, 4] if re.search(r"평일|월\s*[~\-]\s*금", kw_txt) else None
    md2 = sorted(set(DAYS.index(d) for d in (o.get("days") or []) if d in DAYS)) if re.search("[월화수목금토일]|평일|매일|주말", day_txt) else []
    if kw and kw != md2:
        put("days", kw, "fix")
    elif md2:
        put("days", md2, "slm")
    # "화목은 빼고", "토요일 제외" → 목록에서 그 요일을 뺌
    exd = [DAYS.index(ch) for m in re.finditer(r"(?<![가-힣])([월화수목금토일]{1,5})(?:요일)?(?:은|는|이랑|랑|과|와|만)?\s*(?:빼고|빼|제외|말고|쉬|쉽|쉰|휴무)", day_txt) for ch in m.group(1)]
    if exd:
        base = kw or (c.get("days") if re.search("[월화수목금토일]{2,}", day_txt) else None) or [0, 1, 2, 3, 4]  # 요일 목록을 말하지 않았으면 기본(월~금)에서 뺌
        nd = [i for i in base if i not in exd]
        if nd and len(nd) < len(base):
            put("days", nd, "fix")
    # 남녀 비율
    clamp = lambda v: min(100, max(0, round(v)))
    if is_num(o.get("male")):
        put("male", clamp(o["male"]), "slm")
    elif is_num(o.get("female")):
        put("male", clamp(100 - o["female"]), "fix")
    # 식단가·식재료비
    if is_num(o.get("price")) and o["price"] > 0:
        p, s = o["price"], "slm"
        if p < 100:
            p, s = p * 1000, "fix"
        put("price", min(30000, max(1000, round(p))), s)
    if is_num(o.get("food_pct")) and o["food_pct"] > 0:
        v = o["food_pct"] * 100 if o["food_pct"] <= 1 else o["food_pct"]
        put("foodPct", min(90, max(10, round(v))), "slm" if v == o["food_pct"] else "fix")
    if is_num(o.get("repeat_days")) and o["repeat_days"] > 0:
        put("repeat", min(7, max(1, o["repeat_days"])), "slm")
    if o.get("special_day") in DAYS:
        put("special", DAYS.index(o["special_day"]), "slm")
    # 메뉴 수·단백질
    mn = re.search(r"메뉴[^,.]*?([4-6])\s*(?:개|가지)|([4-6])\s*(?:개|가지)\s*메뉴", text)
    mnt = int(mn.group(1) or mn.group(2)) if mn else None
    mc = o.get("menu_count")
    if isinstance(mc, int) and not isinstance(mc, bool) and 4 <= mc <= 6 and re.search("메뉴|가지|개", text):
        put("menuN", mnt if mnt and mnt != mc else mc, "fix" if mnt and mnt != mc else "slm")
    elif mnt:
        put("menuN", mnt, "fix")
    if o.get("protein") and re.search("단백질|동물성|식물성|채식|두부|콩|고기", text):
        put("protein", "both" if o["protein"] == "plant" else o["protein"], "fix" if o["protein"] == "plant" else "slm")  # 식물성만은 안 됨
    elif re.search("식물성|채식", text):
        put("protein", "both", "fix")
    elif re.search("동물성", text):
        put("protein", "animal", "fix")
    elif "단백질" in text:                                 # "단백질은 생선이랑 두부로"
        a, b = ANI_RE.search(text), PLA_RE.search(text)
        if a and b:
            put("protein", "both", "fix")
        elif a:
            put("protein", "animal", "fix")
    # 빼기·넣기
    # 모델이 '빼기'에 적었어도 글에서 바로 뒤에 "자주·많이·늘려"가 붙은 말은 '더 넣기'로 옮김
    def is_pref(w):
        return re.search(re.escape(w) + r"\s*(?:요리|반찬|메뉴)?(?:은|는|을|를|이|가|도)?\s*(?:좀\s*)?(?:자주|많이|늘|위주|더\s*넣)", text)
    o = dict(o); o["exclude"] = [w for w in o.get("exclude") or [] if len(str(w)) <= 12]; o["prefer"] = [w for w in o.get("prefer") or [] if len(str(w)) <= 12]  # 문장째 적은 값 버림
    moved = [w for w in (o.get("exclude") or []) if w and is_pref(str(w))]
    if moved:
        o = dict(o); o["prefer"] = (o.get("prefer") or []) + moved; o["exclude"] = [w for w in o.get("exclude") or [] if w not in moved]
    pref = list(dict.fromkeys(w for w in (clean_kw(x) for x in (o.get("prefer") or [])) if w and not NOTMENU_RE.search(w)))  # 요일 말은 메뉴 아님
    ex = list(dict.fromkeys(w for w in (clean_kw(x) for x in (o.get("exclude") or [])) if w and not NOTMENU_RE.search(w) and w not in pref))
    if ex:
        put("exclude", ex, "slm")
    if pref:
        put("prefer", pref, "fix" if moved else "slm")
    sw = [{"d": DAYS.index(s["day"]), "slot": "side1" if s["slot"] == "side" else s["slot"], "kw": clean_kw(s["keyword"])}
          for s in (o.get("swaps") or []) if isinstance(s, dict) and s.get("day") in DAYS and s.get("slot") in SLOTK and s.get("keyword")]
    if sw:
        put("swaps", sw, "slm")
    for k in o.get("__fix") or []:                       # 문장 검사에서 고친 칸
        if k in src:
            src[k] = "fix"
    return c, src


# ---------- 시험 요청과 정답 (값이 있는 칸만 확인) ----------
# exclude/prefer: 들어 있어야 할 단어 목록 / swaps: (요일 번호, 자리, 키워드에 들어갈 말) 목록 / "_none": 아무 칸도 채우면 안 됨
TESTS = [
    ("다음 주 점심 평일만, 남자 70%", {"period": "다음 주", "meal": "lunch", "days": [0, 1, 2, 3, 4], "male": 70}),
    ("식단가 6,500원에 식재료비 55%", {"price": 6500, "foodPct": 55}),
    ("다음 달 석식, 월~토, 여자 60%", {"period": "다음 달", "meal": "dinner", "days": [0, 1, 2, 3, 4, 5], "male": 40}),
    ("이번 주 아침만 매일, 하루 기준의 25%", {"period": "이번 주", "meal": "breakfast", "share": 25, "days": [0, 1, 2, 3, 4, 5, 6]}),
    ("돼지고기랑 땅콩은 빼 줘", {"exclude": ["돼지고기", "땅콩"]}),
    ("2주 치 중식, 월화수목, 식단가 7천원", {"period": None, "weeks": 2, "meal": "lunch", "days": [0, 1, 2, 3], "price": 7000}),
    ("생선 요리 많이, 금요일 주찬은 제육", {"meal": None, "prefer": ["생선"], "swaps": [(4, "main", "제육")]}),
    ("같은 메뉴는 4일 안에 반복 금지, 수요일은 특식", {"repeat": 4, "special": 2}),
    ("저녁 식단, 주말 포함, 남녀 반반", {"meal": "dinner", "days": [0, 1, 2, 3, 4, 5, 6], "male": 50}),
    ("목요일 국은 미역국, 닭 요리 늘려 줘", {"days": None, "swaps": [(3, "soup", "미역")], "prefer": ["닭"]}),
    ("튀김 빼고 나물 반찬 많이", {"exclude": ["튀김"], "prefer": ["나물"]}),
    ("다음 주부터 3주간 점심, 직원은 남자가 대부분이라 80% 정도", {"period": "다음 주", "weeks": 3, "meal": "lunch", "male": 80}),
    ("1월 4일부터 2주, 평일 점심", {"start": [1, 4], "weeks": 2, "days": [0, 1, 2, 3, 4], "meal": "lunch"}),
    ("식재료비 비율 50%, 1인당 8천원", {"foodPct": 50, "price": 8000}),
    ("월수금만 급식해", {"days": [0, 2, 4]}),
    ("특별한 조건 없음", {"_none": True}),
    # --- 2차 추가: 요일 빼기, 빼기 문장, 특식·반복 지어내기 ---
    ("수요일 빼고 평일 점심", {"days": [0, 1, 3, 4], "meal": "lunch"}),
    ("월~토 중에 토요일은 제외", {"days": [0, 1, 2, 3, 4]}),
    ("목살은 빼고", {"exclude": ["목살"], "days": None}),
    ("버섯 넣지 말고 두부 자주", {"exclude": ["버섯"], "prefer": ["두부"], "swaps": None}),
    ("다음 달 석식 3주 치", {"period": "다음 달", "meal": "dinner", "weeks": 3, "special": None, "repeat": None}),
    ("화요일 과일은 사과", {"days": None, "swaps": [(1, "fruit", "사과")], "special": None}),
    ("같은 국은 5일 안에 겹치지 않게", {"repeat": 5}),
    ("금요일은 특별식", {"special": 4}),
    # --- 3차 추가: 요일 하나 + 자리 지정, 범위 표현 ---
    ("월요일 주찬은 불고기", {"swaps": [(0, "main", "불고기")], "days": None}),
    ("월요일부터 목요일까지 점심", {"days": [0, 1, 2, 3], "meal": "lunch"}),
    # --- 4차 추가: 다시/쓰지 마/두 단어 지정/주 수, 휴무일·메뉴 수·단백질 (사업장 칸은 쓰지 않기로 함) ---
    ("같은 국이 3일 안에 다시 나오면 안 돼", {"repeat": 3}),
    ("수요일 국은 콩나물 북어국", {"swaps": [(2, "soup", "콩나물")], "days": None}),
    ("소고기는 쓰지 말아 줘", {"exclude": ["소고기"]}),
    ("4월 5일부터 4주 치, 화목", {"start": [4, 5], "weeks": 4, "days": [1, 3]}),
    ("월요일은 빼고 점심", {"days": [1, 2, 3, 4], "meal": "lunch", "exclude": None}),
    ("매끼 동물성 단백질은 꼭 넣어", {"protein": "animal"}),
    ("단백질은 고기랑 두부 같이", {"protein": "both"}),
    ("채식 위주로 식물성 단백질만", {"protein": "both"}),
    ("12월 25일은 휴무", {"holidays": [[12, 25]], "start": None}),
    ("공휴일은 쉬어", {"pubHol": True}),
    ("메뉴 5개로", {"menuN": 5}),
    ("메뉴 4가지로 간단하게", {"menuN": 4}),
    ("메뉴는 6가지 그대로", {"menuN": 6}),
    ("다음 달 점심, 1월 1일이랑 2월 9일은 휴무", {"period": "다음 달", "meal": "lunch", "holidays": [[1, 1], [2, 9]], "start": None}),
    # --- 6차 추가: 빨간 날, 매끼 뜻의 "매일", 특정 달, 단백질 문장, 더 넣기 놓침 ---
    ("빨간 날엔 쉽니다", {"pubHol": True}),
    ("공휴일은 급식 안 해", {"pubHol": True, "exclude": None}),
    ("생선 위주로 매일 넣어 줘", {"prefer": ["생선"], "days": None}),
    ("5월 한 달 저녁", {"month": 5, "meal": "dinner", "period": None}),
    ("단백질은 생선이랑 두부로", {"protein": "both", "prefer": None}),
    ("오징어 빼고 버섯 요리 자주", {"exclude": ["오징어"], "prefer": ["버섯"]}),
    # --- 7차 추가: "○요일은 쉬고", 단백질 문장, 매일 속 '일' ---
    ("목요일은 쉬고 나머지 평일", {"days": [0, 1, 2, 4]}),
    ("수요일은 휴무, 점심", {"days": [0, 1, 3, 4], "meal": "lunch"}),
    ("단백질은 닭고기랑 콩으로", {"protein": "both", "prefer": None}),
    ("국은 맑은 국 위주, 과일은 매일", {"swaps": None, "days": None}),
]


def check(c, src, exp):                                  # 칸별로 맞았는지 → (맞은 수, 전체 수, 틀린 칸)
    if exp.get("_none"):
        return (1, 1, []) if not src else (0, 1, list(src))
    ok, bad = 0, []
    for k, v in exp.items():
        got = c.get(k)
        if v is None:                                    # 정답이 None = 이 칸을 채우면 안 됨
            good = got is None
        elif k in ("exclude", "prefer"):
            good = got is not None and all(any(w in g or g in w for g in got) for w in v)
        elif k == "swaps":
            good = got is not None and all(any(s["d"] == d and s["slot"] == sl and (kw in s["kw"] or s["kw"] in kw) for s in got) for d, sl, kw in v)
        else:
            good = got == v
        if good:
            ok += 1
        else:
            bad.append(f"{k}={got}")
    return ok, len(exp), bad


def run(tests, tag="cond_dev"):
    rows = []
    for model in MODELS:
        print(f"\n===== {model} =====")
        tot = {"○": 0, "△": 0, "×": 0}; times = []; fields = [0, 0]
        for i, (req, exp) in enumerate(tests, 1):
            parts = split_req(req); objs = []; raws = []; t0 = time.perf_counter(); pt = et = 0
            try:
                for p in parts:                          # 문장마다 모델 호출 (HTML과 같은 조건)
                    r = ollama.chat(model=model, messages=[{"role": "user", "content": template.replace("${text}", p)}],
                                    format=SCHEMA, options={"temperature": 0})
                    raw = r["message"]["content"]; raws.append(raw)
                    try:
                        objs.append(json.loads(raw))
                    except json.JSONDecodeError:
                        objs.append({})
                    pt += r.get("prompt_eval_count", 0); et += r.get("eval_count", 0)
            except ollama.ResponseError as e:
                print(f"  모델을 찾을 수 없어 건너뜀 ({e.error}) → 받으려면: ollama pull {model}")
                break
            sec = time.perf_counter() - t0
            c, src = norm_cond(merge_parts([part_fix(o, p) for o, p in zip(objs, parts)]), req)   # 코드 보정까지 한 최종 조건
            ok, n, bad = check(c, src, exp)
            g = "○" if ok == n else "△" if ok else "×"
            tot[g] += 1; fields[0] += ok; fields[1] += n
            if i > 1:
                times.append(sec)
            fixed = [k for k, s in src.items() if s == "fix"]
            print(f"{i:2}. {g} {ok}/{n} {sec:4.1f}초 | {req}" + (f"  ✗ {', '.join(bad)}" if bad else "") + (f"  (코드 보정: {', '.join(fixed)})" if fixed else ""))
            print("      → " + " | ".join(raws))
            rows.append([HTML.name, model, i, req, g, f"{ok}/{n}", round(sec, 2), pt, et, "; ".join(bad), ",".join(fixed), " | ".join(raws)])
        else:
            print(f"  결과: ○ {tot['○']} / △ {tot['△']} / × {tot['×']} (요청 {len(tests)}개) · 칸 단위 {fields[0]}/{fields[1]}")
            if times:
                print(f"  평균 {sum(times)/len(times):.2f}초 (Claude 사용량 0)")
    out = Path(__file__).parent / f"eval_{tag}_{datetime.now():%Y-%m-%d_%H%M}.csv"
    with open(out, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["HTML", "모델", "번호", "요청", "채점", "맞은 칸", "초", "입력 토큰", "출력 토큰", "틀린 칸", "코드 보정 칸", "모델 답"])
        w.writerows(rows)
    print(f"\n저장: {out}")


if __name__ == "__main__":
    run(TESTS)
