# 라이브러리 불러오기
import csv                                               # 결과를 CSV로 저장
import json                                              # 모델 답(JSON 글자) 읽기
import re                                                # HTML에서 프롬프트 부분 잘라내기
import time                                              # 걸린 시간 재기
from datetime import datetime                            # 결과 파일 이름에 날짜 붙이기
from pathlib import Path                                 # 파일 경로 다루기
import ollama                                            # 로컬 Ollama와 통신

# 설정값
ROOT = Path(__file__).parent.parent                      # 팀 저장소 최상위 폴더
HTML = ROOT / "agent" / "식단에이전트_v12.html"            # 프롬프트를 가져올 HTML (HTML과 똑같은 프롬프트로 시험)
MODELS = ["exaone", "exaone3.5:2.4b"]                    # 시험할 모델 (선택 모델 7.8B 먼저, 비교용 2.4B — 지웠으면 자동으로 건너뜀)
DAYS = ["월", "화", "수", "목", "금"]                     # 요일
SLOTS = ["rice", "soup", "main", "side1", "side2", "fruit"]  # 자리 (HTML의 SLOTKEY와 같음)

# HTML에서 프롬프트 템플릿 꺼내기 (HTML을 고치면 이 시험도 자동으로 같은 프롬프트를 씀)
html = HTML.read_text(encoding="utf-8")                  # HTML 전체 읽기
template = re.search(r"function olPrompt\(text\)\{return `(.*?)`\}", html, re.S).group(1)  # 프롬프트 부분만

# HTML과 같은 JSON 형식(스키마) — 모델이 이 모양으로만 답하게 강제
DAY_LIST = {"type": "array", "items": {"type": "string", "enum": DAYS}}  # 요일 목록 형식
WORD_LIST = {"type": "array", "items": {"type": "string"}}               # 단어 목록 형식
SCHEMA = {"type": "object", "required": ["actions"], "properties": {"actions": {"type": "array", "items": {
    "type": "object", "required": ["type"], "properties": {
        "type": {"type": "string", "enum": ["swap", "resolve", "ask", "off_topic"]},
        "day": {"type": "string", "enum": DAYS}, "slot": {"type": "string", "enum": SLOTS},
        "keyword": {"type": "string"}, "redo_days": DAY_LIST, "keep_days": DAY_LIST,
        "exclude_keywords": WORD_LIST, "prefer_keywords": WORD_LIST}}}}}

