# 팀 데이터(JSON)를 두 화면(HTML) 안에 넣는 스크립트
# 사용법:  py tools\데이터_넣기.py 팀데이터.json
import json                                              # 데이터 읽기·쓰기
import re                                                # HTML 속 데이터 자리 찾기
import sys                                               # 명령줄 인자
from pathlib import Path                                 # 경로

ROOT = Path(__file__).parent.parent                      # 압축 푼 폴더
TARGETS = [ROOT / "agent" / "식단에이전트_v12.html",      # 식단 에이전트 (최적화 + 요청사항·채팅 SLM)
           ROOT / "agent" / "조건입력_SLM_v1.html"]       # 조건 한 줄 입력
SLOTS = {"밥", "국", "주찬", "부찬"}                       # 메뉴 자리 이름


# 형식 검사
def check(d):
    errs, warns = [], []
    menus = d.get("menus")
    if not isinstance(menus, list) or not menus:
        errs.append("menus 가 없거나 비어 있음")
    else:
        for i, m in enumerate(menus):                    # [이름, 자리, 분류, kcal, 탄수화물g, 당류g, 식이섬유g, 나트륨mg]
            if not (isinstance(m, list) and len(m) == 8):
                errs.append(f"menus[{i}] 는 값 8개짜리 목록이어야 함: {m}"); continue
            if m[1] not in SLOTS:
                errs.append(f"menus[{i}] 자리(2번째 값)는 밥/국/주찬/부찬 중 하나여야 함: {m[1]}")
            if not all(isinstance(x, (int, float)) for x in m[3:]):
                errs.append(f"menus[{i}] 4~8번째 값은 숫자여야 함: {m}")
            if len(errs) > 10:
                break
        cnt = {s: sum(1 for m in menus if isinstance(m, list) and len(m) > 1 and m[1] == s) for s in SLOTS}
        for s, n in cnt.items():
            if n < 10:
                warns.append(f"{s} 메뉴가 {n}개뿐 (식단이 단조로워질 수 있음)")
    fruits = d.get("fruits")
    if not isinstance(fruits, list) or not fruits:
        errs.append("fruits 가 없거나 비어 있음")
    else:
        for f in fruits:                                 # {"name", "kcal", "carb", "sugar", "fiber"} (+ g)
            miss = [k for k in ("name", "kcal", "carb", "sugar", "fiber") if k not in f]
            if miss:
                errs.append(f"fruits 항목에 {miss} 없음: {f}"); break
    for k in ("prices", "health"):                       # 식단 에이전트(v12)만 씀
        if k not in d:
            warns.append(f"{k} 없음 → 식단 에이전트의 가격 신호/건강 지표 부분이 동작하지 않을 수 있음 (조건 입력 화면은 상관없음)")
    return errs, warns


def main():
    if len(sys.argv) < 2:
        print("사용법: py tools\\데이터_넣기.py 팀데이터.json"); return
    src = Path(sys.argv[1])
    d = json.loads(src.read_text(encoding="utf-8"))
    errs, warns = check(d)
    for w in warns:
        print("주의:", w)
    if errs:
        print("형식 오류로 넣지 않았습니다:")
        for e in errs:
            print(" -", e)
        return
    js = json.dumps(d, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    pat = re.compile(r'(<script id="data" type="application/json">)(.*?)(</script>)', re.S)
    for t in TARGETS:
        html = t.read_text(encoding="utf-8")
        if not pat.search(html):
            print("데이터 자리를 못 찾음:", t.name); continue
        t.with_suffix(".html.bak").write_text(html, encoding="utf-8")   # 원래 파일은 .bak 으로 남김
        t.write_text(pat.sub(lambda m: m.group(1) + js + m.group(3), html, count=1), encoding="utf-8")
        print("넣음:", t.name)
    (ROOT / "agent" / "식단에이전트_데이터.json").write_text(json.dumps(d, ensure_ascii=False), encoding="utf-8")
    print(f"메뉴 {len(d['menus'])}개, 과일 {len(d['fruits'])}종을 넣었습니다. 브라우저에서 새로고침하세요.")


if __name__ == "__main__":
    main()
