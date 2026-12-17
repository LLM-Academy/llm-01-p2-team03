# 재치영양사 레시피(일반산업체 2,121건)의 1인분 영양값을 재료량 × 식약처 성분표로 계산한다 (2026-12-14).
# 입력: ../재치영양사_레시피/yori_recipes_일반산업체_2121.json, data/raw/ingredients_mfds.csv(원재료성식품 15100065),
#       data/raw/integrated_mfds.csv(통합 15100064 중 가공식품). 출력: data/yori_nutrition.json + 짝짓기 표 data/yori_ingredient_map.csv
# 재료 g = P_QTY × N_CONV × 100 (레시피 파일의 열량 = P_QTY × N_ENG × N_CONV 식과 같음. 2,121건 확인)
import csv,json,re,collections,statistics,sys
NUT=['에너지(kcal)','나트륨(mg)','당류(g)','탄수화물(g)','식이섬유(g)','단백질(g)','지방(g)','포화지방산(g)','비타민 A(μg RAE)','티아민(mg)','리보플라빈(mg)','비타민 C(mg)','칼슘(mg)','철(mg)']
def fl(v):
  try:return float(v)
  except:return None
RAW=list(csv.DictReader(open('data/raw/ingredients_mfds.csv',encoding='utf-8-sig')))
_ALL=list(csv.DictReader(open('data/raw/integrated_mfds.csv',encoding='utf-8-sig')))
INT=[r for r in _ALL if r['데이터구분명']=='가공식품']
DISH=[r for r in _ALL if r['데이터구분명']=='음식' and r['영양성분함량기준량']=='100g']  # 음식 중 100 g 기준(분석값) 행. 오이소박이·동치미는 가공식품 값이 없어 씀
R=json.load(open('../재치영양사_레시피/yori_recipes_일반산업체_2121.json',encoding='utf-8'))['recipes']
first=collections.defaultdict(list)
for r in RAW:first[r['식품명'].split('_')[0]].append(r)
def vec(rows,fallback=True):
  v={}
  for n in NUT:
    xs=[fl(r[n]) for r in rows if fl(r[n]) is not None]
    if not xs and fallback and len(rows)==1:   # 한 행에 값이 없으면 같은 식품(이름 첫 마디) 행들의 중앙값
      xs=[fl(r[n]) for r in first[rows[0]['식품명'].split('_')[0]] if fl(r[n]) is not None]
    v[n]=statistics.median(xs) if xs else None
  return v
def exact(name):
  rows=[r for r in RAW if r['식품명']==name] or [r for r in INT if r['식품명']==name]
  assert rows,name
  return vec(rows[:1]) if len(rows)==1 else vec(rows)
def prod(rx,kmin=None,src=None):
  rows=[r for r in (src or INT) if re.search(rx,r['식품명']) and (kmin is None or (fl(r['에너지(kcal)']) or 0)>=kmin)]
  assert rows,rx
  return vec(rows),len(rows)