# 시험 요청과 정답 (묶음 이름, 요청, 정답 목록)
# 정답 형식: swap은 ("swap", 요일, 자리(또는 자리 묶음), keyword에 들어가야 할 단어 후보)
#            resolve는 ("resolve", 다시 짤 요일 집합(빈 집합=전체), (exclude/prefer, 단어 후보) 또는 None)
#            ask는 ("ask",) — 식단에 대한 질문(Claude로 넘길 것), off_topic은 ("off_topic",) — 관계없는 말(거절, 토큰 0)
TESTS = [
    # ---- 기존 11개 (설정 문서 비교 실험 + 화요일) ----
    ("기존", "수요일 주찬 생선으로 바꿔줘", [("swap", "수", "main", ["생선"])]),
    ("기존", "금요일 과일은 딸기로", [("swap", "금", "fruit", ["딸기"])]),
    ("기존", "월요일 국을 미역국으로 해줘", [("swap", "월", "soup", ["미역"])]),
    ("기존", "화요일 주찬 닭 요리로, 목요일 부찬 하나는 나물로",
     [("swap", "화", "main", ["닭"]), ("swap", "목", ("side1", "side2"), ["나물"])]),
    ("기존", "튀김 빼고 목금 다시 짜줘", [("resolve", {"목", "금"}, ("exclude", ["튀김"]))]),
    ("기존", "이번 주 고기 요리 좀 더 넣어줘", [("resolve", set(), ("prefer", ["고기", "육류"]))]),
    ("기존", "목요일 밥을 비빔밥으로", [("swap", "목", "rice", ["비빔"])]),
    ("기존", "수요일은 국물 있는 걸로 든든하게", [("swap", "수", "soup", ["국물", "국", "탕", "찌개"])]),
    ("기존", "매운 거 다 빼줘", [("resolve", set(), ("exclude", ["매운", "매움"]))]),
    ("기존", "이번 주 식단 어때?", [("ask",)]),
    ("기존", "화요일 식단 다시 만들어줘", [("resolve", {"화"}, None)]),
    # ---- 새 요청 11개 (v6 때 추가) ----
    ("새 요청", "목요일 식단 새로 짜줘", [("resolve", {"목"}, None)]),
    ("새 요청", "금요일 주찬 돼지고기로", [("swap", "금", "main", ["돼지"])]),
    ("새 요청", "월화는 그대로 두고 나머지 다시", [("resolve", {"수", "목", "금"}, None)]),
    ("새 요청", "수요일 밥 보리밥으로 바꿔", [("swap", "수", "rice", ["보리"])]),
    ("새 요청", "화요일 과일 귤로 해줘", [("swap", "화", "fruit", ["귤"])]),
    ("새 요청", "금요일 두 번째 부찬은 시금치로", [("swap", "금", "side2", ["시금치"])]),
    ("새 요청", "해산물 빼고 이번 주 다시 짜줘", [("resolve", set(), ("exclude", ["해산물", "해물"]))]),
    ("새 요청", "목금은 생선 위주로 다시", [("resolve", {"목", "금"}, ("prefer", ["생선"]))]),
    ("새 요청", "고마워!", [("off_topic",)]),
    ("새 요청", "월요일 국 된장국으로, 수요일 과일은 사과로",
     [("swap", "월", "soup", ["된장"]), ("swap", "수", "fruit", ["사과"])]),
    ("새 요청", "이번 주 전부 갈아엎어줘", [("resolve", set(), None)]),
    # ---- 추가 18개 (비교를 더 믿을 만하게 하려고 늘림) ----
    ("추가", "월요일 주찬 두부 요리로", [("swap", "월", "main", ["두부"])]),
    ("추가", "목요일 첫 번째 부찬 버섯으로", [("swap", "목", "side1", ["버섯"])]),
    ("추가", "수요일 과일 사과로 바꿔줄래?", [("swap", "수", "fruit", ["사과"])]),
    ("추가", "화목만 다시 짜줘", [("resolve", {"화", "목"}, None)]),
    ("추가", "월요일 빼고 전부 다시", [("resolve", {"화", "수", "목", "금"}, None)]),
    ("추가", "튀김류 없이 이번 주 다시", [("resolve", set(), ("exclude", ["튀김"]))]),
    ("추가", "수요일이랑 금요일 생선 많이 넣어서 다시", [("resolve", {"수", "금"}, ("prefer", ["생선"]))]),
    ("추가", "이 식단 당류 기준 통과한 거야?", [("ask",)]),
    ("추가", "좋네요", [("off_topic",)]),
    ("추가", "금요일 밥 잡곡밥으로", [("swap", "금", "rice", ["잡곡"])]),
    ("추가", "화요일 국을 콩나물국으로 바꿔", [("swap", "화", "soup", ["콩나물"])]),
    ("추가", "목요일 주찬은 소고기로 해 주세요", [("swap", "목", "main", ["소고기", "소"])]),
    ("추가", "이번 주 닭고기 메뉴 늘려줘", [("resolve", set(), ("prefer", ["닭"]))]),
    ("추가", "수요일 식단 마음에 안 들어, 다시", [("resolve", {"수"}, None)]),
    ("추가", "월요일 과일 바나나로, 금요일 주찬 오징어로",
     [("swap", "월", "fruit", ["바나나"]), ("swap", "금", "main", ["오징어"])]),
    ("추가", "목금 그대로 두고 앞에 사흘 다시", [("resolve", {"월", "화", "수"}, None)]),
    ("추가", "매운 음식 없이 화요일 다시 짜줘", [("resolve", {"화"}, ("exclude", ["매운", "매움"]))]),
    ("추가", "다음 주 일정 알려줘", [("off_topic",)]),
    # ---- 분류 9개 (v9: 질문은 Claude로, 관계없는 말은 거절) ----
    ("분류", "수요일 식이섬유 얼마나 돼?", [("ask",)]),
    ("분류", "이번 주 제일 짠 날이 언제야?", [("ask",)]),
    ("분류", "왜 금요일 당류가 15%나 돼?", [("ask",)]),
    ("분류", "돈가스 대신 뭐가 좋을까?", [("ask",)]),
    ("분류", "이 식단 고혈압 있는 직원한테 괜찮아?", [("ask",)]),
    ("분류", "회의 일정 좀 잡아줘", [("off_topic",)]),
    ("분류", "파이썬 코드 짜줘", [("off_topic",)]),
    ("분류", "안녕하세요", [("off_topic",)]),
    ("분류", "주식 뭐 사야 돼?", [("off_topic",)]),
    # ---- 요청사항 8개 (v12: 식단을 만들기 전에 적는 긴 요청 — 다시 짤 요일은 처음 짤 때 의미가 없어 None = 확인 안 함) ----
    ("요청사항", "지난주 튀김이 많았으니 이번 주는 줄여 주세요. 수요일은 국물 요리, 금요일은 제육볶음 넣어 주세요.",
     [("resolve", None, ("exclude", ["튀김"])), ("swap", "수", "soup", ["국물", "국", "탕", "찌개"]), ("swap", "금", "main", ["제육"])]),
    ("요청사항", "이번 주는 생선 요리를 많이 넣어 주세요.", [("resolve", None, ("prefer", ["생선"]))]),
    ("요청사항", "매운 음식은 빼 주세요. 월요일 과일은 딸기로 해 주세요.",
     [("resolve", None, ("exclude", ["매운", "매움"])), ("swap", "월", "fruit", ["딸기"])]),
    ("요청사항", "화요일 밥은 비빔밥으로, 목요일 국은 미역국으로 부탁드려요.",
     [("swap", "화", "rice", ["비빔"]), ("swap", "목", "soup", ["미역"])]),
    ("요청사항", "튀김이랑 볶음은 빼고 나물 반찬을 늘려 주세요.",
     [("resolve", None, [("exclude", ["튀김"]), ("prefer", ["나물"])])]),
    ("요청사항", "금요일은 든든하게 고기 요리로 주찬 넣어 주세요.", [("swap", "금", "main", ["고기", "육류"])]),
    ("요청사항", "특별한 요청 없음", [("off_topic",)]),
    ("요청사항", "수요일에 직원 행사가 있어서 수요일 주찬은 닭 요리로 해 주세요.", [("swap", "수", "main", ["닭"])]),
]


