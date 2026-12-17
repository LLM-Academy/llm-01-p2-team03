# 조리 시간·온도·물의 근거로 쓸 조리법 카드를 만든다 (2026-12-16, 실패노트 68번).
# 입력: 미군 TM 10-412(2003) PDF의 글자층(쪽마다 카드 1장, 100인분), 농촌진흥청 한식요리정보(data.go.kr 15137355, 1~2인분)
# 출력: data/method_cards.json
# - lb·oz는 kg·g으로, °F는 °C로 바꾼다. 무게를 못 읽은 재료는 이름만 남긴다.
# - 미군 위생 온도(CCP 문장)는 국내 기준(75°C·85°C)보다 낮은 것이 있어 모두 지운다. 카드에 남는 온도는 조리 온도뿐이다.
# 실행: meal-agent 에서  python scripts/build-method-cards.py
import collections, csv, io, json, re, zipfile
import pymupdf

PDF = "data/sources/us_army_afrs/TM_10-412_Armed_Forces_Recipe_Service_2003.pdf"
RDA = "data/sources/rda_hansik_cooking/datagokr_15137355.CSV"
HEAD = re.compile(r"^(.*?)\s*No\.\s*([A-Z])\s*(\d{3})\s*(\d{2})$")
WEIGHT = re.compile(r"^(<?[\d\-/]+)\s*(lbs?|oz)$", re.I)


def num(s):
    """'20-7/8' → 20.875"""
    total = 0.0
    for part in s.lstrip("<").split("-"):
        if "/" in part:
            a, b = part.split("/")
            total += float(a) / float(b)
        elif part:
            total += float(part)
    return total


def celsius(text):
    return re.sub(r"\b(\d{2,3})(?:\s*(?:F\.?\s*)?(?:to|-)\s*(\d{2,3}))?\s*°?\s*F\b\.?", lambda m: "~".join(str(round((int(x) - 32) * 5 / 9)) for x in m.groups() if x) + "°C", text)


def rows(page):
    """글자를 눈에 보이는 줄로 묶는다 (왼쪽 → 오른쪽)"""
    out = []
    for w in sorted(page.get_text("words"), key=lambda w: ((w[1] + w[3]) / 2, w[0])):
        mid = (w[1] + w[3]) / 2
        if out and abs(out[-1][0] - mid) < 3.5:
            out[-1][1].append(w)
        else:
            out.append((mid, [w]))
    return [sorted(ws, key=lambda w: w[0]) for _, ws in out]


OCR = "data/sources/us_army_afrs/TM_10-412_Armed_Forces_Recipe_Service_2003_djvu.txt"
VALUE = re.compile(r"(\d[\d\-/]*)\s*(?:to\s*(\d[\d\-/]*)\s*)?(minutes?|hours?|seconds?|F\b|lbs?\b|oz\b)")


def values(text):
    """시간·온도·무게 숫자만 뽑는다. OCR 이 숫자 1을 l·I 로 읽은 것은 되돌린다"""
    text = re.sub(r"\b[Il1|][bh]s\b", "lbs", re.sub(r"(?<=[\d\s])[0Oo][zZ]\b", "oz", text))
    text = re.sub(r"(?<![A-Za-z])[lI|](?=[\s\-/\d])|(?<=[\d\-/])[lI](?![A-Za-z])", "1", re.sub(r"\s+", " ", text))
    return {(re.sub(r"\s", "", a), b, u[0]) for a, b, u in VALUE.findall(text)}


def ocr_cards():
    """같은 교범을 archive.org 가 그림에서 따로 읽은 글. 카드 번호로 나눈다"""
    t = open(OCR, encoding="utf-8", errors="replace").read()
    heads = list(re.finditer(r"N[o0]\.?\s*([A-Z])\s*-?\s*(\d{3})\s*(\d{2})\s*$", t, re.M))
    out = collections.defaultdict(str)
    for i, m in enumerate(heads):
        out[m[1] + m[2] + m[3]] += t[m.end() : heads[i + 1].start() if i + 1 < len(heads) else None]
    return out


def army():
    cards, skipped, ocr = [], [], ocr_cards()
    for n, page in enumerate(pymupdf.open(PDF), 1):
        text = page.get_text()
        if "Yield" not in text or "Method" not in text:
            continue
        lines = [(" ".join(w[4] for w in ws), ws) for ws in rows(page)]
        plain = [t for t, _ in lines]
        head = next((HEAD.match(t) for t in plain if HEAD.match(t)), None)
        cut = next((i for i, t in enumerate(plain) if t.strip() == "Method"), None)
        top = next((i for i, t in enumerate(plain) if t.startswith("Ingredient")), None)
        if not head or cut is None or top is None or top > cut:
            skipped.append(n)
            continue
        hi = next(i for i, t in enumerate(plain) if HEAD.match(t))
        name = plain[hi + 1].strip()
        ingredients = []
        col = {w[4]: w[0] for w in lines[top][1]}
        for t, ws in lines[top + 1 : cut]:
            left = " ".join(w[4] for w in ws if w[0] < col.get("Weight", 1e9) - 12).strip()
            mid = " ".join(w[4] for w in ws if col.get("Weight", 0) - 12 <= w[0] < col.get("Measure", 1e9) - 8).strip()
            m = WEIGHT.match(mid)
            g = None if not m else round(num(m[1]) * (453.592 if m[2].lower().startswith("lb") else 28.3495))
            if left:
                ingredients.append({"name": left, "g": g})
        method = " ".join(plain[cut + 1 :])
        method = re.sub(r"\s+", " ", method)
        # 중심온도·보온 온도 문장만 지운다. 재우기·냉장 같은 지시는 CCP 표시만 떼고 남긴다
        method = re.sub(r"(?:CC[PF]:?\s*)?(?:Internal t|T)emperature must (?:reach|register)[^.]*?F\.?(?: or higher)? for 15 seconds\.?", "", method)
        method = re.sub(r"(?:CC[PF]:?\s*)?Hold (?:for service )?at \d{3} ?F\. or higher(?: for (?:use in Step \d+|service)| until served)?\.?", "", method)
        method = re.sub(r"CC[PF]:?\s*", "", method)
        method = re.sub(r"\s+\d{1,2}\s*$", "", re.sub(r"\s+", " ", celsius(method)))
        method = re.sub(r"(?:Internal t|T)emperature[^.]*must (?:reach|register) \d+°C[^.]*\.?\s*", "", method).strip()
        y = re.search(r"Yield\s+(\d+)", re.sub(r"\s+", " ", text))
        cards.append({"id": f"미군 {head[2]}{head[3]}{head[4]}", "name": name, "group": head[2], "servings": int(y[1]) if y else None, "where": f"TM 10-412 (2003) PDF {n}쪽", "ingredients": ingredients, "method": method, "checked": (key := head[2] + head[3] + head[4]) in ocr and values(text) <= values(ocr[key])})
    return cards, skipped


