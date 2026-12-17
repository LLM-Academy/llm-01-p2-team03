/* 클로드 식단 조합 (2026-12-17). 역할 나눔:
   코드 — 후보 추리기(역할별 약 150개), 판정(우리 기준), 문제 칸 고치기(우리 조합 방식으로 문제 요일만 다시 짬)
   클로드 — 후보 안에서 한 주 메뉴를 고르고 요일마다 구성 의도를 씀 (/api/mvp-compose, 키는 서버에만)
   모의 모드 서버에서는 클로드를 부르지 않고 코드 조합으로 대신한다(화면에 '코드 조합'으로 표시). 실패해도 자동으로 다시 부르지 않는다. */
const AI_QUOTA={rice:12,soup:30,main:40,side:55,kimchi:10};
function aiCandidates(o){
  const T=o.T,out=[],past=new Set((o.past||[]).slice(0,o.rep).flat().map(riceKey));
  const rank=f=>{let s=(f.fiber||0)/T.fiber;OUR_MK.forEach(k=>{if(T.ear[k]>0)s+=Math.min(1.5,(f[k]||0)/T.ear[k])});return s/Math.max(0.15,(f.kcal||0)/T.kcal)-(f.sat||0)/10};
  Object.entries(AI_QUOTA).forEach(([role,q])=>{
    let pool=Object.values(FOODS).filter(f=>f.role===role&&!f.nodata&&!f.blank&&!o.ex.has(f.name)&&!(role!=="kimchi"&&past.has(riceKey(f.name))));
    const pref=pool.filter(f=>o.prefer&&o.prefer.has(f.name));
    const byRank=pool.slice().sort((a,b)=>rank(b)-rank(a)).slice(0,Math.ceil(q/2));
    const rest=pool.filter(f=>!byRank.includes(f)).sort(()=>Math.random()-0.5).slice(0,q-byRank.length);
    [...new Set([...pref,...byRank,...rest])].forEach(f=>out.push(f));
  });
  const r=(x,d=1)=>Math.round((+x||0)*10**d)/10**d,RK={rice:"밥",soup:"국",main:"주찬",side:"부찬",kimchi:"김치"};
  return out.map(f=>[f.name,RK[f.role],ingA(f).join("·")||"-",r(f.kcal,0),r(f.na,0),r(f.sugar),r(f.carb),r(f.fiber),r(f.pg),r(f.fat),r(f.sat),r(f.va,0),r(f.b1,2),r(f.b2,2),r(f.vc,0),r(f.ca,0),r(f.fe),r(f.price,0)]);
}
function aiScore(week){return AD().reduce((a,d)=>a+ruleIssues(week,d).filter(x=>x.k!=="nodata").length,0)+weekAvg(week).bad.size}
/* 반환: {week, src:{"d-s":"ai"|"code"|"fixed"}, meta:{mode:"ai"|"code", ...}} */
async function aiCall(body){let resp=null,err=null;
  try{const r=await fetch("/api/mvp-compose",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});resp=await r.json();if(!r.ok)err=resp.error||("HTTP "+r.status)}catch(e){err=String(e)}
  return {resp,err}}
/* 클로드 결과를 칸에 넣음. 쓸 수 없는 이름은 빈칸으로 두고 bad에 적음 */
function aiPlace(o,out){const week=[],src={},notes={},fixed={},bad=[];
  o.ds.forEach(d=>{const row=(out.days||[]).find(x=>x.day&&x.day.startsWith(DAYS[d]));notes[d]=row?row.note:"";const items=[];
    ROLES.forEach(([role],s)=>{const k=d+"-"+s,fx=o.fixed[k]||o.locked[k];
      if(!o.use.includes(s)){items[s]=BLANK;return}
      if(fx){items[s]=fx;src[k]="fixed";fixed[k]=fx;return}
      const n=row&&row.menu?String(row.menu[s]||"").trim():"";
      if(FOODS[n]&&FOODS[n].role===role&&!o.ex.has(n)){items[s]=n;src[k]="ai";fixed[k]=n}else{items[s]=BLANK;src[k]="code";bad.push(k+":"+(n||"빈칸"))}});
    week[d]={items}});
  return {week,src,notes,fixed,bad}}
/* 코드 판정 결과를 클로드에게 줄 말로 */
function aiIssues(P){const w=P.week,out=[],RK=["밥","국","주찬","부찬1","부찬2","김치"];
  P.bad.forEach(x=>{const [k,n]=x.split(":");const [d,s]=k.split("-").map(Number);out.push(`${DAYS[d]} ${RK[s]}: '${n}'은(는) 이 칸 역할의 후보가 아니거나 비어 있음`)});
  if(!P.bad.length){const wa=weekAvg(w);[...wa.bad].forEach(([k,v])=>out.push(`5일 평균 ${(AVG_KEYS.find(x=>x[0]===k)||[k,k])[1]} ${v}`));
    AD().forEach(d=>ruleIssues(w,d).filter(x=>x.k!=="nodata").forEach(x=>out.push(`${DAYS[d]} ${x.label}`)))}
  return out}