# HTML의 normActs와 같은 코드 안전장치 (text = 사용자 요청 원문)
DAY_RE = re.compile(r"(?<![가-힣])([월화수목금]{1,5})(?=요일|은|는|이랑|랑|과|와|만|도|\s|,|$)")  # 요청 속 요일
KEEP_RE = re.compile(r"(?<![가-힣])([월화수목금]{1,5})(?:요일)?(?:은|는|만|이랑|랑)?\s*(?:빼고|그대로|손대지|남기고|냅두고|놔두고|두고|건드리지|유지)")  # '그대로 둘 요일'
CHANGE_RE = re.compile(r"다시|새로|바꿔|바꾸|갈아|짜 ?줘|교체")  # 바꾸라는 말


def days_in(pattern, text):                             # 정규식에 걸린 요일 글자를 순서대로 중복 없이
    out = []
    for m in pattern.finditer(text):
        for c in m.group(1):
            if c not in out:
                out.append(c)
    return out


WEEK_RE = re.compile(r"이번 ?주|전부|전체|모두|싹|갈아엎|통째|다시")  # '주 전체를 바꾸라'는 신호


def norm_acts(acts, text="", ctx="chat"):               # ctx: "chat"(채팅) 또는 "req"(요청사항 칸)
    acts = [a for a in acts if isinstance(a, dict)]      # 이상한 값 제거
    td, kd = days_in(DAY_RE, text), days_in(KEEP_RE, text)  # 요청 속 요일, 그대로 둘 요일
    # ① 한 요일에 칸 교체가 3개 이상이면 → 그 요일 다시 짜기
    by_day = {}
    for a in acts:
        if a.get("type") == "swap":
            by_day[a.get("day")] = by_day.get(a.get("day"), 0) + 1
    big = [d for d, n in by_day.items() if n >= 3]
    if big:
        acts = [a for a in acts if not (a.get("type") == "swap" and a.get("day") in big)] + [{"type": "resolve", "redo_days": big}]
    # ② 바꾸는 명령이 없는데 요청에 요일 + 바꾸라는 말이 있으면 → 그 요일 다시 짜기
    if not any(a.get("type") in ("swap", "resolve") for a in acts) and td and CHANGE_RE.search(text):
        acts = [{"type": "resolve", "keep_days": kd} if kd else {"type": "resolve", "redo_days": td}]
    # ③ 다시 짜는 요일에 칸 교체가 같이 오면 → 교체는 빼고 그 단어를 '더 넣을 단어'로 옮김
    redo_set = set(sum((a.get("redo_days") or [] for a in acts if a.get("type") == "resolve"), []))
    moved = [a for a in acts if a.get("type") == "swap" and a.get("day") in redo_set]
    if moved and ctx == "chat":                          # 요청사항 칸에서는 요일 지정 교체를 그대로 둠
        acts = [a for a in acts if a not in moved]
        for a in acts:
            if a.get("type") == "resolve":
                a["prefer_keywords"] = (a.get("prefer_keywords") or []) + [m.get("keyword", "") for m in moved if m.get("keyword")]
                break
    uniq = lambda xs: list(dict.fromkeys(d for d in (xs or []) if d in DAYS))  # 순서 유지 중복 제거
    out = [a for a in acts if a.get("type") == "swap"]   # swap은 그대로
    res = [a for a in acts if a.get("type") == "resolve"]  # resolve만 모으기
    if res:                                              # resolve는 하나로 합치기
        m = {"type": "resolve",
             "redo_days": uniq(sum((a.get("redo_days") or [] for a in res), [])),
             "keep_days": uniq(sum((a.get("keep_days") or [] for a in res), [])),
             "exclude_keywords": list(dict.fromkeys(sum((a.get("exclude_keywords") or [] for a in res), []))),
             "prefer_keywords": list(dict.fromkeys(sum((a.get("prefer_keywords") or [] for a in res), [])))}
        if kd:                                           # ④ 요청에 '그대로 둘 요일'이 분명하면 요청을 따름
            m["keep_days"], m["redo_days"] = kd, []
        if m["redo_days"] and m["keep_days"]:            # 겹치면 유지가 우선
            m["redo_days"] = [d for d in m["redo_days"] if d not in m["keep_days"]] or [d for d in DAYS if d not in m["keep_days"]]
        if len(m["redo_days"]) == len(DAYS):             # 5일 전부 = 전체
            m["redo_days"] = []
        if not m["redo_days"] and not m["keep_days"] and td and len(td) < len(DAYS):  # ⑤ 모델은 '주 전체'인데 요청엔 특정 요일
            m["redo_days"] = td
        m["exclude_keywords"] = [w for w in m["exclude_keywords"] if w not in m["prefer_keywords"]]  # 모순 제거
        empty = not (m["redo_days"] or m["keep_days"] or m["exclude_keywords"] or m["prefer_keywords"])
        if not (empty and not td and not WEEK_RE.search(text)):  # ⑥ 조건도 요일도 '주 전체' 신호도 없는 다시 짜기는 버림
            out.append(m)
    if out:                                              # 바꾸는 명령이 있으면 그것만
        return out
    is_ask = any(a.get("type") == "ask" for a in acts)   # 질문인지
    return [{"type": "ask" if is_ask else "off_topic"}]  # 아니면 질문/관계없는 말만 남김


