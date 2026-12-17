// 동료 화면(v197, 실행 코드 뺀 사본)에 우리 자료·기준·식단 짜기·특식을 붙여 public/mvp/index.html을 만든다 (2026-12-17)
// 원본 public/mvp/v197_화면만.html은 고치지 않는다. 실행: node scripts/build-mvp-page.cjs
const fs=require("fs"),path=require("path");
const SRC=path.join(__dirname,"../public/mvp/v197_화면만.html"),OUT=path.join(__dirname,"../public/mvp/index.html");
let h=fs.readFileSync(SRC,"utf8").replace(/\r\n/g,"\n");
const rep=(a,b,why)=>{const n=h.split(a).length-1;if(n!==1)throw new Error(`${why}: ${n}번 나옴`);h=h.replace(a,()=>b)};
const repRe=(re,b,why)=>{const m=h.match(new RegExp(re.source,re.flags.replace("g","")));if(!m)throw new Error(why+": 못 찾음");h=h.replace(re,()=>b)};

/* 1. 우리 자료·식단 짜기 파일을 먼저 부른다 */
rep("<script>\n/* ===================== 데이터 (모두 샘플, 가정) =====================",
`<script src="/mvp/our-data.js"></script>\n<script src="/mvp/our-engine.js"></script>\n<script>\n/* ===================== 데이터: 우리 메뉴 1,493개 (our-data.js, 2026-12-17 교체) =====================`,"스크립트");
/* 2. 메뉴: 동료 샘플 RAW 대신 우리 RAW → FOODS (주재료는 배열) */
repRe(/const RAW = \{[\s\S]*?\n\};\nconst ROLES=/,"const ROLES=","RAW");
repRe(/Object\.keys\(RAW\)\.forEach\(role=>RAW\[role\]\.forEach\(r=>\{FOODS\[r\[0\]\]=\{[^\n]*\n/,
`const PROT_MAP={a:"animal",p:"plant","":"none"};
Object.entries(RAW).forEach(([role,list])=>list.forEach(r=>{const mi=r[13]||[];FOODS[r[0]]={name:r[0],role,kcal:r[1],na:r[2],sugar:r[3],carb:r[4],fiber:r[5],prot:PROT_MAP[r[6]]||"none",ing:r[7]||[],pg:r[8],fat:r[9],sat:r[12],va:mi[0],b1:mi[1],b2:mi[2],vc:mi[3],ca:mi[4],fe:mi[5],price:CD[r[0]]?CD[r[0]][0]:0,src:r[10]}}));
/* 특식: 저장된 저당 레시피 3가지. 역할이 'special'이라 일반 후보 목록에 섞이지 않음 */
SPECIALS.forEach(sp=>{FOODS[sp.name]={name:sp.name,role:"special",special:sp,...sp.n,prot:"animal",ing:sp.ing,price:sp.costPart}});
const ingA=f=>!f?[]:Array.isArray(f.ing)?f.ing:(f.ing?[f.ing]:[]);
`,"FOODS");
rep("if(!FOODS[f.name])FOODS[f.name]=f","if(!FOODS[f.name]){f.ing=ingA(f);FOODS[f.name]=f}","직접 추가 메뉴");
rep(`prot:"none",ing:"",price:0,`,`prot:"none",ing:[],price:0,pg:0,fat:0,sat:0,va:0,b1:0,b2:0,vc:0,ca:0,fe:0,`,"빈 칸");
rep(`x.k==="nodata"?"영양값 없음":`,`x.k==="nodata"?"영양값 없음":x.k==="cost"?"식재료비":`,"규칙 짧은 말");
/* 3. 기준: 우리 기준 */
rep("/* 기준값: 2025 한국인 영양소 섭취기준 × 한 끼 비율 (원문 확인 전, 가정). 30~49세 */",
"/* 기준값: 우리 기준 (2026-12-14 결정, 근거는 final-mvp.html 252~283줄 주석). 2025 한국인 영양소 섭취기준 30~49세 × 한 끼 비율. 영양은 5일 평균으로 판정 */","기준 주석");
rep("const STD={kcal:{m:2500,f:1900},na:2300,sugarPct:20,fiber:{m:30,f:20},carb:[50,65]};","const STD={kcal:KDRI.kcal,na:KDRI.na,sugarPct:KDRI.sugarPct,fiber:KDRI.fiber,carb:KDRI.carb};","STD");
rep("const KCAL_RANGE=[0.7,1.2]; // 한 끼 열량 목표의 70~120% (가정)","const KCAL_RANGE=[0.9,1.1]; // 열량 목표 ±10%, 5일 평균 (학교급식법 시행규칙 별표 3)","열량 범위");
rep("ratio:0.5,","ratio:0.3333,","기본 비율");
rep("share:{breakfast:0.25,lunch:0.5,dinner:0.3333}","share:{breakfast:0.3333,lunch:0.3333,dinner:0.3333}","기본 배분");
rep(`Object.assign(S.cond,load("slm4-cond",{}));`,`Object.assign(S.cond,load("slm4-cond",{}));if(S.cond.ourV!==1){S.cond.share={breakfast:0.3333,lunch:0.3333,dinner:0.3333};S.cond.ratio=0.3333;S.cond.ourV=1}   /* 2026-12-17: 예전에 저장된 중식 0.5를 우리 기본 1/3로 한 번 바꿈 */`,"저장 조건");
repRe(/function targets\(c=S\.cond,meal=S\.meal\)\{\n[\s\S]*?\n\}\n/,
`function targets(c=S.cond,meal=S.meal){   /* 우리 기준 (final-mvp.html tgt와 같음): 열량 = 남녀 가중평균, 식이섬유·비타민·무기질 = 단순 영양밀도법 */
  const m=c.male/100,f=1-m,r=(c.share&&c.share[meal])||1/3,E=KDRI.kcal;
  const kcal=(E.m*m+E.f*f)*r,dens=(vm,vf)=>Math.max(m>0?vm/E.m:0,f>0?vf/E.f:0)*kcal;
  const ear={},rni={};MICRO.forEach(([,,,M,Wf],i)=>{ear[OUR_MK[i]]=dens(M[0],Wf[0]);rni[OUR_MK[i]]=dens(M[1],Wf[1])});
  return {kcal,kcalLo:kcal*KCAL_RANGE[0],kcalHi:kcal*KCAL_RANGE[1],na:KDRI.na*r,sugarPct:KDRI.sugarPct,fiber:dens(KDRI.fiber.m,KDRI.fiber.f),carb:KDRI.carb,prot:KDRI.prot,fat:KDRI.fat,sat:KDRI.sat,ear,rni,cost:c.price*c.foodPct/100};
}
`,"targets");
rep("function nutIssues(items){\n","function nutIssues(items){return [];   /* 우리 기준: 영양은 5일 평균(weekAvg)으로만 판정하고 하루 값은 참고로만 보여 줌 (2026-12-14) */\n","nutIssues");
rep("const seen={};items.forEach((n,slot)=>{if(slot===0||FOODS[n].blank)return;const g=FOODS[n].ing;if(seen[g]!==undefined)out.push({k:\"sameIng\",slot,label:`같은 재료 반찬: ${items[seen[g]]}·${n} (${g})`});else seen[g]=slot});",
"const seen={};items.forEach((n,slot)=>{if(slot===0||FOODS[n].blank)return;ingA(FOODS[n]).forEach(g=>{if(seen[g]!==undefined)out.push({k:\"sameIng\",slot,label:`같은 재료 반찬: ${items[seen[g]]}·${n} (${g})`});else seen[g]=slot})});",
"같은 재료");
rep("  return out;\n}\nfunction dayStatus(","  {const c=sums(items).price,lim=targets().cost;if(c>lim)out.push({k:\"cost\",slot:-1,label:`식재료비 초과 ${won(c)}원 (한도 ${won(lim)}원)`})}   /* 우리 기준: 하루 식재료비 */\n  return out;\n}\nfunction dayStatus(","하루 원가");
rep("return o(sm.na,t.na)+u(sm.fiber","return u(sm.fiber","나트륨 점수 뺌");
rep("const g=FOODS[n].ing;c[g]=(c[g]||0)+1})});return Object","ingA(FOODS[n]).forEach(g=>c[g]=(c[g]||0)+1)})});return Object","주재료 겹침");
rep("const g=FOODS[w.items[slot]].ing;c[g]=(c[g]||0)+1});","ingA(FOODS[w.items[slot]]).forEach(g=>c[g]=(c[g]||0)+1)});","줄 합계");
rep("const kp=KAMIS_TMP[f.ing];ingLine=`<span class=\"ing-nm\">${f.ing}</span>","const kp=KAMIS_TMP[ingA(f)[0]];ingLine=`<span class=\"ing-nm\">${ingA(f).join(\"·\")||\"주재료 표시 없음\"}</span>","주재료 줄");
rep("ic[f.ing]=(ic[f.ing]||0)+1","ingA(f).forEach(g=>ic[g]=(ic[g]||0)+1)","주재료 횟수");
rep("(f.ing||\"\").includes(x)","ingA(f).some(g=>g.includes(x))","낱말 찾기");
rep("Object.values(FOODS).forEach(tmpDetail);","/* 2026-12-17: 우리 자료에 실제 값이 있어 임시 값 만들기(tmpDetail)를 부르지 않음. 직접 추가 메뉴만 0으로 채움 */","임시 값");
repRe(/\/\* KAMIS 주재료 단가 \(임시 값\) \*\/\nconst KAMIS_TMP=\{[^\n]*\n/,
"/* KAMIS 대전 소매 조사 가격 (우리 자료 PRICE, 대부분 2026-12-09) */\nconst KAMIS_TMP=Object.fromEntries(Object.entries(PRICE).map(([g,[p,u,item,dt]])=>[g,{unit:u,price:p,item,date:dt}]));\n","KAMIS");
repRe(/\/\* 후식 과일 가격표 \(KAMIS, 임시 값\)[^\n]*\nconst FRUIT_TMP=[^\n]*\n/,
"/* 후식 과일 가격표 (KAMIS 대전 소매, 우리 자료 FRUIT, 오렌지만 2026-12-02 나머지 12-09): [과일, 단위, 가격] */\nconst FRUIT_TMP=FRUIT.map(([n,p,u])=>[n,\"1\"+u,p]);\n","과일");
repRe(/function targets2\(c=S\.cond,meal=S\.meal\)\{[^\n]*\n[^\n]*\n/,
"function targets2(c=S.cond,meal=S.meal){const t=targets(c,meal);return {pg:KDRI.prot,fat:KDRI.fat,sat:KDRI.sat,...t.ear,rni:t.rni}}   /* 우리 기준: 비타민·무기질은 평균필요량 미만이면 부족 */\n","targets2");
rep(`["va","비타민A"],["b1","티아민"],["vc","비타민C"],["fe","철"]];`,`["va","비타민A"],["b1","티아민"],["b2","리보플라빈"],["vc","비타민C"],["ca","칼슘"],["fe","철"]];`,"평균 항목");
repRe(/  const bad=new Map\(\),B=\(k,c,l\)=>\{if\(c\)bad\.set\(k,l\)\};\n[\s\S]*?  return \{a,bad\}\}\n/,
`  const bad=new Map(),B=(k,c,l)=>{if(c)bad.set(k,l)};
  /* 우리 기준 (2026-12-14): 5일 평균으로 판정. 나트륨은 특식 날·평소 날 모두 숫자만 보여 주고 문제로 세지 않음 */
  B("kcal",a.kcal>t.kcalHi||a.kcal<t.kcalLo,a.kcal>t.kcalHi?"초과":"부족");B("sugar",a.sugarPct>t.sugarPct,"초과");B("fiber",a.fiber<t.fiber,"부족");
  B("carb",a.carbPct<t.carb[0]||a.carbPct>t.carb[1],"범위 밖");B("pg",a.pgPct<t.prot[0]||a.pgPct>t.prot[1],"범위 밖");B("fat",a.fatPct<t.fat[0]||a.fatPct>t.fat[1],"범위 밖");B("sat",a.satPct>=t.sat,"초과");
  OUR_MK.forEach(k=>B(k,a[k]<t.ear[k],"부족"));
  const low=OUR_MK.filter(k=>a[k]>=t.ear[k]&&a[k]<t.rni[k]);   /* 평균필요량 이상·권장섭취량 미만 = '최소 기준만 충족' (문제로 세지 않음) */
  return {a,bad,low}}
`,"weekAvg");
repRe(/const DET=\[\["pg"[^\n]*\n[^\n]*\n[^\n]*\]\];\n/,
"const DET=[[\"pg\",\"단백질 비율\",\"%\",s=>s.pgPct,1,t=>`${t.pg[0]}~${t.pg[1]} %`],[\"fat\",\"지방 비율\",\"%\",s=>s.fatPct,1,t=>`${t.fat[0]}~${t.fat[1]} %`],[\"sat\",\"포화지방 비율\",\"%\",s=>s.satPct,1,t=>`${t.sat} % 미만`],\n  ...MICRO.map(([,l,u,,,dg],i)=>{const k=OUR_MK[i];return [k,l,u.replace(\" RAE\",\"\"),s=>s[k],dg,t=>`최소 ${t[k].toFixed(dg)} · 권장 ${t.rni[k].toFixed(dg)} 이상`]})];\n","DET");
rep("${WAVG.bad.has(k)?`<span class=\"lim\">5일 평균 ${WAVG.bad.get(k)}</span>`:\"\"}</td></tr>`).join(\"\")}",
"${WAVG.bad.has(k)?`<span class=\"lim\">5일 평균 ${WAVG.bad.get(k)}</span>`:(WAVG.low||[]).includes(k)?`<span class=\"lim low\">최소 기준만 충족</span>`:\"\"}</td></tr>`).join(\"\")}","최소 기준 표시");
repRe(/  if\(naMin>t\.na\)out\.push\([^\n]*\n/,"","나트륨 가능성");
/* 4. 식단 짜기: 우리 조합 방식 (our-engine.js) + 특식 고정 */
repRe(/function composeDay\(week,d,reqEx\)\{\n[\s\S]*?\n  return \{items:best,score:bestScore\};\n\}\n/,
`/* 특식: 중식만, 1주일에 한 번(특식 요일). 저장된 레시피 3가지를 주마다 차례로. 휴무면 그 주는 없음, 4개 구성이면 주찬 칸이 없어 넣지 않음 */
function specialFor(w=S.wk,m=S.meal){const d=S.cond.special;if(m!=="lunch"||d==null||d<0)return null;
  const ws=WEEKS()[w]||WS,days=ADw(ws);if(!days.includes(d))return {skip:"특식 요일이 급식일이 아님(휴무·기간 밖)"};
  if(!SL(m).includes(2))return {skip:"이 끼니 구성에 주찬 칸이 없음"};
  const list=SPECIALS.filter(s=>!isEx(s.name));if(!list.length)return {skip:"특식을 모두 뺄 메뉴로 골랐음"};
  let k=0;for(let v=0;v<w;v++){const wv=WEEKS()[v];if(wv&&ADw(wv).includes(d))k++}   /* 특식이 실제로 나온 주만 세어 차례를 넘김(휴무 주는 건너뜀) */
  const sp=list[k%list.length];return {d,f:FOODS[sp.name],sp}}
const isWinter=()=>[10,11,0,1].includes(WS.getMonth());
function ourOpts(ex,fixDays){
  const ds=AD(),t=targets(),fixed={},locked={},exAll=new Set(ex||[]);
  Object.keys(FOODS).forEach(n=>{if(isEx(n)||(isWinter()&&n.includes("냉국")))exAll.add(n)});   /* 겨울에는 이름에 '냉국'이 든 메뉴를 뺌 */
  const sp=specialFor();const avoid={};
  if(sp&&sp.f){fixed[sp.d+"-2"]=sp.f.name;if(sp.sp.rice&&SL().includes(0))fixed[sp.d+"-0"]=BLANK;sp.sp.same.forEach(n=>exAll.add(n))}
  (S.locked||[]).forEach(k=>{const [d,s]=k.split("-").map(Number);if(S.week&&S.week[d])locked[k]=S.week[d].items[s]});
  (fixDays||[]).forEach(d=>{if(S.week&&S.week[d])S.week[d].items.forEach((n,s)=>fixed[d+"-"+s]=n)});
  const pw=prevWeekDays(),past=[],lastKim=[];
  if(pw)for(let i=6;i>=0;i--)if(pw.days[i]){past.push(pw.days[i]);if(pw.days[i][5]&&pw.days[i][5]!==BLANK)lastKim.push(pw.days[i][5])}
  if(sp&&sp.f&&pw&&pw.days[sp.d])avoid[sp.d]=new Set(pw.days[sp.d].filter(n=>n!==BLANK&&!FOODS[n].special));   /* 지난 특식 날의 국·부찬·김치를 피함 */
  return {ds,use:SL(),fixed,locked,ex:exAll,T:t,rep:S.cond.repeat,prot:S.cond.protein||"animal",past,lastKim,avoid,prefer:new Set(Object.keys(FOODS).filter(n=>hasKw(FOODS[n],S.cond.prefer)))}}
function composeDay(week,d,reqEx){   /* 한 요일만 다시 짜기(채팅): 다른 요일은 그대로 두고 우리 조합 방식으로 */
  const keep=S.week;S.week=week;try{const o=ourOpts(reqEx,AD().filter(x=>x!==d));const r=ourCompose(o);return {items:r[d],score:0}}finally{S.week=keep}}
`,"composeDay");
repRe(/function generate\(\)\{\n[\s\S]*?\n  return best;\n\}\n/,
`function generate(){   /* 우리 조합 방식 (our-engine.js). 코드가 짬 — AI가 짠 것이 아님 */
  const {ex}=requestFilter(),res=ourCompose(ourOpts(ex));   /* 잠근 칸은 지금 식단(S.week)의 메뉴를 그대로 둠 */
  const week=[];AD().forEach(d=>week[d]={items:res[d]});
  const score=AD().reduce((a,d)=>a+ruleIssues(week,d).filter(x=>x.k!=="nodata").length,0)+weekAvg(week).bad.size;
  return {week,retries:0,log:[],score};
}
`,"generate");
/* 5. 특식 상자, 문구 */
rep('<script src="/mvp/our-engine.js"></script>','<script src="/mvp/our-engine.js"></script>\n<script src="/mvp/our-special.js"></script>',"특식 스크립트");
rep("<div class=\"side\">${sideTabs(nTodo,sel,ro)}${panel}${condBox()}</div>","<div class=\"side\">${sideTabs(nTodo,sel,ro)}${panel}${specialBox()}${condBox()}</div>","특식 상자");
rep('${["pg","fat","sat","va","b1","vc","fe"].includes(k)?"임시 데이터 · 누르면 표에서 요일별 값을 보여 줍니다":"원인 요일의 메뉴를 바꾸면 평균이 움직입니다"}','${["pg","fat","sat","va","b1","b2","vc","ca","fe"].includes(k)?"누르면 표에서 요일별 값을 보여 줍니다":"원인 요일의 메뉴를 바꾸면 평균이 움직입니다"}',"임시 데이터 문구");
rep('["메뉴 조합","모의 (AI 자리)"]','["메뉴 조합","코드 (우리 조합 방식)"]',"단계 이름");
rep("샘플 메뉴로 맞출 수 없을 때만 '확인 필요'로 남깁니다.","우리 메뉴로 맞출 수 없을 때만 '확인 필요'로 남깁니다.","진행 문구");
rep("const W=S.week,bad=AD().filter(d=>dayStatus(W,d).bad);\n  if(bad.length&&!(await ask(`확인 필요한 요일이 ${bad.length}일 남아 있습니다 (${bad.map(d=>DAYS[d]).join(\"·\")}). 이대로 확정할까요? 리포트에 '기준 초과'로 남습니다.`)))return;",
"const W=S.week,bad=AD().filter(d=>dayStatus(W,d).bad),wb=[...weekAvg(W).bad].map(([k,v])=>AVG_KEYS.find(x=>x[0]===k)[1]+\" \"+v);   /* 우리 기준: 5일 평균 문제도 확정 전에 알림 */\n  if((bad.length||wb.length)&&!(await ask(`${bad.length?`확인 필요한 요일이 ${bad.length}일 남아 있습니다 (${bad.map(d=>DAYS[d]).join(\"·\")}). `:\"\"}${wb.length?`5일 평균 기준 밖: ${wb.join(\", \")}. `:\"\"}이대로 확정할까요? 리포트에 '기준 초과'로 남습니다.`)))return;","확정 검사");
/* 6. 계산 근거 화면: 우리 출처로 (scripts/mvp-basis.tpl) */
repRe(/  \$\("basis-body"\)\.innerHTML=`\n[\s\S]*?<\/tbody><\/table>\n    <p style="margin:12px 0 0"><button class="btn" type="button" id="b-reset">/,fs.readFileSync(path.join(__dirname,"mvp-basis.tpl"),"utf8")+'    <p style="margin:12px 0 0"><button class="btn" type="button" id="b-reset">',"근거 화면");
rep("<span>영양값·원가는 코드가 계산한 값이며, 기준값은 원문 확인 전입니다 (가정).</span>","<span>영양값·원가는 우리 자료로 코드가 계산한 값입니다. 기준은 2025 한국인 영양소 섭취기준과 학교급식법 시행규칙 [별표 3]을 빌려 쓴 것이며, 영양은 5일 평균으로 판정합니다.</span>","리포트 근거 문구");
/* 7. 클로드 식단 조합 연결 (2026-12-17): 클로드가 고르고, 코드가 판정·보정 (public/mvp/our-ai.js, app/api/mvp-compose) */
rep('<script src="/mvp/our-special.js"></script>','<script src="/mvp/our-special.js"></script>\n<script src="/mvp/our-ai.js"></script>',"AI 스크립트");
rep('["메뉴 조합","코드 (우리 조합 방식)"]','["메뉴 조합","클로드 (AI 조합)"]',"단계 이름 AI");
rep('["다시 조합","모의 → 코드"]','["다시 조합","코드 (문제 칸 보정)"]',"단계 이름 보정");
rep('"unmet","chg"];','"unmet","chg","ai"];',"계획 키");
rep('    const r=generate();\n    S.week=r.week;S.chg=[];S.retries=r.retries;S.unmet=r.score>0;','    const r=await aiGenerate(requestFilter().ex);S.ai={src:r.src,meta:r.meta};\n    S.week=r.week;S.chg=[];S.retries=0;S.unmet=aiScore(r.week)>0;',"생성을 클로드로");
rep('짜는 중 (${k}/${total}) · 앞 주 식단을 보고 반복 금지를 이어서 셉니다.','짜는 중 (${k}/${total}) · 클로드가 후보 안에서 메뉴를 고르고 있습니다(수십 초 걸릴 수 있음). 판정은 코드가 우리 기준으로 합니다.',"진행 문구 AI");
rep('el.innerHTML=`${pnav}${mealNav}\n  <div class="whead">','el.innerHTML=`${pnav}${mealNav}${aiBanner()}\n  <div class="whead">',"AI 안내");
rep('${(S.chg||[]).includes(d+"-"+slot)?"chg":""}" data-cell','${(S.chg||[]).includes(d+"-"+slot)?"chg":""} ${S.ai&&S.ai.meta&&S.ai.meta.mode==="ai"&&S.ai.src[d+"-"+slot]==="code"?"bycode":""}" data-cell',"코드 칸 표시");
rep('if(S.swaps.some(s=>s.day===d&&s.slot===slot))tags.push("바꾼 메뉴");','if(S.swaps.some(s=>s.day===d&&s.slot===slot))tags.push("바꾼 메뉴");if(S.ai&&S.ai.meta&&S.ai.meta.mode==="ai"&&S.ai.src[d+"-"+slot]==="code")tags.push("코드가 고친 칸");',"코드 칸 글");
/* 8. 밥도 반복 검사 (2026-12-17 사용자 결정) */
rep('items.forEach((n,slot)=>{if(slot===0||slot===5||FOODS[n].blank)return;\n    const hit=prevDays','items.forEach((n,slot)=>{if(slot===5||FOODS[n].blank)return;   /* 밥도 반복 검사 (2026-12-17) */\n    const hit=prevDays',"밥 반복");
/* 9. 이름만 다른 흰밥(공기밥·밥·흰밥)은 같은 밥으로 반복 검사 (2026-12-17 사용자 결정, riceKey는 our-engine.js) */
rep('const hit=prevDays(week,d,S.cond.repeat).find(p=>p.names.includes(n));','const hit=prevDays(week,d,S.cond.repeat).find(p=>p.names.some(x=>riceKey(x)===riceKey(n)));',"흰밥 묶음");
/* 10. 식단 만들 때 일부러 기다리는 시간: 원래 0.25초 + 주마다 0.04초 + 0.26초×3 → 합계 0.1초 (처음 0.04초 + 끝 0.02초×3, 2026-12-17 사용자 결정). 계산·클로드 호출 시간은 그대로 */
rep("await sleep(fast?0:40);","","대기 주마다");
rep("await sleep(fast?0:250);","await sleep(fast?0:40);","대기 처음");
rep("await sleep(fast?0:260)}","await sleep(fast?0:20)}","대기 끝");
/* 11. '전체 요일' 줄의 나트륨 체크(메뉴 칸마다 나트륨 mg 표시)를 뺌 (2026-12-17 사용자 결정). 나트륨은 영양 합계·5일 평균 표에 숫자로 그대로 보임. S.filter.na는 저장하지 않아 늘 꺼짐 */
rep('\n    <label class="check"><input type="checkbox" data-opt="na" ${S.filter.na?"checked":""}>나트륨</label>',"","나트륨 체크");
/* 12. 여러 주를 짤 때 먼저 다 짠 주(보통 1주차)를 바로 보여 줌 (2026-12-17 사용자 결정 "1주차부터 보여 줘").
   나머지 주를 짜는 동안은 보기만 하고 누를 수 없음(짜는 중에 다른 주로 넘어가면 결과가 섞이기 때문). 다 짜면 그 주에 그대로 머묾. 클로드 호출 수·시간은 그대로 */
rep("let k=0,res=null,skipped=0;","let k=0,res=null,skipped=0,shown=null;","먼저 보이기 변수");
rep("    if(w===W0&&m===M0)res=r;\n  }\n  setPlan(W0,meals.includes(M0)?M0:meals[0]);",
  "    if(w===W0&&m===M0)res=r;\n    if(!shown&&k<total){shown=[w,m];renderAll();$(\"result\").classList.add(\"partial\")}   /* 먼저 다 짠 주를 바로 보여 줌 */\n  }\n  $(\"result\").classList.remove(\"partial\");\n  if(shown)setPlan(shown[0],shown[1]);else setPlan(W0,meals.includes(M0)?M0:meals[0]);","먼저 보이기");
rep("판정은 코드가 우리 기준으로 합니다.`);","판정은 코드가 우리 기준으로 합니다.${shown?` 먼저 나온 ${wkLabel(shown[0])} 식단은 아래에서 볼 수 있습니다(다 짜면 고칠 수 있습니다).`:\"\"}`);","먼저 보이기 문구");
rep('#result[aria-busy="true"]>*:not(#progress){opacity:.35;pointer-events:none}','#result[aria-busy="true"]>*:not(#progress){opacity:.35;pointer-events:none}\n#result.partial[aria-busy="true"]>#view{opacity:1}   /* 12. 먼저 나온 주는 흐리지 않게 (누르기는 막음) */',"먼저 보이기 흐림");
fs.writeFileSync(OUT,h);console.log("ok",OUT,h.split("\n").length,"줄");
