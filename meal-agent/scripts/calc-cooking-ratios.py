# 요리 종류별 재료 비율 계산 (조리 근거 조사 1단계, 라4). 2026-12-16
# 국내 급식(1인 g)과 미국 군 급식(HPRC, 무게가 모두 적힌 것)을 따로 계산한다. 합쳐 평균 내지 않는다.
# 기준: 양념·기름·가루·물을 뺀 나머지 재료(건더기) 100 g당 양념 g. 그 양념을 쓴 레시피만 센다.
# 실행: python -I scripts/calc-cooking-ratios.py data
import json, re, sys, os, collections
D = sys.argv[1]
MIN_N = 10  # 이보다 적으면 범위를 내지 않는다

def q(v, p):
    v = sorted(v); i = (len(v) - 1) * p; a = int(i); b = min(a + 1, len(v) - 1)
    return round(v[a] + (v[b] - v[a]) * (i - a), 2)
def stat(v):
    return {"건수": len(v), "하위25%": q(v, .25), "중앙값": q(v, .5), "상위25%": q(v, .75)} if len(v) >= MIN_N else {"건수": len(v), "판정": "건수 부족"}

# ── 국내 급식 ──
KO = [("고추장", r"고추장(?!아찌)"), ("된장", r"된장"), ("간장", r"간장"),
      ("소금", r"(?<!깨)소금$|(?<!깨)소금,|호렴"), ("설탕", r"설탕"), ("물엿류", r"물엿|올리고당|조청"),
      ("식초", r"식초"), ("전분", r"전분"), ("굴소스", r"굴소스"), ("두반장", r"두반장"),
      ("참기름·들기름", r"참기름|들기름"), ("식용유", r"식용유|고추씨기름|올리브유|콩기름"),
      ("고춧가루", r"고추가루|고춧가루"), ("마늘", r"(깐|간|통|다진)마늘"), ("생강", r"생강"),
      ("맛술·청주", r"맛술|미림|미향|청주|정종"), ("후추", r"후추"), ("조미료", r"미원|다시다|맛나"),
      ("깨", r"깨소금|참깨"), ("가루", r"밀가루|튀김가루|부침가루|빵가루")]
def ko_group(n):
    for g, p in KO:
        if re.search(p, n): return g
recs = [r for r in json.load(open(os.path.join(D, "yori_nutrition.json"), encoding="utf-8")).values() if not r["exclude"]]
ko = collections.defaultdict(lambda: collections.defaultdict(list)); cnt = collections.Counter(); skipped = 0
for r in recs:
    s = collections.Counter(); base = 0.0
    for n, g in r["grams"].items():
        k = ko_group(n)
        if k: s[k] += g
        else: base += g
    if base < 10: skipped += 1; continue
    cnt[r["typ"]] += 1
    s["설탕+물엿류"] = s["설탕"] + s["물엿류"]
    for k, g in s.items():
        if g > 0: ko[r["typ"]][k].append(100 * g / base)
korea = {t: {"레시피": cnt[t], "양념": {k: stat(v) for k, v in sorted(ko[t].items(), key=lambda x: -len(x[1]))}} for t in sorted(cnt, key=lambda x: -cnt[x])}

# ── 미국 군 급식 ──
def num(s):
    s = s.replace("⅔","-2/3").replace("⅓","-1/3").replace("½","-1/2").replace("¼","-1/4").replace("¾","-3/4").replace("⅛","-1/8").replace("⅜","-3/8").replace("⅝","-5/8").replace("⅞","-7/8").replace("--","-").strip("- ")
    t = 0.0
    for x in re.split(r"[-\s]+", s):
        if "/" in x: a, b = x.split("/"); t += float(a) / float(b)
        elif x: t += float(x)
    return t
def grams(w):
    t = 0.0; found = False
    for a, u in re.findall(r"([\d./⅔⅓½¼¾⅛⅜⅝⅞\-\s]+)\s*(lbs?|oz|kg|g)\b", w or ""):
        try: t += num(a) * {"l": 453.592, "o": 28.3495, "k": 1000, "g": 1}[u[0]]; found = True
        except ValueError: return None
    return t if found else None
