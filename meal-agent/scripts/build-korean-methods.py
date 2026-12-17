# 국내 조리 순서 자료를 뼈대 레시피로 쓸 수 있게 정리한다 (2026-12-16, 실패노트 74번).
# 입력: 농정원 고수요리비법(data.go.kr 15050910, 제한 없음), 한식진흥원 한식 정밀레시피 밥류(data.go.kr 15142529, 공공누리 1유형)
# 출력: data/korean_methods.json
# - 농정원 재료에는 "가래떡 180kg" 같은 잘못된 양이 있어 양을 지우고 이름만 남긴다. 순서와 조리 글에 적힌 시간만 쓴다.
# - 몇 인분인지 적혀 있지 않은 것이 대부분이라 모두 "가정 분량이 섞임"으로 표시한다.
# 실행: meal-agent 에서  python -I scripts/build-korean-methods.py
import csv, html, io, json, re, zipfile

FARM = "data/sources/datagokr_15050910/datagokr_15050910.csv"
RICE = "data/sources/hansik_precise_rice/datagokr_15142529.hwpx"
# 건강 효과를 말하는 문장은 옮기지 않는다 (프로젝트 규칙)
HEALTH = re.compile(r"혈당|당뇨|다이어트|예방|치료|효능|성인병|항암|고혈압|치유|소화를|기능을 강화")


def clean(s):
    s = html.unescape(html.unescape(re.sub(r"<[^>]+>", "\n", s)))
    return re.sub(r"\s*\n\s*", "\n", re.sub(r"[ \t\xa0]+", " ", s)).strip()


def numbered(text):
    """줄이나 번호로 나뉜 글을 '1 … 2 …' 꼴로 바꾼다. 글 안의 ①②는 '1번' 으로 바꿔 단계 번호와 섞이지 않게 한다"""
    text = re.sub(r"[❶-❿➊-➓①-⑮]\s*(?=(?:의|에|을|를|과|와|이|가|은|는|로)\b)", lambda m: f"앞의 {ord(m[0][0]) % 10 or 10}번 재료", text)
    text = re.sub(r"(1[3-9]\d|2[0-4]\d)\s*(?:도(?!리)|℃)", r"\1°C", text)
    parts = [x for x in re.split(r"\n|(?:^|(?<=[.다요\s]))(?:\d{1,2}\s*[.)](?!\d)|[❶-❿➊-➓①-⑮㉠-㉻]|ㅁ|■|●)\s*", text) if x and len(x.strip()) > 4]
    parts = [re.sub(r"^(?:[ㅁ□,\s]|\d{1,2}\s*[.,)](?!\d))+\s*", "", x.strip()) for x in parts]
    # 번호 없이 이어 쓴 글은 문장마다 나눈다
    if len(parts) < 2:
        parts = [x.strip() for x in re.split(r"(?<=[다요죠])\s*[.!]+\s*", " ".join(parts)) if len(x.strip()) > 4]
    out = []
    for x in parts:
        # "①의 쇠고기" 처럼 앞 단계를 부르는 번호에서 잘린 것은 앞에 붙인다
        if out and re.match(r"(?:의|에|을|를|과|와|번)\s", x):
            out[-1] += " 앞의 재료" + x
        elif not HEALTH.search(x):
            out.append(x)
    return out


def names(text):
    """'양파 800g, (양념) 간장 5큰술' → 양파, 간장. 양은 지운다"""
    text = re.sub(r"[\[(（<]?\s*(?:양념장?|소스|재료|주재료|부재료|튀김옷|밑간|육수|양 념)\s*[\])）>]?\s*[:：]?", ",", text)
    out = []
    for x in re.split(r"[,，、·\n/ㆍ]", text):
        x = re.sub(r"\([^)]*\)|[\[\]<>()]", " ", x)
        x = re.split(r"\s*(?:\d|½|¼|⅓|¾|약간|적당량|조금|각각|씩)", x.strip())[0].strip(" :.-")
        if 1 <= len(x) <= 12 and x not in out:
            out.append(x)
    return out