# 사람이 정한 규칙 (위에서부터 먼저 맞는 것). 양념(코드 16)은 자동 짝이 틀리는 경우가 많아 규칙으로만 짝짓는다.
RULES=[
  # 2026-12-14 저녁 추가(실패 노트 29): 짝 없던 재료 중 성분표에 같은 식품이 있는 것
  (r'^백태|흰콩|대두\(국산\)','=콩(대두)_노란콩_말린것',None),(r'^날콩가루','=콩(대두)_노란콩_말린것',None),(r'^콩가루,볶은것','=콩(대두)_노란콩_가루를 볶은것',None),
  (r'^토란,','=토란_생것',None),(r'^멥쌀가루','=멥쌀_한가루_백미_생것',None),
 # 2026-12-14 김치 종류별: 이전에는 '김치'가 든 재료를 모두 가공 배추김치 값으로 계산해 열무·파·총각·갓김치 값이 똑같았음(실패 노트 26)
 (r'열무김치',r'P:열무김치$',None),(r'파김치',r'P:파김치$',None),(r'총각김치|알타리김치',r'P:총각김치$|알타리김치$',None),
 (r'갓김치',r'P:갓김치$',None),(r'고들빼기김치',r'PD:고들빼기김치$|고들빼기$',None),(r'백김치',r'P:백김치$',None),
 (r'석박지|섞박지',r'P:석박지$|섞박지$',None),(r'나박김치',r'PD:나박김치$',None),
 (r'오이소박이|오이김치',r'D:오이소박이$|오이김치$',None),(r'^동치미',r'D:동치미$',None),
 (r'코다리|젖은북어','=명태_육_생것_수입_평균',None),  # 반건조 명태는 성분표에 없어 생것으로 대신함 (말린 포는 열량이 3배 넘게 높음)
 (r'물미역|염장미역|생미역|미역줄기','=미역류_미역_양식,줄기_생것_부산_2월',None),
 (r'냉동참치|참치회','=다랑어류_참다랑어_육(등살)_생것_원양산_평균',None),
 (r'오징어,말린것|마른오징어','=오징어류_오징어_육_말린것_대표_평균',None),
 (r'순대',r'P:^\S*순대$',None),
 # 2026-12-14 2차 추가: 빠진 레시피를 가장 많이 막던 재료부터 (가공식품은 제품 이름 정규식의 중앙값)
 (r'돈까스소스|돈가스소스','P:돈까스소스$|돈가스소스$',None),(r'데미','P:데미그라스소스$',None),
 (r'스파게티소스|토마토소스','P:스파게티소스|토마토소스$',None),(r'핫소스|칠리소스','P:핫소스$|칠리소스$',None),
 (r'토마토페이스트|토마토퓨레|토마토케첩','P:케첩',None),
 (r'크림스프|크림수프','P:크림스프|크림수프',None),
 (r'요구르트|요플레|요거트','P:요구르트$|플레인요거트|떠먹는요구르트',None),
 (r'생크림|휘핑','P:생크림$|휘핑크림$',None),
 (r'깍두기',r'P:깍두기$',None),(r'단무지',r'P:^\S*단무지$',None),(r'명란','P:명란젓',None),(r'날치알','P:날치알$',None),
 (r'냉면',r'P:^\S*냉면$|냉면사리|냉면\s*\d',None),(r'칼국수','P:칼국수$|칼국수면',None),(r'라면|사리면','P:라면사리|사리면',None),
 (r'수제비','P:수제비$',None),(r'쫄면','P:쫄면$',None),(r'자장국수|짜장면','=밀_중력밀가루_분말화한것',None),
 (r'탕수육','P:탕수육$',None),(r'생선까스|생선가스','P:생선까스$|생선가스$',None),(r'돈까스|돈가스',r'P:^\S*(돈까스|돈가스)$',None),
 (r'콘푸|콘플레이크|콘프레이크','P:콘푸레이크|콘플레이크|콘프레이크',None),
 (r'후르츠|후루츠|과일칵테일','P:후르츠칵테일|후루츠칵테일|과일칵테일',None),
 (r'오렌지쥬스|오렌지주스','P:오렌지주스|오렌지쥬스',None),(r'바게트|^빵,','P:바게트$',None),
 (r'꽁치통조림|꽁치캔','=꽁치_육_통조림_대표_평균',None),(r'꽁치','=꽁치_육_생것_원양산_평균',None),
 (r'송편',r'P:^\S*송편$',None),(r'쥐포',r'P:쥐포채|^\S*쥐포$',None),(r'천사채','P:천사채',None),
 (r'양송이','=양송이버섯_생것',None),
 (r'닭날개|닭다리|닭봉','=닭고기_넓적다리_생것',None),(r'닭똥집|모래집|닭근위','=닭 부산물_모래주머니_생것',None),
 (r'삼계탕용닭|영계','=닭고기_성계_생것',None),
 (r'생새우|대하|흰다리','=새우류_줄새우_전체_생것_대표_평균',None),
 (r'토란대','=토란대_줄기_생것',None),
 (r'알감자|감자(?!전분)','=감자_수미_생것',None),
 (r'(쇠|소)갈비','=소고기_수입산(미국산)_목심(목심살)_생것',None),  # 수입 갈비 생것은 성분표에 없어 수입 목심 생것으로 대신함
 (r'곱창','=소 부산물_소장(곱창)_생것',None),(r'도가니','=소고기_한우(1등급)_설도(도가니살)_생것',None),
 (r'선지','=소 부산물_선지(피)_생것',None),
 (r'호박잎','=호박_잎_생것',None),(r'호박꼬지|호박오가리|늙은호박썰어말린것','=호박_애호박_말린것',None),
 (r'찰수수|수수쌀','=수수_찰수수_도정_생것',None),(r'현미(?!식초)','=멥쌀_신동진_현미_생것',None),
 (r'쌀밥|흰밥','=멥쌀밥_신동진_백미',None),
 (r'물오징어|오징어,선어|^오징어(?!채)','=오징어류_오징어_육_생것_대표_평균',None),
 (r'곤약','=곤약(구약나물)_판형_생것',None),
 (r'강남콩|강낭콩|키드니','=강낭콩_삶은것',None),
 (r'뱅어포|실치','=뱅어_전체_말린것(포)_대표_평균',None),
 (r'파래(?!김)','=파래류_파래_줄기_생것_대표_평균',None),
 (r'감귤|밀감','=귤_온주밀감_생것',None),
 (r'굴비|조기','=조기류_참조기_육_생것_수입_평균',None),
 (r'무순','=무순_싹_생것',None),
 (r'가스오부시|가쓰오|가다랭이','=다랑어류_가다랑어_육_말린것(포)_대표_평균',None),
 (r'연근','=연근_생것',None),(r'원추리','=원추리_생것',None),
 (r'노가리','=명태_노가리_육_말린것_대표_평균',None),
 (r'^꿀|잡화꿀|벌꿀','=꿀_아카시아',None),
 (r'흑임자|검정깨','=참깨_검정깨_볶은것',None),
 (r'부추','=부추_재래종_생것',None),
 (r'메밀국수|막국수','=메밀 국수_말린것',None),
 (r'압맥','=보리_겉보리_압맥',None),(r'늘보리','=보리_늘보리_도정_생것',None),(r'보리쌀','=보리_쌀보리_도정_생것',None),  # 2026-12-14 저녁: 백미 대신 성분표의 보리 도정·압맥 값(실패 노트 29)
 (r'^(물|생수|정수|끓는물|육수용물|얼음|칵테일얼음)$','ZERO','물'),
 (r'초고추장','P:초고추장',None),
 (r'고추장(?!아찌)',r'P:(?<!초)고추장(\s*\S*kg|\s*\d+g)?$',None),
 (r'국간장','P:국간장',None),
 (r'간장','P:진간장',None),
 (r'(?<!청국)된장',r'P:(?<![쌈])된장$|된장\s*\d',None),
 (r'청국장','P:청국장',None),
 (r'쌈장','P:쌈장',None),
 (r'(재렴|호렴|(?<!깨)소금|맛소금)','=소금',None),
 (r'고추가루|고춧가루','=고춧가루_분말화한것',None),
 (r'흰후추|백후추|화이트페퍼','=후추_ 흰색_ 가루',None),
 (r'후추','=후추_ 검은색_ 가루',None),
 (r'미원|조미료','=화학조미료(가루)',None),
 (r'다시다|맛나|진육수','SKIP','자료 없음(복합조미료)'),
 (r'식초','P:양조식초|현미식초|사과식초|화이트식초',None),
 (r'참기름','=참기름',None),(r'들기름','=들기름',None),
 (r'올리브유','=올리브유' ,None),
 (r'식용유|대두유|옥수수유|옥수수기름|콩식용유|해표식용유|고추씨기름','=콩기름',None),
 (r'마아가린|마가린','P:마가린|마아가린',None),
 (r'땅콩버터','P:땅콩버터',None),
 (r'버터','P>600:버터',None),
 (r'물엿|조청|쌀엿|올리고당','P:물엿',None),
 (r'맛술|미림|미향|미정','P:맛술|미림',None),
 (r'청주|정종|소주|포도주','ZERO','조리용 술(가열로 날아간다고 봄)'),
 (r'마요네즈',r'P:마요네즈$|마요네즈\s',None),
 (r'케첩|케찹','P:케첩',None),
 (r'굴소스','P:굴소스',None),(r'두반장','P:두반장',None),
 (r'짜장|춘장','SKIP','자료 없음(춘장)'),
 (r'머스터드|겨자','P:머스터드소스',None),
 (r'카레','P:카레(가루|분말)|분말카레',None),
 (r'계피|정향|월계수|오레가노|산초|와사비|생강가루|하이스|바질|파슬리가루','ZERO','향신료 소량'),
 (r'우스터|타바스코|핫소스|칠리소스|드레싱|타르타르|스파게티소스|불고기양념','SKIP','자료 부족(소스)'),
 (r'국멸치|다시멸치|육수용멸치','ZERO','국물 내고 건지는 멸치'),
 (r'잡뼈|사골|우족|소뼈|돈골|닭뼈','ZERO','국물 내고 건지는 뼈(국물로 나오는 성분 자료 없음)'),
 (r'청피망|피망\(?중|^피망','=피망_초록색_생것',None),(r'홍피망','=피망_빨간색_생것',None),
 (r'홍고추','=고추_빨간색_생것',None),(r'풋고추|청양고추','=고추_풋고추_생것',None),
 (r'순두부','P:순두부$',None),(r'연두부','P:연두부$',None),
 (r'두부',r'P:(?<![순연])두부(\s*\(.*\))?$|^.{0,8}두부$',None),
 (r'유부','P:유부',None),
 (r'김치','P:배추김치$|포기김치|맛김치',None),
 (r'미나리','=미나리_돌미나리_생것',None),
 (r'다시마','=다시마류_참다시마_전체_말린것_해남_7월',None),
 (r'실파|쪽파','=파_쪽파_생것',None),(r'대파|^파$|깐대파','=파_대파_생것',None),
 (r'깻잎','=들깨_잎_생것',None),
 (r'김가루|김밥김|조선김|^김$|파래김|구운김','=김류_김밥용김_전체_말린것_대표_평균',None),
 (r'오이(?!피클)','=오이_취청_생것',None),
 (r'미역','=미역류_미역_전체_말린것_완도_평균',None),
 (r'조개살|바지락','=바지락_육_생것_대표_평균',None),
 (r'홍합','=홍합류_참담치(홍합)_육_생것_수입_평균',None),
 (r'옥수수전분','=전분_옥수수_분말화한것',None),(r'감자전분|녹말|전분','=전분_감자_분말화한것',None),
 (r'양상추','=상추_완전결구상추(양상추)_청상추_생것',None),(r'상추','=상추_잎상추_적상추_생것',None),
 (r'생강','=생강_뿌리줄기_생것',None),
 (r'적채|붉은양배추','=양배추_적양배추_생것',None),(r'양배추','=양배추_생것',None),
 (r'당면','=당면_고구마_말린것',None),
 (r'참치','P:참치$|살코기참치|라이트스탠다드',None),
 (r'완두','=완두_삶은것',None),
 (r'북어|황태','=명태_육_말린것(포)_대표_평균',None),
 (r'동태|명태','=명태_육_생것_수입_평균',None),
 (r'땅콩','=땅콩_볶은것',None),(r'우엉','=우엉_생것',None),(r'달래','=달래_생것',None),
 (r'마늘쫑|마늘종','=마늘종_꽃줄기_생것',None),(r'마늘','=마늘_구근_생것',None),
 (r'볶음멸치|지리멸치|멸치','=멸치_전체_말린것_대표_평균',None),
 (r'레몬','=레몬_생것',None),(r'치커리','=치커리_잎_생것',None),
 (r'어묵|오뎅','P:어묵$|사각어묵|부산어묵',None),
 (r'맛살','P:맛살$',None),
 (r'소시지|쏘세지|비엔나','P:소시지$|비엔나',None),
 (r'베이컨','P:베이컨',None),
 (r'햄(?!버)',r'P:(?<![버])햄(\s*\d+g)?$|슬라이스햄|로스팜|스팸|런천미트',None),
 (r'만두','P:만두',None),
 (r'우동','P:우동면|생우동',None),
 (r'당근','=당근_뿌리_생것',None),(r'무우|^무$|깐무|무\(','=무_조선무_뿌리_생것',None),
 (r'양파','=양파_데친것',None),
 (r'애호박|조선호박|쥬키니|주키니','=호박_애호박_생것',None),
 (r'콩나물','=콩나물_생것',None),(r'숙주','=숙주나물_생것',None),
 (r'계란|달걀|메추리알','=달걀_생것',None),
 (r'통배추|배추','=배추_가을 재배_생것',None),
 (r'찹쌀','=찹쌀_백미_생것',None),
 (r'참깨|통깨|깨소금','=참깨_흰깨_볶은것',None),(r'들깨','=들깨_볶은것',None),
 (r'박력','=밀_박력밀가루_분말화한것',None),(r'강력분','=밀_강력밀가루_분말화한것',None),(r'밀가루','=밀_중력밀가루_분말화한것',None),
 (r'부침가루','P:부침가루',None),(r'튀김가루','P:튀김가루',None),(r'빵가루','P:빵가루',None),
 (r'스위트콘|옥수수통조림|옥수수캔','=옥수수_단옥수수_삶은것',None),
 (r'(쇠|소)고기.*민찌','=소고기_수입산(미국산)_목심(목심살)_생것',None),(r'돼지민찌|돈민찌','=돼지고기_앞다리(주걱살)_생것',None),
 (r'닭가슴살','=닭고기_가슴(껍질 제거)_생것',None),(r'닭고기토막|닭고기,육계|생닭','=닭고기_성계_생것',None),
 (r'새우살|깐새우','=새우류_줄새우_전체_생것_대표_평균',None),
 (r'떡볶이떡|떡국떡|가래떡|조랭이떡','P:떡국떡|떡볶이떡|가래떡',None),
 (r'건포도','=포도_말린것',None),(r'식빵','P:식빵',None),
 (r'건통고추|실고추|건고추','=고추_빨간색_말린것',None),
 (r'골뱅이','=큰구슬우렁이(골뱅이)_육_통조림_대표_평균',None),
 (r'오징어채|진미채','=오징어류_오징어_육_조미훈제_대표_평균',None),
 (r'새우젓','P:새우젓',None),(r'액젓','P:액젓',None),
 (r'도라지','=도라지_뿌리_데친것',None),
 (r'미더덕','=미더덕류_주름미더덕(오만둥이)_양식,육_생것_대표_평균',None),
 (r'치즈','P:슬라이스치즈|체다',None),(r'피클','P:오이피클',None),
 (r'스파게티면','=파스타_스파게티_말린것',None),(r'마카로니','=파스타_마카로니_말린것',None),  # 2026-12-14 저녁: 강력밀가루 대신 성분표의 마른 파스타 값(실패 노트 29)
 (r'돼지갈비','=돼지고기_갈비_생것',None),(r'^우유|우유,','=우유',None),
 (r'사이다|콜라|커피|홍차|녹차|토닉|수정과|식혜|유자차','SKIP','음료'),
]
for rx,spec,why in RULES:
  pass
