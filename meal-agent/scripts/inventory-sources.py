# 8단계: data/sources 아래 폴더별로 파일 수·크기·형식을 세고, CSV·JSON 은 행 수도 센다 (2026-12-15). 읽기만 한다.
# 실행: python -I scripts/inventory-sources.py data/sources
import csv, io, json, os, sys, zipfile
src = sys.argv[1]; sys.stdout.reconfigure(encoding='utf-8'); csv.field_size_limit(10**9)
def rows_csv(p):
  for enc in ('utf-8-sig', 'cp949'):
    try:
      with io.open(p, encoding=enc, newline='') as f: return sum(1 for r in csv.reader(f) if any(c.strip() for c in r)) - 1
    except Exception: pass
  return None
tot_f = tot_b = 0
for d in sorted(os.listdir(src)):
  dp = os.path.join(src, d)
  if not os.path.isdir(dp): continue
  files = [os.path.join(r, f) for r, _, fs in os.walk(dp) for f in fs]
  size = sum(os.path.getsize(f) for f in files); tot_f += len(files); tot_b += size
  ext = {}
  for f in files: e = os.path.splitext(f)[1].lower(); ext[e] = ext.get(e, 0) + 1
  note = []
  for f in files:
    head = open(f, 'rb').read(4); e = os.path.splitext(f)[1].lower(); b = os.path.basename(f)
    if e == '.csv' and head[:2] == b'PK': note.append(f'{b}: 확장자는 CSV 인데 압축 파일(안에 {len(zipfile.ZipFile(f).namelist())}개)')
    elif e == '.csv' and os.path.getsize(f) < 40e6: note.append(f'{b}: {rows_csv(f)}행')
    elif e == '.jsonl': note.append(f'{b}: {sum(1 for _ in io.open(f, encoding="utf-8"))}줄')
    elif e == '.zip': z = zipfile.ZipFile(f); note.append(f'{b}: zip 안 {len(z.namelist())}개, 풀면 {round(sum(i.file_size for i in z.infolist())/1e6,1)} MB')
  if d == 'themealdb':
    ids = set()
    for f in files:
      for m in (json.load(io.open(f, encoding='utf-8')).get('meals') or []): ids.add(m['idMeal'])
    note = [f'음식 {len(ids)}건(중복 없이)']
  print(f'{d} | 파일 {len(files)} | {size} 바이트 | {ext} | ' + ' ; '.join(note[:4]))
print('합계 폴더별 파일', tot_f, '바이트', tot_b)
