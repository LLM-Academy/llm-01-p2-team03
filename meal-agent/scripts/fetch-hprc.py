# 8단계: 미국 HPRC(Go for Green) 군 급식 레시피 페이지에서 사실 정보만 모은다 (2026-12-15).
# 모으는 것: 이름, 레시피 번호, 분류, 몇 인분, 1인 분량, 재료 표(이름·부피·무게), 영양 표. 조리 순서 글은 옮기지 않는다.
# 실행: python -I scripts/fetch-hprc.py data/sources/hprc_afrs_pages [시작번호] [끝번호]
# 1초에 한 번만 요청한다. 이미 받은 번호는 건너뛴다. 레시피가 아닌 번호가 60번 이어지면 멈춘다.
import html, io, json, os, re, sys, time, urllib.request

out_dir = sys.argv[1]
start = int(sys.argv[2]) if len(sys.argv) > 2 else 1
end = int(sys.argv[3]) if len(sys.argv) > 3 else 6000
os.makedirs(out_dir, exist_ok=True)
out_path = os.path.join(out_dir, 'recipes.jsonl')
log_path = os.path.join(out_dir, 'fetch_log.txt')
done = set()
if os.path.exists(out_path):
  for line in io.open(out_path, encoding='utf-8'):
    done.add(json.loads(line)['id'])

def clean(s):
  return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', s))).strip()

def parse(i, h):
  t = re.search(r'<h1 class="recipe-header__title[^>]*>(.*?)</h1>', h, re.S)
  if not t: return None
  meta = [clean(x) for x in re.findall(r'<span class="d-block">(.*?)</span>\s*(?=<span class="d-block">|</div>)', h, re.S)]
  facts = {clean(k).rstrip(':'): clean(v) for k, v in re.findall(r'<dt>(.*?)</dt>\s*<dd>(.*?)</dd>', h, re.S)}
  tables = []
  for tb in re.findall(r'<table id="ingredientstable-\d+"[^>]*>(.*?)</table>', h, re.S):
    rows = []
    for tr in re.findall(r'<tr>(.*?)</tr>', tb, re.S):
      cells = [clean(c) for c in re.findall(r'<td>(.*?)</td>', tr, re.S)]
      if cells: rows.append(cells)
    tables.append(rows)
  nut = {}
  nt = re.search(r'<table id="nutrientstable">(.*?)</table>', h, re.S)
  if nt:
    for a, b in re.findall(r'nutrient-label[^>]*>(.*?)</span>\s*<span[^>]*>(.*?)</span>', nt.group(1), re.S):
      nut[clean(a)] = clean(b)
  return {'id': i, 'url': f'https://www.hprc-online.org/nutrition/go-green/food/recipes/{i}', 'name': clean(t.group(1)),
          'meta': meta[:4], 'facts': facts, 'ingredients': tables, 'nutrition': nut}

miss = 0
with io.open(out_path, 'a', encoding='utf-8') as fo, io.open(log_path, 'a', encoding='utf-8') as lg:
  for i in range(start, end + 1):
    if i in done: miss = 0; continue
    try:
      req = urllib.request.Request(f'https://www.hprc-online.org/nutrition/go-green/food/recipes/{i}', headers={'User-Agent': 'Mozilla/5.0'})
      h = urllib.request.urlopen(req, timeout=30).read().decode('utf-8', 'replace')
      r = parse(i, h)
    except Exception as e:
      lg.write(f'{i} 오류 {type(e).__name__} {e}\n'); lg.flush(); r = None
    if r and (r['ingredients'] or r['facts']):
      fo.write(json.dumps(r, ensure_ascii=False) + '\n'); fo.flush(); miss = 0
    else:
      miss += 1; lg.write(f'{i} 레시피 아님\n'); lg.flush()
      if miss >= 60: lg.write(f'{i} 에서 멈춤(레시피 아닌 번호 60번 연속)\n'); break
    time.sleep(1)