ing={};use=collections.Counter()
for r in R:
  for f in r['detail']['FOODS']:
    use[f['FOOD_CD']]+=1;ing.setdefault(f['FOOD_CD'],{'name':f['NAME'].strip(),'kcal':float(f['N_ENG'])})
# 자동 짝 (규칙에 없는 재료만): 원재료 이름 첫 마디·대표식품명·중분류명이 레시피 재료 이름의 한 마디와 같고, 열량이 레시피 파일 값과 30% 안
FIX=[('무우','무'),('쇠고기','소고기'),('브로컬리','브로콜리'),('계란','달걀'),('야채','채소'),('상치','상추')]
def norm(t):
  for a,b in FIX:t=t.replace(a,b)
  t=re.sub(r'\(.*?\)','',t);t=re.sub(r'^(깐|피|국산|수입|조선|냉동|생|손질|씻은|업소용|흙|통|햇|국내산|중국산)','',t)
  return re.sub(r'(\d.*|냉동품?|상품|중품|하품)$','',t).strip()
ridx=collections.defaultdict(list)
for i,r in enumerate(RAW):
  p=r['식품명'].split('_')
  for k in {r['대표식품명'],r['식품중분류명'],p[0],p[1] if len(p)>1 else ''}:
    k=re.sub(r'\(.*?\)','',k).replace(' ','')
    if k:ridx[k].append(i)