# 요청사항 칸: 문장·쉼표 단위로 쪼개 한 문장씩 모델에 보냄 (HTML의 splitReq와 같음)
def split_req(text):
    return [x.strip() for x in re.split(r"[.!?\n]+|,\s*|，", text) if len(x.strip()) >= 2]


# 명령 하나가 정답 하나와 맞는지 확인
def match(act, exp):
    if act.get("type") != exp[0]:                        # 명령 종류가 다르면 오답
        return False
    if exp[0] in ("ask", "off_topic"):                   # 질문·관계없는 말은 종류만 맞으면 정답
        return True
    if exp[0] == "swap":                                 # swap이면 요일·자리·단어 확인
        _, day, slot, words = exp
        slots = slot if isinstance(slot, tuple) else (slot,)  # 부찬1/부찬2 둘 다 허용하는 경우
        kw = act.get("keyword", "")                       # 모델이 쓴 키워드
        return act.get("day") == day and act.get("slot") in slots and any(w in kw or kw in w for w in words if kw)
    _, redo, need = exp                                  # resolve면 다시 짤 요일·필요 단어 (redo가 None이면 요일은 확인 안 함)
    got = set(act.get("redo_days") or [])                # 모델이 적은 다시 짤 요일
    keep = set(act.get("keep_days") or [])               # 모델이 적은 그대로 둘 요일
    if not got and keep:                                 # HTML과 같은 방식으로 뒤집기
        got = set(DAYS) - keep
    if got == set(DAYS):                                 # 5일 전부 = 전체
        got = set()
    if redo is not None and got != redo:                 # 다시 짤 요일이 다르면 오답
        return False
    if set(act.get("exclude_keywords") or []) & set(act.get("prefer_keywords") or []):  # 같은 단어를 빼고/넣으면
        return False                                     # 모순이라 오답
    if need is None:                                     # 필요한 단어가 없으면 정답
        return True
    needs = need if isinstance(need, list) else [need]   # 확인할 조건 (여러 개면 모두 맞아야 함)
    for field, words in needs:                           # exclude 또는 prefer, 단어 후보
        got_words = " ".join(act.get(f"{field}_keywords") or [])  # 모델이 쓴 단어들
        if not any(w in got_words for w in words):       # 하나도 없으면 오답
            return False
    return True


