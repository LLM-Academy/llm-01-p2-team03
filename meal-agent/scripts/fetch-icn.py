# 8단계: 미국 ICN Child Nutrition Recipe Box 의 공개 목록 주소(wp-json)에서 레시피의 사실 정보만 모은다 (2026-12-15).
# 모으는 것: 이름, 주소, 몇 인분, 재료 묶음(이름·무게·부피·메모), 영양 표, 분류 이름. 조리 순서·소개 글은 옮기지 않는다.
# 실행: python -I scripts/fetch-icn.py data/sources/icn_cnrb_pages
import io, json, os, sys, time, urllib.request

out_dir = sys.argv[1]
os.makedirs(out_dir, exist_ok=True)
base = 'https://theicn.org/cnrb/wp-json/wp/v2/wprm_recipe?per_page=50&page='
rows, page, total = [], 1, None
while True:
  req = urllib.request.Request(base + str(page), headers={'User-Agent': 'Mozilla/5.0'})
  with urllib.request.urlopen(req, timeout=120) as res:
    total = res.headers.get('X-WP-Total'); pages = int(res.headers.get('X-WP-TotalPages') or 1)
    data = json.loads(res.read().decode('utf-8'))
  for d in data:
    rc = d.get('recipe') or {}
    rows.append({
      'id': d.get('id'), 'url': d.get('link'), 'modified': d.get('modified'), 'name': rc.get('name'),
      'servings': rc.get('servings'), 'servings_unit': rc.get('servings_unit'),
      'ingredients': [{'group': g.get('name'), 'items': [{'name': x.get('name'), 'weight': x.get('amount'), 'measure': x.get('unit'), 'notes': x.get('notes')} for x in g.get('ingredients', [])]} for g in (rc.get('ingredients') or [])],
      'nutrition': rc.get('nutrition'),
      'tags': {k: [t.get('name') for t in v] for k, v in (rc.get('tags') or {}).items() if v},
    })
  print(page, pages, len(rows), total, flush=True)
  if page >= pages: break
  page += 1; time.sleep(2)
with io.open(os.path.join(out_dir, 'recipes.jsonl'), 'w', encoding='utf-8') as fo:
  for r in rows: fo.write(json.dumps(r, ensure_ascii=False) + '\n')
print('저장', len(rows), '서버가 알려 준 전체', total)