def auto(info):
  best=None
  for t in [norm(x) for x in re.split(r'[,/\s·]+',info['name']) if x]:
    for i in ridx.get(t,[]):
      k=fl(RAW[i]['에너지(kcal)'])
      if k is None:continue
      d=abs(k-info['kcal'])/(info['kcal']+20)+(0 if '생것' in RAW[i]['식품명'] else 0.02)
      if best is None or d<best[0]:best=(d,i)
    if best and best[0]<=0.3:break
  if best and best[0]<=0.3:return RAW[best[1]]['식품명'],vec([RAW[best[1]]])
  return None
M={}
for c,info in ing.items():
  n=info['name'];m=None
  for rx,spec,why in RULES:
    if re.search(rx,n):
      if spec=='ZERO':m=('규칙',why,{x:0.0 for x in NUT})
      elif spec=='SKIP':m=('없음',why,None)
      elif spec.startswith('='):m=('규칙',spec[1:],exact(spec[1:]))
      else:
        kmin=600 if spec.startswith('P>600:') else None;rx2=spec.split(':',1)[1];dish=spec.startswith('D:');both=spec.startswith('PD:');v,k=prod(rx2,kmin,INT+DISH if both else DISH if dish else None);m=('규칙',f'{"가공식품+음식 분석값" if both else "음식 분석값" if dish else "가공식품"} {k}개 중앙값 /{rx2}/',v)  # PD: 제품이 1개뿐인 김치에 같은 이름 음식 분석값(100 g)을 더함(2026-12-14 저녁)
      break
  if m is None:
    if c.startswith('16'):m=('없음','양념 규칙 없음',None)
    else:
      a=auto(info);m=('자동',a[0],a[1]) if a else ('없음','짝 못 찾음',None)
  M[c]=m