function aiAvgText(w){const a=weekAvg(w).a,r=x=>Math.round(x*10)/10;return `열량 ${r(a.kcal)} kcal, 당류 ${r(a.sugarPct)}%, 식이섬유 ${r(a.fiber)} g, 탄수화물 ${r(a.carbPct)}%, 단백질 ${r(a.pgPct)}%, 지방 ${r(a.fatPct)}%, 포화지방 ${r(a.satPct)}%, 비타민A ${r(a.va)}, 티아민 ${Math.round(a.b1*100)/100}, 리보플라빈 ${Math.round(a.b2*100)/100}, 비타민C ${r(a.vc)}, 칼슘 ${r(a.ca)}, 철 ${r(a.fe)}, 식재료비 ${Math.round(a.price)}원`}
function aiDaysText(w){const r=x=>Math.round(x*10)/10;return AD().map(d=>{const s=sums(w[d].items),k=s.kcal||1;return `- ${DAYS[d]}: 열량 ${Math.round(s.kcal)} kcal, 탄수화물 ${r(s.carb*400/k)}%, 단백질 ${r(s.pg*400/k)}%, 지방 ${r(s.fat*900/k)}%, 식이섬유 ${r(s.fiber)} g, 식재료비 ${Math.round(s.price)}원`}).join("\n")}
/* 순서: 클로드 1회 → 코드 판정 → 문제가 있으면 클로드 1회 더(이유를 알려 줌) → 그래도 남으면 코드가 고침. 실패해도 더 부르지 않음 */
/* 이 화면을 연 동안 서버가 한 번 '모의 모드'라고 답하면 다시 묻지 않고 바로 코드 조합(서버 왕복·후보 추리기 생략, 2026-12-17 기록 95).
   모의 서버(3100)와 실제 서버(3000)는 주소가 달라 한 화면에서 섞이지 않음. 호출 실패는 모의로 보지 않음 */
let AI_MOCK=false;
function aiCodeOnly(o,reason){const g=generate();const src={};AD().forEach(d=>SL().forEach(s=>src[d+"-"+s]=(o.fixed[d+"-"+s]||o.locked[d+"-"+s])?"fixed":"code"));
  return {week:g.week,src,meta:{mode:"code",reason}}}