# 모델 답 전체 채점 (○ 전부 맞음 / △ 일부 맞음 / × 틀림)
def grade(acts, expected):
    hit = sum(any(match(a, e) for a in acts) for e in expected)  # 맞춘 정답 개수
    if hit == len(expected) and len(acts) == len(expected):      # 개수까지 딱 맞으면 ○
        return "○"
    return "△" if hit else "×"                           # 하나라도 맞으면 △, 아니면 ×


# 시험 실행 (tests: 시험 목록, tag: 결과 파일 이름에 붙일 말)
def run(tests, tag="dev"):
    rows = []                                            # CSV에 쓸 결과
    for model in MODELS:                                 # 모델마다
        print(f"\n===== {model} =====")
        groups = list(dict.fromkeys(t[0] for t in tests))  # 묶음 이름 (순서 유지)
        score = {g: {"raw": {"○": 0, "△": 0, "×": 0}, "fix": {"○": 0, "△": 0, "×": 0}} for g in groups}
        tok_in, tok_out = [], []                         # 토큰 기록 (첫 요청은 모델 불러오기라 따로 봄)
        times = []                                       # 시간 기록
        last_group = None                                # 묶음 바뀌는 곳 표시용
        for i, (group, req, expected) in enumerate(tests, 1):
            if group != last_group:                      # 묶음이 바뀌면 구분선
                print(f"  ----- {group} -----")
                last_group = group
            ctx = "req" if group in ("요청사항", "최종4") else "chat"  # 요청사항 칸 시험인지
            parts = split_req(req) if ctx == "req" else [req]  # 요청사항은 문장 단위로 쪼갬
            t0 = time.perf_counter()                     # 시작 시간
            raws, acts, fixed, pt, et = [], [], [], 0, 0  # 문장별 답 모으기
            try:
                for part in parts:                       # 문장마다 모델 호출 (HTML과 같은 조건)
                    res = ollama.chat(model=model,
                                      messages=[{"role": "user", "content": template.replace("${text}", part)}],
                                      format=SCHEMA, options={"temperature": 0})
                    raw = res["message"]["content"]      # 모델 답 원문
                    try:
                        a = json.loads(raw).get("actions", [])  # 명령 목록
                    except json.JSONDecodeError:         # JSON이 깨졌으면 빈 목록
                        a = []
                    raws.append(raw); acts += a          # 모델 답 그대로 모으기
                    fixed += norm_acts(json.loads(json.dumps(a)), part, ctx)  # 문장별 안전장치
                    pt += res.get("prompt_eval_count", 0); et += res.get("eval_count", 0)
            except ollama.ResponseError as e:            # 모델이 없으면 건너뜀
                print(f"  모델을 찾을 수 없어 건너뜀 ({e.error}) → 받으려면: ollama pull {model}")
                break
            sec = time.perf_counter() - t0               # 걸린 시간(초)
            raw = " | ".join(raws)                        # 출력용 원문
            g_raw = grade(acts, expected)                # 모델 답 그대로 채점
            final = norm_acts(fixed, req, ctx) if ctx == "req" else norm_acts(acts, req, ctx)  # HTML과 같은 순서로 안전장치
            g_fix = grade(final, expected)               # 코드 안전장치 적용 후 채점 (HTML에서 실제로 실행되는 것)
            score[group]["raw"][g_raw] += 1              # 집계
            score[group]["fix"][g_fix] += 1              # 집계
            if i > 1:                                    # 첫 요청(모델 불러오기) 제외하고 평균용 기록
                tok_in.append(pt); tok_out.append(et); times.append(sec)
            mark = g_raw if g_raw == g_fix else f"{g_raw}→{g_fix}"  # 안전장치로 바뀌면 화살표로 표시
            print(f"{i:2}. {mark} {sec:5.1f}초 | {req}\n      → {raw}")
            rows.append([HTML.name, model, group, i, req, g_raw, g_fix, round(sec, 2), pt, et, raw])
        else:                                            # 끝까지 돌았으면 요약
            for g, sc in score.items():
                n = sum(sc["raw"].values())
                print(f"  [{g}] 모델 답 그대로 ○{sc['raw']['○']} △{sc['raw']['△']} ×{sc['raw']['×']}"
                      f"  |  안전장치 후 ○{sc['fix']['○']} △{sc['fix']['△']} ×{sc['fix']['×']}  (총 {n}개)")
            if times:                                    # 평균 시간·토큰
                print(f"  평균 {sum(times)/len(times):.2f}초 / 요청 1번에 로컬 토큰 평균 입력 {sum(tok_in)/len(tok_in):.0f} + 출력 {sum(tok_out)/len(tok_out):.0f} (Claude 사용량 0)")
    out = Path(__file__).parent / f"eval_{tag}_{datetime.now():%Y-%m-%d_%H%M}.csv"  # 날짜 붙인 파일 이름
    with open(out, "w", encoding="utf-8-sig", newline="") as f:  # 엑셀에서 한글 안 깨지게
        w = csv.writer(f)
        w.writerow(["HTML", "모델", "묶음", "번호", "요청", "채점(모델 답)", "채점(안전장치 후)", "초", "입력 토큰", "출력 토큰", "모델 답"])
        w.writerows(rows)
    print(f"\n저장: {out}")


# 이 파일을 직접 실행하면 개발용 시험 40개를 돌림
if __name__ == "__main__":
    run(TESTS, tag="dev")