def farm():
    b = open(FARM, "rb").read()
    try:
        t = b.decode("utf-8-sig")
    except UnicodeDecodeError:
        t = b.decode("cp949", "replace")
    csv.field_size_limit(10**9)
    out, drop = [], {"칸이 안 나뉨": 0, "순서나 재료가 짧음": 0, "단계가 2개 미만": 0, "후식·음료·김치": 0}
    for n, r in enumerate(csv.DictReader(io.StringIO(t)), 1):
        p = [x.strip() for x in clean(r["내용"]).split("||")]
        name = clean(r["제목"]).strip("~ ")
        if len(p) < 4:
            drop["칸이 안 나뉨"] += 1
        elif len(p[2]) <= 60 or len(p[3]) <= 15:
            drop["순서나 재료가 짧음"] += 1
        elif re.search(r"케이크|케익|쿠키|빵|머핀|음료|주스|쥬스|정과|산자|김치|깍두기|파이|푸딩|젤리|타르트|강정&|셔벗|샤베트|경단|화채|식혜|수정과|라떼|아이스", name):
            drop["후식·음료·김치"] += 1
        else:
            steps = numbered(p[2])
            if len(steps) < 2:
                drop["단계가 2개 미만"] += 1
                continue
            out.append({"id": f"농정원 {n}", "name": name, "where": "농정원 고수요리비법 (data.go.kr 15050910, 가정 분량이 섞임)", "ingredients": names(p[3]), "steps": steps})
    return out, drop


def rice():
    z = zipfile.ZipFile(RICE)
    out = []
    for f in z.namelist():
        m = re.match(r"(\d+)\.\s*(.+)\.hwpx$", f)
        q = zipfile.ZipFile(io.BytesIO(z.read(f)))
        t = "\n".join(re.sub(r"<[^>]+>", "", re.sub(r"</hp:p>", "\n", q.read(s).decode("utf-8", "replace"))) for s in sorted(q.namelist()) if re.search(r"section\d+\.xml$", s))
        t = re.sub(r"\s*\n\s*", "\n", html.unescape(t))
        head, _, body = t.partition("조리법\n준비하기")
        # 재료표: 이름 다음 줄이 원산지다
        ls = head.split("\n")
        ing = []
        for a, o in zip(ls, ls[1:]):
            if re.search(r"국산|외국산|중국산|산\)", o) and re.fullmatch(r"[가-힣 ()]{1,12}", a) and a not in ing and "산" != a[-1:]:
                ing.append(a)
        body = body.partition("\n담기\n")[0]
        steps = []
        for line in body.split("\n"):
            s = re.match(r"\d{1,2}\.\s*(.*[가-힣].*)", line.strip())
            if s:
                steps.append(s[1].strip())
            elif steps and re.match(r"^(?:볶음 |비빔 )?양념장\s*:", line.strip()):
                steps[-1] += " " + re.sub(r"\([^)]*\)", "", line.strip())
        out.append({"id": f"정밀 {m[1]}", "name": m[2].strip(), "where": "한식진흥원 한식 정밀레시피 (data.go.kr 15142529, 공공누리 1유형, 4인분 안팎의 가정 분량)", "ingredients": ing, "steps": steps})
    return sorted(out, key=lambda x: int(x["id"].split()[1]))


a, drop = farm()
b = rice()
json.dump({"설명": "국내 조리 순서. 재료의 양은 믿을 수 없어 지웠다. 시험 조리로 확인한 값이 아니다", "뺀 것": drop, "레시피": a + b}, open("data/korean_methods.json", "w", encoding="utf-8"), ensure_ascii=False, indent=0)
tm = lambda r: bool(re.search(r"\d+\s*(?:~\s*\d+)?\s*(?:분|시간)(?!의|량)", " ".join(r["steps"])))
print("농정원", len(a), "시간 있음", sum(map(tm, a)), "뺀 것", drop, "| 정밀", len(b), "시간 있음", sum(map(tm, b)), "단계 없음", [x["name"] for x in b if len(x["steps"]) < 3])