async function aiGenerate(ex){
  if(AI_MOCK)return aiCodeOnly(ourOpts(ex),"모의 모드 서버라 클로드를 부르지 않음");
  const o=ourOpts(ex),cand=aiCandidates(o);
  const protText={animal:"매끼 동물성 단백질 반찬 1개 이상",plant:"매끼 동물성 또는 두부·콩 반찬 1개 이상",both:"매끼 동물성과 식물성 단백질 반찬 각 1개 이상",off:"검사 안 함"}[o.prot]||o.prot;
  const body={mealKo:mealKo(),weekLabel:wkLabel(),days:o.ds.map(d=>DAYS[d]),dayName:DAYS,use:o.use,T:o.T,rep:o.rep,protText,
    past:o.past.slice(0,5),fixed:{...o.fixed,...o.locked},avoid:Object.values(o.avoid).flatMap(s=>[...s]),prefer:[...(o.prefer||[])],cand};
  const c1=await aiCall(body);
  if(c1.resp&&c1.resp.mock&&!c1.err)AI_MOCK=true;
  if(!c1.resp||c1.resp.mock||c1.err)return aiCodeOnly(o,c1.err?("클로드 호출 실패: "+c1.err):"모의 모드 서버라 클로드를 부르지 않음");
  const rounds=[{n:1,costUsd:c1.resp.costUsd,seconds:c1.resp.seconds,usage:c1.resp.usage}];
  let P=aiPlace(o,c1.resp.out);
  const fillW=(keep)=>{const oo=ourOpts(ex);oo.fixed={...oo.fixed,...keep};const r=ourCompose(oo);const w=[];AD().forEach(d=>w[d]={items:r[d]});return w};
  /* 판정: 쓸 수 없는 이름 + (그 칸을 잠시 코드로 채운 상태의) 평균·규칙 문제 */
  const judge=P0=>{const out=aiIssues(P0);if(P0.bad.length){const w=fillW(P0.fixed);const wa=weekAvg(w);[...wa.bad].forEach(([k,v])=>out.push(`5일 평균 ${(AVG_KEYS.find(x=>x[0]===k)||[k,k])[1]} ${v}`));AD().forEach(d=>ruleIssues(w,d).filter(x=>x.k!=="nodata").forEach(x=>out.push(`${DAYS[d]} ${x.label}`)));return {out,w}}return {out,w:P0.week}};
  const j1=judge(P);let iss2=null,err2=null;
  if(j1.out.length){
    const c2=await aiCall({...body,revise:{prev:c1.resp.out.days,issues:j1.out,avg:aiAvgText(j1.w),days:aiDaysText(j1.w)}});
    if(c2.resp&&!c2.err&&c2.resp.out){rounds.push({n:2,costUsd:c2.resp.costUsd,seconds:c2.resp.seconds,usage:c2.resp.usage});P=aiPlace(o,c2.resp.out);iss2=judge(P).out}
    else err2=c2.err||"응답 없음";
  }
  const week=P.week,src=P.src,fixed=P.fixed,notes=P.notes,bad=P.bad;
  let cur=bad.length?fillW(fixed):week;
  let sc=aiScore(cur),freed=new Set(),guard=0;
  while(sc>0&&guard++<o.ds.length){let best=null;
    o.ds.forEach(d=>{if(freed.has(d))return;const keep={};Object.entries(fixed).forEach(([k,v])=>{const dd=+k.split("-")[0];if(dd!==d&&!freed.has(dd))keep[k]=v;else if(src[k]==="fixed")keep[k]=v});
      const w=fillW(keep),s2=aiScore(w);if(!best||s2<best.s)best={d,w,s:s2}});
    if(!best||best.s>=sc)break;freed.add(best.d);cur=best.w;sc=best.s}
  AD().forEach(d=>SL().forEach(s=>{const k=d+"-"+s;if(src[k]==="ai"&&cur[d].items[s]!==week[d].items[s])src[k]="code"}));
  const nAi=Object.values(src).filter(v=>v==="ai").length,nCode=Object.values(src).filter(v=>v==="code").length;
  const cost=rounds.reduce((a,r)=>a+(r.costUsd||0),0),secs=rounds.reduce((a,r)=>a+(r.seconds||0),0);
  return {week:cur,src,meta:{mode:"ai",model:c1.resp.model,costUsd:+cost.toFixed(4),seconds:secs,rounds,notes,bad,nAi,nCode,cand:cand.length,left:sc,before:j1.out,before2:iss2,err2}};
}
/* 식단 표 위 안내: 누가 짰는지 */
function aiBanner(){const a=S.ai;if(!a||!a.meta||!S.week)return "";const m=a.meta;
  /* 모의 모드·단독 파일에서는 안내를 띄우지 않음(사용자 결정 2026-12-17). 실제 모드에서 클로드 호출이 실패해 코드로 대신한 때만 알림 */
  if(m.mode!=="ai")return /^클로드 호출 실패/.test(m.reason||"")?`<div class="aib code"><b>코드 조합</b> · ${esc(m.reason)} · 판정은 코드(우리 기준)</div>`:"";
  const nt=AD().filter(d=>m.notes&&m.notes[d]).map(d=>{const c=SL().filter(s2=>a.src[d+"-"+s2]==="code").length;return `<li><b>${DAYS[d]}</b> ${esc(m.notes[d])}${c?` <i>(이 날 ${c}칸은 코드가 고쳐 이 설명과 다를 수 있음)</i>`:""}</li>`}).join("");
  return `<div class="aib ai"><div><b>AI 조합</b> · ${esc(m.model||"")} · 클로드가 고른 칸 ${m.nAi} · 코드가 고친 칸 ${m.nCode}${m.bad&&m.bad.length?` (후보에 없는 이름 ${m.bad.length})`:""} · 호출 ${(m.rounds||[1]).length}회 · 후보 ${m.cand}개 · ${m.seconds?m.seconds.toFixed(0)+"초":""}${m.costUsd!=null?` · 약 $${m.costUsd}`:""}</div><div class="aib-s">판정은 코드(우리 기준) · 고친 칸은 표에 '코드가 고친 칸'으로 표시${m.before&&m.before.length?` · 1회차에서 코드가 찾은 문제: ${esc(m.before.join(", "))} → 클로드가 다시 짬${m.before2?` · 2회차에서 남은 문제: ${m.before2.length?esc(m.before2.join(", ")):"없음"}`:""}${m.err2?` · 2회차 실패: ${esc(m.err2)}`:""}`:" · 1회차에서 문제 없음"}${m.left?` · 고친 뒤에도 남은 문제 ${m.left}건`:""}</div>${nt?`<details><summary>클로드가 쓴 요일별 구성 의도</summary><ul>${nt}</ul></details>`:""}</div>`}
(function(){const st=document.createElement("style");st.textContent=`.aib{margin:8px 0 10px;padding:8px 12px;border-radius:8px;font-size:13px;line-height:1.5;border:1px solid #cfd8e3;background:#f5f8fc}.aib.ai{border-color:#b9d3f0;background:#eef5fd}.aib .aib-s{color:#556;font-size:12px}.aib details{margin-top:4px}.aib ul{margin:4px 0 0 18px;padding:0}.mcard.bycode{outline:2px dashed #e0a030;outline-offset:-2px}`;document.head.appendChild(st)})();