# 레시피 영양값
out={};skip=collections.Counter();chk=[]
for r in R:
  s=r['summary'];d=r['detail'];tot={x:0.0 for x in NUT};miss=[];g_all=0;g_miss=0;nmiss=collections.Counter()
  for f in d['FOODS']:
    g=float(f['P_QTY'])*float(f['N_CONV'])*100;c=f['FOOD_CD'];kind,label,v=M[c]
    if label in ('물',):continue
    g_all+=g
    if v is None:
      miss.append(f["NAME"]);g_miss+=g;continue
    for x in NUT:
      if v[x] is None:nmiss[x]+=1
      else:tot[x]+=g*v[x]/100
  seasoning_miss=[f['NAME'] for f in d['FOODS'] if M[f['FOOD_CD']][2] is None and f['FOOD_CD'].startswith('16')]
  share=g_miss/g_all if g_all else 0
  calc=tot['에너지(kcal)'];yk=float(s['T_N_ENG'])
  diff=abs(calc-yk)/(yk+20)
  kc_bad=(abs(calc-yk)>30) if d['TYP_NAME']=='김치,절임' else diff>0.35  # 김치·절임은 열량이 작아 30 kcal 넘게 다를 때만 뺌(2026-12-14)
  why=('양념 자료 없음' if seasoning_miss else '재료 무게 10% 넘게 자료 없음' if share>0.10 else '열량이 레시피 파일 값과 35% 넘게 다름' if kc_bad else '')
  if why:skip[why]+=1
  chk.append(diff)
  out[s['RCP_CD']]={'name':s['NAME'],'typ':d['TYP_NAME'],'price':float(s['PRICE']),'nut':{x:round(tot[x],3) for x in NUT},
    'yori_kcal':yk,'miss':miss,'miss_share':round(share,3),'nut_missing':dict(nmiss),'ings':[f['NAME'] for f in d['FOODS']],'grams':{f['NAME']:round(float(f['P_QTY'])*float(f['N_CONV'])*100,1) for f in d['FOODS']},'exclude':why}