def rda():
    z = zipfile.ZipFile(RDA)
    for i in z.infolist():
        b = z.read(i)
        try:
            s = b.decode("utf-8-sig")
        except UnicodeDecodeError:
            s = b.decode("cp949", "ignore")
        r = list(csv.reader(io.StringIO(s)))
        if "요리방법" in r[0] and "재료" in r[0]:
            h = {k: j for j, k in enumerate(r[0])}
            # 열이 어긋난 행(재료 칸이 비었거나 방법이 없는 것)은 뺀다
            return [{"id": f"한식 {q[h['식품코드']]}", "name": q[h["한식이름"]], "group": "한식", "servings": None, "where": "농촌진흥청 한식요리정보 (가정 분량)", "ingredients": [{"name": x.strip(), "g": None} for x in q[h["재료"]].split("_") if x.strip()], "method": q[h["요리방법"]].replace("_", " ")} for q in r[1:] if q[h["재료"]].strip() and q[h["요리방법"]].strip()]
    raise SystemExit("농촌진흥청 요리 표를 찾지 못함")


def kimft():
    """한국해양수산연수원 급식 레시피: 1인 g 과 조리 순서. 시간·온도는 거의 없다"""
    def read(p):
        b = open(p, "rb").read()
        try:
            return list(csv.reader(io.StringIO(b.decode("utf-8-sig"))))[1:]
        except UnicodeDecodeError:
            return list(csv.reader(io.StringIO(b.decode("cp949", "ignore"))))[1:]
    made = {}
    for r in read("data/sources/kimft_recipe_db/recipe_db_20261015.csv"):
        made.setdefault(r[0].strip(), {"name": r[1].strip().replace("상궈", "샹궈"), "ingredients": [], "steps": []})["ingredients"].append({"name": " ".join(x.strip() for x in r[3:6]), "g": None})
    for r in read("data/sources/kimft_cook_steps/datagokr_15172114.csv"):
        if r[0].strip() in made:
            made[r[0].strip()]["steps"].append(r[6].strip().rstrip("."))
    return [{"id": f"급식 {k}", "name": v["name"], "group": "국내급식", "servings": 1, "where": "한국해양수산연수원 급식 레시피 (data.go.kr 15172116·15172114)", "ingredients": v["ingredients"], "method": " ".join(f"{i} {s}." for i, s in enumerate(v["steps"], 1))} for k, v in made.items() if v["steps"] and k != "16"]  # 16번은 1인 g 이 아니라 전체 양이 적혀 있다


cards, skipped = army()
ko = rda() + kimft()
ids = [c["id"] for c in cards + ko]
dup = {i for i in ids if ids.count(i) > 1}
if dup:
    # 같은 번호가 두 쪽에 있으면 쪽수가 앞선 것만 쓴다
    seen, keep = set(), []
    for c in cards:
        if c["id"] not in seen:
            keep.append(c)
        seen.add(c["id"])
    cards = keep
out = {"설명": "조리 시간·온도·물의 참고 카드. 시험 조리로 확인한 값이 아니다. 미군 위생 온도(CCP)는 지웠다", "못 읽은 쪽": skipped, "카드": cards + ko}
open("data/method_cards.json", "w", encoding="utf-8").write(json.dumps(out, ensure_ascii=False, indent=0))
print("미군", len(cards), "한식", len(ko), "못 읽은 쪽", len(skipped), "겹친 번호", len(dup))
print("OCR 과 숫자가 모두 맞음", sum(c["checked"] for c in cards), "안 맞거나 OCR 에 없음", sum(not c["checked"] for c in cards))
print("시간", sum(bool(re.search(r"\d+\s*(?:to\s*\d+\s*)?(?:minute|hour)", c["method"])) for c in cards), "온도", sum("°C" in c["method"] for c in cards), "물", sum(any(i["name"].startswith("WATER") and i["g"] for i in c["ingredients"]) for c in cards), "CCP 남음", sum("CCP" in c["method"] for c in cards), "화씨 남음", sum(bool(re.search(r"\d{3}\s*F\b", c["method"])) for c in cards))
ing = [i for c in cards for i in c["ingredients"]]
print("재료", len(ing), "무게 읽음", sum(i["g"] is not None for i in ing))