US = [("전분", r"CORNSTARCH|STARCH"), ("간장", r"SOY SAUCE"), ("소금", r"^SALT"), ("설탕", r"^SUGAR(?! COOKIE)|^SYRUP|^MAPLE SYRUP|^HONEY(?!DEW)"),
      ("식초", r"VINEGAR"), ("물·육수", r"^WATER\b(?! CHESTNUT)|BROTH|STOCK"), ("우유·크림", r"^MILK(?!.*DRY)|^CREAM, (HEAVY|LIGHT|WHIP)|^HALF AND HALF"),
      ("기름·버터", r"^OIL|SHORTENING|^BUTTER(?!MILK)|MARGARINE|COOKING SPRAY"), ("밀가루", r"^FLOUR"),
      ("마늘·향신료", r"GARLIC|^PEPPER, ?(BLACK|WHITE|RED)|CUMIN|OREGANO|THYME|BASIL|PAPRIKA|CHILI POWDER|GINGER|BAY|CINNAMON|ONION POWDER|PARSLEY")]
def us_group(n):
    for g, p in US:
        if re.search(p, n): return g
h = [json.loads(l) for l in open(os.path.join(D, "sources/hprc_afrs_pages/recipes.jsonl"), encoding="utf-8") if l.strip()]
us = collections.defaultdict(lambda: collections.defaultdict(list)); uc = collections.Counter(); sauce = []; bad = 0; used = 0
for x in h:
    rows = [(r[0].upper().strip(), grams(r[2]) if len(r) > 2 else None) for t in x["ingredients"] for r in t if r and r[0].strip()]
    if not rows or any(g is None for _, g in rows): bad += 1; continue
    used += 1
    s = collections.Counter(); base = 0.0
    for n, g in rows:
        k = us_group(n)
        if k: s[k] += g
        else: base += g
    cat = x["meta"][1] if len(x["meta"]) > 1 else "?"
    liq = s["물·육수"] + s["우유·크림"] + s["간장"] + s["식초"]
    if s["전분"] and liq: sauce.append({"id": x["id"], "name": x["name"], "cat": cat, "starch": round(s["전분"]), "liquid": round(liq), "pct": round(100 * s["전분"] / liq, 2), "flour": s["밀가루"] > 0, "base": round(base)})
    if base < 1000: continue
    uc[cat] += 1
    for k, g in s.items(): us[cat][k].append(100 * g / base)
usa = {c: {"레시피": uc[c], "양념": {k: stat(v) for k, v in sorted(us[c].items(), key=lambda x: -len(x[1]))}} for c in sorted(uc, key=lambda x: -uc[x])}
noflour = [z["pct"] for z in sauce if not z["flour"]]
out = {"설명": "건더기(양념·기름·가루·물을 뺀 재료) 100 g당 양념 g. 그 양념을 쓴 레시피만 셈. 건수 10 미만은 범위를 내지 않음.",
       "계산일": "2026-12-16", "계산코드": "scripts/calc-cooking-ratios.py",
       "국내급식": {"대상": len(recs), "건더기 10 g 미만이라 뺀 수": skipped, "조리유형": korea},
       "미국군급식": {"주의": "비교용. 국내 기준으로 쓰지 않는다. 같은 양을 100인분 무게에서 계산했다.", "대상": used, "무게를 다 읽지 못해 뺀 수": bad, "분류": usa,
                 "전분_대_액체(%)": {"설명": "전분 ÷ (물·육수+우유·크림+간장+식초) × 100. 과일즙·토마토·채소에서 나오는 물은 빠져 있어 실제 농도보다 높게 나온다", "밀가루 없는 것": stat(noflour)}}}
json.dump(out, open(os.path.join(D, "cooking_ratios.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
for t in ["볶음","조림","튀김,구이","밥","무침,젓갈","찜","면,빵,분식"]:
    print("##", t, korea[t]["레시피"]); print("  ", {k: (v["건수"], v.get("하위25%"), v.get("중앙값"), v.get("상위25%")) for k, v in korea[t]["양념"].items()})
print("US", used, bad, skipped, out["미국군급식"]["전분_대_액체(%)"])
for c in list(usa)[:3]: print(c, {k: (v["건수"], v.get("중앙값")) for k, v in usa[c]["양념"].items()})
for z in sorted([z for z in sauce if not z["flour"]], key=lambda z: z["pct"])[::12]: print(z)
bad_w = collections.Counter(r[2] for x in h for t in x["ingredients"] for r in t if len(r) > 2 and r[2] and grams(r[2]) is None); print(bad_w.most_common(8))
