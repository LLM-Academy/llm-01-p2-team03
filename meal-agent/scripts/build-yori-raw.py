# yori_nutrition.json → 최종 MVP의 RAW(메뉴·영양) 와 CD(1인 원가) 줄을 만든다 (2026-12-14).
# 역할 규칙은 scripts/build-foods.mjs(식약처 메뉴용)를 레시피 분류(TYP_NAME)에 맞게 옮김. 주재료·단백질은 data/ingredients.json 이름 규칙(lib/ingredients.ts와 같은 방식).
import json,re,statistics,collections,sys
Y=json.load(open('data/yori_nutrition.json',encoding='utf-8'))
D=json.load(open('data/ingredients.json',encoding='utf-8'))['rules']
PROTEIN=re.compile(r'(돼지|소고기|쇠고기|소갈비|소불고기|소양념|소곱창|닭|오리|고기|불고기|갈비|곱창|족발|수육|햄|소세지|소시지|어묵|생선|고등어|삼치|갈치|꽁치|동태|조기|가자미|코다리|북어|대구|도미|아귀|오징어|낙지|주꾸미|쭈꾸미|문어|새우|해물|굴|홍합|두부|달걀|계란|메추리알|육전|동그랑땡|돈가스|돈까스|치킨|탕수육|깐풍기|떡갈비|스테이크|데리야끼|훈제오리|순대|쥐포|미꾸라지|모래집|골뱅이|회무침|홍어|임연수|꽁치|명태|황태|연어|장어|참치|맛살|베이컨|미트볼|함박)')
RICE_EX=re.compile(r'(덮밥|비빔밥|볶음밥|국밥|김밥|초밥|묵밥|주먹밥|알밥|잡채밥|짬뽕밥|라이스|카레|짜장|리조또|오므|/)')
def role(name,typ):
  b=name.replace(' ','')
  if re.search(r'(떡볶이|라볶이)',b):return None
  if typ=='밥':return 'rice' if b.endswith('밥') and not RICE_EX.search(b) else None
  if typ in('국,냉국','찌개,전골','탕'):return 'soup'
  if typ=='김치,절임':
    if re.search(r'물김치|동치미|나박',b):return None
    return 'kimchi' if re.search(r'김치|깍두기|겉절이|섞박지|석박지|소박이',b) else 'side'
  if typ in('볶음','조림','찜','튀김,구이','전,적'):
    if '맛탕' in b:return None
    if re.search(r'(부각|튀각|감자튀김|고구마튀김)',b):return 'side'
    return 'main' if PROTEIN.search(b) else 'side'
  if typ in('무침,젓갈','샐러드','쌈'):return 'main' if re.search(r'(샐러드|냉채)',b) and PROTEIN.search(b) else 'side'
  return None
def ings(name):
  n=name.replace(' ','');out=[]
  for r in D:
    s=n
    for x in r.get('exclude',[]):s='·'.join(s.split(x))
    if any(x in n for x in r.get('notWith',[])) and not any(x in n for x in r.get('strongWords',[])):continue
    if any(w in s for w in r['words']):out.append(r['name'])
  return out
PK={r['name']:r.get('protein') for r in D}
# 화면 이름 정리(2026-12-14): 레시피 관리용 꼬리표는 뗀다. '(소)'(작은 양)·'(묵밥)'(요리 설명)은 둔다.
# 뗀 뒤 같은 이름이 되면 한 메뉴로 묶고 원가 중앙값 레시피 하나를 쓴다(예: 추어탕·추어탕(2)·추어탕(노인용)).
TAG=re.compile(r'\((\d+|\d+[개장]|냉동품|노인용|자율배식|대|완성품)\)')
def clean(n):return re.sub(r'\s+',' ',TAG.sub('',n)).strip()
def prot(ing):
  if any(PK.get(i)=='animal' for i in ing):return 'a'
  if any(PK.get(i)=='plant' for i in ing):return 'p'
  return ''
K=['에너지(kcal)','나트륨(mg)','당류(g)','탄수화물(g)','식이섬유(g)','단백질(g)','지방(g)','포화지방산(g)']
MI=['비타민 A(μg RAE)','티아민(mg)','리보플라빈(mg)','비타민 C(mg)','칼슘(mg)','철(mg)']
by=collections.defaultdict(list);cnt=collections.Counter();excl=collections.Counter()
for code,v in Y.items():
  if v['exclude']:excl[v['exclude']]+=1;continue
  r=role(v['name'],v['typ'])
  if r is None:excl['식단 자리 없음('+v['typ']+')']+=1;continue
  # 김치: '(담금)'은 절일 때 버리는 소금까지 재료량에 들어가 나트륨이 1,500~3,500 mg/그릇으로 나옴 → 뺌.
  # 나트륨 150 mg 미만 김치(부추김치 46, 오이소박이 2)는 양념 재료가 레시피에 없어 값이 맞지 않음 → 뺌.
  if r=='kimchi' and ('(담금)' in v['name'] or v['nut']['나트륨(mg)']<150):excl['김치 값 맞지 않음(담금·양념 없음)']+=1;continue
  by[(r,clean(v['name']))].append(v)
RAW=collections.defaultdict(list);CD={}
for (r,name),vs in sorted(by.items()):
  vs=sorted(vs,key=lambda x:x['price']);v=vs[len(vs)//2]   # 같은 이름이 여럿이면 원가 중앙값 레시피
  n=v['nut'];ing=ings(name)
  rd=lambda x,d=1:round(x,d)
  RAW[r].append([name,rd(n[K[0]]),rd(n[K[1]]),rd(n[K[2]]),rd(n[K[3]]),rd(n[K[4]]),prot(ing),ing,rd(n[K[5]]),rd(n[K[6]]),'c',None,rd(n[K[7]],2),[rd(n[k],3) for k in MI]])
  CD[name]=[round(v['price']),name,'s']
  cnt[r]+=1
print('역할별',dict(cnt),'합계',sum(cnt.values()));print('빠진 레시피',dict(excl),sum(excl.values()))
# 같은 이름이 다른 역할로 두 번 들어가면 안 됨
names=[x[0] for l in RAW.values() for x in l];dup=[k for k,c in collections.Counter(names).items() if c>1];print('역할 겹치는 이름',dup)
renamed=sorted({v['name'] for (r,n),vs in by.items() for v in vs if v['name']!=n});print('이름 정리',len(renamed),renamed)
json.dump({'RAW':{k:RAW[k] for k in ['rice','soup','main','side','kimchi']},'CD':CD,'excl':dict(excl),'cnt':dict(cnt)},open(sys.argv[1],'w',encoding='utf-8'),ensure_ascii=False,separators=(',',':'))
