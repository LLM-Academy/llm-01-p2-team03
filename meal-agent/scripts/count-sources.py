# 8단계: 받은 출처 파일의 건수를 센다 (2026-12-15). 원본은 고치지 않고 읽기만 한다. zip 은 풀지 않고 안에서 읽는다.
# 실행: python -I scripts/count-sources.py data/sources data/yori_ingredients.json
import csv, io, json, sys, zipfile, collections, os

src, cat_path = sys.argv[1], sys.argv[2]
out = {}

# 1) 한국해양수산연수원 레시피DB (재료 한 줄 = 한 행)
p = os.path.join(src, 'kimft_recipe_db', 'recipe_db_20261015.csv')
rows = list(csv.DictReader(io.open(p, encoding='utf-8-sig')))
cat = json.load(io.open(cat_path, encoding='utf-8'))['ingredients']
by = collections.defaultdict(list)
for r in rows: by[r['레시피 아이디']].append(r)
names = collections.Counter(r['레시피'].strip() for r in rows)
linked = [n for n in names if n in cat]
bad_qty = [r for r in rows if not r['용량'].replace('.', '', 1).isdigit()]
full = [k for k, v in by.items() if all(x['레시피'].strip() in cat for x in v)]
out['kimft'] = {
  '열': list(rows[0].keys()), '행': len(rows), '레시피': len(by),
  '메뉴분류': dict(collections.Counter(v[0]['메뉴분류'] for v in by.values())),
  '단위': dict(collections.Counter(r['단위'] for r in rows)),
  '용량이 숫자가 아닌 행': len(bad_qty),
  '레시피당 재료 수(최소·최대)': [min(map(len, by.values())), max(map(len, by.values()))],
  '재료 이름 종류': len(names),
  '급식 재료 목록과 이름이 글자 그대로 같은 종류': len(linked),
  '같은 이름이 없는 종류(판정 불가)': len(names) - len(linked),
  '재료 줄 기준 연결': sum(names[n] for n in linked),
  '재료가 모두 연결된 레시피': len(full),
  '설탕·물엿·고추장 등 당 양념 줄': sum(c for n, c in names.items() if any(k in n for k in ['설탕', '물엿', '올리고당', '고추장', '굴소스', '케찹', '케첩'])),
  '연결 안 된 이름 예': [n for n, _ in names.most_common() if n not in cat][:25],
}

# 2) USDA FoodData Central (zip 안의 csv 를 그대로 읽는다)
def fdc(folder):
  d = os.path.join(src, folder)
  z = zipfile.ZipFile(os.path.join(d, [f for f in os.listdir(d) if f.endswith('.zip')][0]))
  def rd(name):
    m = [n for n in z.namelist() if n.endswith('/' + name) or n == name]
    return list(csv.DictReader(io.TextIOWrapper(z.open(m[0]), encoding='utf-8-sig'))) if m else None
  food = rd('food.csv'); nut = rd('nutrient.csv'); fn = rd('food_nutrient.csv')
  sugar = [n for n in nut if 'sugar' in n['name'].lower()]
  sid = {n['id'] for n in sugar} | {n.get('nutrient_nbr', '') for n in sugar}
  with_sugar = {r['fdc_id'] for r in fn if r['nutrient_id'] in sid}
  return {
    'zip 안 파일 수': len(z.namelist()), '풀었을 때 크기(MB)': round(sum(i.file_size for i in z.infolist()) / 1e6, 1),
    'food.csv 행': len(food), '자료 종류별': dict(collections.Counter(r['data_type'] for r in food)),
    '영양소 종류': len(nut), '성분값 행': len(fn),
    '당류 관련 영양소': [f"{n['id']}:{n['name']}" for n in sugar],
    '당류 값이 있는 식품': len(with_sugar),
  }
out['usda_foundation'] = fdc('usda_fdc_foundation')
out['usda_sr_legacy'] = fdc('usda_fdc_sr_legacy')
sys.stdout.reconfigure(encoding='utf-8')
print(json.dumps(out, ensure_ascii=False, indent=1))