json.dump(out,open('data/yori_nutrition.json','w',encoding='utf-8'),ensure_ascii=False)
with open('data/yori_ingredient_map.csv','w',encoding='utf-8-sig',newline='') as fp:
  w=csv.writer(fp);w.writerow(['재료코드','레시피 재료 이름','쓰인 횟수','레시피 파일 열량(100g)','짝 방법','짝지은 성분표 항목','성분표 열량(100g)','성분표 나트륨(100g)'])
  for c,u in use.most_common():
    k,l,v=M[c];w.writerow([c,ing[c]['name'],u,ing[c]['kcal'],k,l,'' if v is None else v['에너지(kcal)'],'' if v is None else v['나트륨(mg)']])
tot=sum(use.values())
print('재료',len(ing),{k:sum(1 for c in ing if M[c][0]==k) for k in ['규칙','자동','없음']})
print('재료 줄 기준',{k:'%.1f%%'%(100*sum(use[c] for c in ing if M[c][0]==k)/tot) for k in ['규칙','자동','없음']})
print('레시피',len(out),'제외',dict(skip),'사용',sum(1 for v in out.values() if not v['exclude']))
ok=[v for v in out.values() if not v['exclude']]
dd=sorted(abs(v['nut']['에너지(kcal)']-v['yori_kcal'])/(v['yori_kcal']+20) for v in ok)
print('사용 레시피 열량 차이(레시피 파일 대비) 중앙값 %.3f, 90%% %.3f'%(dd[len(dd)//2],dd[int(len(dd)*.9)]))
print('없음 재료 상위',[(ing[c]['name'],use[c],M[c][1]) for c,u in use.most_common() if M[c][0]=='없음'][:40])
# 2026-12-15 특식 레시피 에이전트용: 재료별 100 g 성분값·1인 g 범위·g당 단가를 내보낸다 (data/yori_ingredients.json).
# 위 계산은 바꾸지 않는다. 이름이 같은 재료 코드가 여럿이면 가장 많이 쓰인 코드 하나만 쓴다.
# 단가 = PRICE ÷ U_CONV ÷ (1 − REFUSE/100) ÷ (N_CONV × 100) 원/g. 이 식으로 레시피 파일의 PRICE 가 다시 나오는지 아래에서 센다.
# 1인 g 상한을 낼 때 한 접시 총량이 위쪽 1% 안인 레시피는 뺀다 (총량 8,926 g 같은 입력 오류가 섞여 있어서. 2026-12-15)
tg=sorted(sum(v['grams'].values()) for v in out.values() if not v['exclude']);TMAX=tg[int(len(tg)*.99)]
gs=collections.defaultdict(list);pr={};pbad=0
for r in R:
  t=0
  for f in r['detail']['FOODS']:
    g=float(f['P_QTY'])*float(f['N_CONV'])*100;c=f['FOOD_CD']
    won=float(f['PRICE'])/float(f['U_CONV'])/(1-float(f['REFUSE'])/100)/(float(f['N_CONV'])*100) if float(f['U_CONV'])>0 and float(f['REFUSE'])<100 and float(f['N_CONV'])>0 else None  # 개·장 단위 재료는 N_CONV 로 g 환산 (첫 실행에서 계란 128원/g 로 나와 고침)
    if won is not None:t+=g*won
    pr[c]=won
    o=out[r['summary']['RCP_CD']]
    if not o['exclude'] and g>0 and sum(o['grams'].values())<=TMAX:gs[c].append(g)
  p=float(r['summary']['PRICE'])
  if abs(t-p)>max(1,p*0.02):pbad+=1
byname={}
for c,u in use.most_common():
  n=ing[c]['name']
  if n in byname:continue
  k,l,v=M[c];xs=sorted(gs.get(c,[]))
  byname[n]={'code':c,'uses':u,'match':k,'matchLabel':l,
    'per100':None if v is None else {x:(None if v[x] is None else round(v[x],3)) for x in NUT},
    'gMax':xs[-1] if xs else None,'gMedian':statistics.median(xs) if xs else None,'gCount':len(xs),
    'wonPerG':None if pr.get(c) is None else round(pr[c],4)}
json.dump({'설명':'재치영양사 일반산업체 레시피 2,121건에 나온 재료. per100 은 식약처 성분표 100 g 값(짝 없으면 null), gMax·gMedian 은 사용 가능 레시피(한 접시 총량 위쪽 1% 제외)의 1인 g, totalG 는 한 접시 총량의 아래 1%·중앙값·위 1% 경계, wonPerG 는 레시피 파일의 재료 단가(원/g, 폐기율 반영)',
  'totalG':{'min':tg[int(len(tg)*.01)],'median':tg[len(tg)//2],'max':TMAX},'ingredients':byname},
  open('data/yori_ingredients.json','w',encoding='utf-8'),ensure_ascii=False)
print('재료 파일',len(byname),'성분값 있음',sum(1 for v in byname.values() if v['per100']),'당류 값 있음',sum(1 for v in byname.values() if v['per100'] and v['per100']['당류(g)'] is not None),'g 범위 있음',sum(1 for v in byname.values() if v['gMax']),'단가 다시 계산해 2% 넘게 다른 레시피',pbad,'/',len(R))
