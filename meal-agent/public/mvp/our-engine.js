/* 우리 식단 짜기 (2026-12-17). public/final-mvp.html의 mock()과 같은 방법·점수식을 동료 화면 자료 형식(FOODS)에 맞게 옮김.
   바뀐 점: 급식일 수(휴무)·끼니별 칸 수(4~6개)·잠근 칸·고정 칸(특식)을 받는다. 빠른 계산(가지치기)은 2026-12-17에 옮김 — 같은 난수면 원래 코드와 같은 식단(기록 95).
   방법: 요일마다 출발점 8개 × 한 칸씩 같은 역할 메뉴 전부로 바꿔 보기(최대 6바퀴) → 한 주 전체를 5일 평균 점수로 2바퀴 다듬기.
   점수 = 1순위 BASIC_M × [기본 기준(gap) + 규칙 1건당 10 + 하루 식재료비 초과 + 같은 주 김치·메뉴 반복] + 2순위 [나트륨·권장섭취량(gapRef) + 지난 주 김치 × VAR_W].
   BASIC_M·NA_W·RNI_W·VAR_W 값과 근거는 final-mvp.html 주석(실패 노트 29·30)과 같다. 나트륨은 판정에 세지 않고 2순위로 낮추기만 한다.
   메뉴끼리 맛이 어울리는지는 판단하지 못한다(영양사 확인). AI가 짠 것이 아니라 코드가 짠 것이다. */
const OUR_W={BASIC_M:100,NA_W:10,RNI_W:5,VAR_W:0.05,COST_LAST:1e4,RESTARTS:8,PASSES:6,WEEK_PASSES:2};
/* 이름만 다른 흰밥은 같은 밥으로 봄 (반복 검사, 2026-12-17 사용자 결정) */
const WHITE_RICE=["공기밥","밥","흰밥"];const riceKey=n=>WHITE_RICE.includes(n)?"흰밥":n;
const OUR_MK=["va","b1","b2","vc","ca","fe"];
/* o = {ds:[요일], use:[칸], fixed:{"d-s":이름}, locked:{"d-s":이름}, ex:Set, T:기준, rep, prot, past:[[이름..]] (가까운 날부터), lastKim:Set, avoid:{d:Set} } */
function ourCompose(o){
  const W=OUR_W,T=o.T,NM=Object.keys(FOODS),ID=new Map(NM.map((n,i)=>[n,i])),NF=NM.length,NMI=6;
  const NV=new Float64Array(NF*8),MV=new Float64Array(NF*NMI),COST=new Float64Array(NF),PROTA=new Uint8Array(NF),PROTP=new Uint8Array(NF),KIM=new Int32Array(NF),ING=[];
  const ingId=new Map(),kimId=new Map(),kb=n=>n.replace(/\(소\)$/,"");
  for(let i=0;i<NF;i++){const f=FOODS[NM[i]];const v=[f.kcal,f.na,f.sugar,f.carb,f.fiber,f.pg,f.fat,f.sat];for(let k=0;k<8;k++)NV[i*8+k]=+v[k]||0;
    for(let k=0;k<NMI;k++)MV[i*NMI+k]=+f[OUR_MK[k]]||0;COST[i]=+f.price||0;
    PROTA[i]=f.prot==="animal"?1:0;PROTP[i]=f.prot==="plant"&&f.role!=="rice"?1:0;
    const b=kb(NM[i]);if(!kimId.has(b))kimId.set(b,kimId.size);KIM[i]=kimId.get(b);
    const g=Array.isArray(f.ing)?f.ing:(f.ing?[f.ing]:[]);ING.push(g.map(x=>{if(!ingId.has(x))ingId.set(x,ingId.size);return ingId.get(x)}))}
  const CAN=new Int32Array(NF);for(let i=0;i<NF;i++){const k=riceKey(NM[i]);CAN[i]=ID.has(k)?ID.get(k):i}
  const B=ID.get(BLANK),KLO=T.kcalLo,KHI=T.kcalHi,EAR=OUR_MK.map(k=>T.ear[k]),RNI=OUR_MK.map(k=>T.rni[k]);
  const PREF=new Uint8Array(NF);(o.prefer?[...o.prefer]:[]).forEach(n=>{if(ID.has(n))PREF[ID.get(n)]=1});
  const PAST=(o.past||[]).map(a=>a.map(n=>ID.has(n)?ID.get(n):-1));
  const lastKim=new Uint8Array(kimId.size+1);(o.lastKim||[]).forEach(n=>{const b=kb(n);if(kimId.has(b))lastKim[kimId.get(b)]=1});
  const ds=o.ds,nd=ds.length,use=o.use;
  const avoid=ds.map(d=>{const a=new Uint8Array(NF);(o.avoid&&o.avoid[d]?[...o.avoid[d]]:[]).forEach(n=>{if(ID.has(n))a[ID.get(n)]=1});return a});
  /* 칸별 후보 */
  const poolIds=role=>{const r=[];for(let i=0;i<NF;i++){const f=FOODS[NM[i]];if(f.role===role&&!f.nodata&&!o.ex.has(NM[i]))r.push(i)}return r};
  const RP={};const cand=(di,s)=>{const d=ds[di],key=d+"-"+s;
    if(!use.includes(s))return [B];
    const fx=(o.fixed&&o.fixed[key])||(o.locked&&o.locked[key]);if(fx&&ID.has(fx))return [ID.get(fx)];
    const role=ROLES[s][0];return RP[role]||(RP[role]=poolIds(role))};
  const C=ds.map((_,di)=>ROLES.map((_,s)=>cand(di,s)));
  function nut(ids,n){let kcal=0,na=0,sugar=0,carb=0,fiber=0,pg=0,fat=0,sat=0;const ms=new Float64Array(NMI);
    for(const i of ids){const o8=i*8;kcal+=NV[o8];na+=NV[o8+1];sugar+=NV[o8+2];carb+=NV[o8+3];fiber+=NV[o8+4];pg+=NV[o8+5];fat+=NV[o8+6];sat+=NV[o8+7];for(let k=0;k<NMI;k++)ms[k]+=MV[i*NMI+k]}
    kcal/=n;na/=n;sugar/=n;carb/=n;fiber/=n;pg/=n;fat/=n;sat/=n;
    const kOut=Math.max(0,KLO-kcal)+Math.max(0,kcal-KHI);let g=(kOut>0?1+2*kOut/T.kcal:0)+Math.max(0,T.fiber-fiber)/T.fiber;
    if(kcal>0){const sp=sugar*400/kcal,cp=carb*400/kcal,pp=pg*400/kcal,fp=fat*900/kcal,ap=sat*900/kcal,out=x=>x>0?1+x:0;
      g+=out(Math.max(0,sp-T.sugarPct)/T.sugarPct)+out((Math.max(0,T.carb[0]-cp)+Math.max(0,cp-T.carb[1]))/100)
        +out((Math.max(0,T.prot[0]-pp)+Math.max(0,pp-T.prot[1]))/100)+out((Math.max(0,T.fat[0]-fp)+Math.max(0,fp-T.fat[1]))/100)+out(Math.max(0,ap-T.sat)/T.sat)}
    let gr=W.NA_W*Math.max(0,na-T.na)/T.na;
    for(let k=0;k<NMI;k++){const s=ms[k]/n;if(EAR[k]>0)g+=Math.max(0,EAR[k]-s)/EAR[k];if(RNI[k]>0)gr+=W.RNI_W*Math.max(0,RNI[k]-s)/RNI[k]}
    return [g,gr]}
  const dayK=it=>{let k=0;for(const i of it)k+=NV[i*8];const x=Math.max(0,KLO-k)+Math.max(0,k-KHI);return x>0?1+2*x/T.kcal:0};
  const costOver=it=>{let s=0;for(const i of it)s+=COST[i];return s>T.cost?10+(s-T.cost)/T.cost:0};
  /* 규칙 수: 반복(국·주찬·부찬, 앞의 rep 급식일), 같은 주재료(밥 빼고), 단백질 */
  function rules(D,di){const it=D[di];let r=0;
    for(let s=0;s<=4;s++){const x=it[s];if(x===B)continue;let cnt=0,hit=false;   // 밥도 반복 검사(2026-12-17 사용자 결정)
      for(let e=di-1;e>=0&&cnt<o.rep;e--,cnt++){if(D[e]&&D[e].some(y=>CAN[y]===CAN[x])){hit=true;break}}
      if(!hit)for(let j=0;cnt<o.rep&&j<PAST.length;j++,cnt++){if(PAST[j].some(y=>y>=0&&CAN[y]===CAN[x])){hit=true;break}}
      if(hit)r++}
    const seen=new Set();for(let s=1;s<=5;s++)for(const g of ING[it[s]]){if(seen.has(g))r++;else seen.add(g)}
    if(o.prot!=="off"){let a=false,p=false;for(const i of it){if(PROTA[i])a=true;if(PROTP[i])p=true}
      if(o.prot==="animal"&&!a)r++;else if(o.prot==="plant"&&!a&&!p)r++;else if(o.prot==="both"&&(!a||!p))r++}
    for(const i of it)if(avoid[di][i])r+=0.1; // 지난 특식 날 곁들임 피하기 (특식 날만, 규칙보다 가볍게)
    return r}
  const D=[];
  const dayScore=(di,it,prevKim,prevAll,usedIng)=>{D[di]=it;const r=rules(D,di);let reuse=0;for(let s=1;s<=5;s++){if(ING[it[s]].some(g=>usedIng.has(g)))reuse++}
    const kimRep=it[5]!==B&&prevKim.has(KIM[it[5]])?1:0;let wr=0;for(let s=0;s<=4;s++)if(it[s]!==B&&prevAll.has(CAN[it[s]]))wr++;
    const lk=it[5]!==B&&lastKim[KIM[it[5]]]?1:0;const [g,gr]=nut(it,1);let pf=0;for(const i of it)pf+=PREF[i];
    return W.COST_LAST*(W.BASIC_M*(g+10*r+costOver(it)+kimRep+wr)+gr+W.VAR_W*lk-pf)-0.001*reuse};   // 더 넣을 메뉴: 2순위에서 1개당 1을 뺌 (근거 없는 값, 기본 기준은 해치지 않음)
  /* 빠른 계산 (2026-12-17, 사용자 "문제 안 생기는 한도 내에서 시간 줄여", 기록 95). 조합 방법·점수식·순서·난수 쓰는 순서는 위 dayScore·아래 wScore와 같고 계산만 빠르게:
     한 칸을 바꿔 볼 때 나머지 칸 몫은 한 번만 세고, 영양·원가 합은 원래와 같은 순서(앞 칸 → 후보 → 뒤 칸)로 더함.
     영양 몫은 0 이상이라, 영양을 빼고(또는 비타민·무기질을 빼고) 센 점수로도 지금 최선보다 나을 수 없는 후보는 건너뜀 — 고르는 결과는 같음.
     final-mvp.html 빠른 계산판(2026-12-14, 실패 노트 31)과 같은 방법. 원래 코드: 백업/our-engine_속도개선전_20261217_0110.js */
  const CL=W.COST_LAST,BM=W.BASIC_M,VW=W.VAR_W,outF=x=>x>0?1+x:0,msum=new Float64Array(NMI);let GA=0,GRA=0,G=0,GR=0;
  /* nut()과 같은 값을 두 단계로: nutA = 열량·식이섬유·비율 몫(GA)과 나트륨 몫(GRA), nutB = 비타민·무기질 몫을 더해 G·GR 완성. pre = arr[0..s-1]의 합 */
  function nutA(pre,n,arr,s,len,nd){let kcal=pre[0],na=pre[1],sugar=pre[2],carb=pre[3],fiber=pre[4],pg=pre[5],fat=pre[6],sat=pre[7];
    {const o8=n*8;kcal+=NV[o8];na+=NV[o8+1];sugar+=NV[o8+2];carb+=NV[o8+3];fiber+=NV[o8+4];pg+=NV[o8+5];fat+=NV[o8+6];sat+=NV[o8+7]}
    for(let i=s+1;i<len;i++){const o8=arr[i]*8;kcal+=NV[o8];na+=NV[o8+1];sugar+=NV[o8+2];carb+=NV[o8+3];fiber+=NV[o8+4];pg+=NV[o8+5];fat+=NV[o8+6];sat+=NV[o8+7]}
    kcal/=nd;na/=nd;sugar/=nd;carb/=nd;fiber/=nd;pg/=nd;fat/=nd;sat/=nd;
    const kOut=Math.max(0,KLO-kcal)+Math.max(0,kcal-KHI);let g=(kOut>0?1+2*kOut/T.kcal:0)+Math.max(0,T.fiber-fiber)/T.fiber;
    if(kcal>0){const sp=sugar*400/kcal,cp=carb*400/kcal,pp=pg*400/kcal,fp=fat*900/kcal,ap=sat*900/kcal;
      g+=outF(Math.max(0,sp-T.sugarPct)/T.sugarPct)+outF((Math.max(0,T.carb[0]-cp)+Math.max(0,cp-T.carb[1]))/100)
        +outF((Math.max(0,T.prot[0]-pp)+Math.max(0,pp-T.prot[1]))/100)+outF((Math.max(0,T.fat[0]-fp)+Math.max(0,fp-T.fat[1]))/100)+outF(Math.max(0,ap-T.sat)/T.sat)}
    GA=g;GRA=W.NA_W*Math.max(0,na-T.na)/T.na}
  function nutB(pre,n,arr,s,len,nd){for(let k=0;k<NMI;k++)msum[k]=pre[8+k];
    {const m=n*NMI;for(let k=0;k<NMI;k++)msum[k]+=MV[m+k]}
    for(let i=s+1;i<len;i++){const m=arr[i]*NMI;for(let k=0;k<NMI;k++)msum[k]+=MV[m+k]}
    let g=GA,gr=GRA;for(let k=0;k<NMI;k++){const sv=msum[k]/nd;if(EAR[k]>0)g+=Math.max(0,EAR[k]-sv)/EAR[k];if(RNI[k]>0)gr+=W.RNI_W*Math.max(0,RNI[k]-sv)/RNI[k]}
    G=g;GR=gr}
  /* 영양 몫의 하한(싸게, 건너뛰기에만 씀): 합을 '앞 칸 합 + 후보 + 뒤 칸 합'으로 바로 구해 더하는 순서가 달라 끝자리가 조금 다를 수 있음(1e-11 수준).
     그보다 넉넉한 여유(열량·나트륨 1e-6, 식이섬유·비율 1e-9)를 빼서 언제나 nutA·nutB 값(G·GR) 이하가 되게 함. 점수 계산에는 쓰지 않음 */
  let LG=0,LGR=0;const oS=x=>x>1e-9?1+x-1e-9:0;
  function nutLB(pre,rest,n,nd){const o8=n*8;
    const kcal=(pre[0]+NV[o8]+rest[0])/nd,na=(pre[1]+NV[o8+1]+rest[1])/nd,sugar=(pre[2]+NV[o8+2]+rest[2])/nd,carb=(pre[3]+NV[o8+3]+rest[3])/nd,
      fiber=(pre[4]+NV[o8+4]+rest[4])/nd,pg=(pre[5]+NV[o8+5]+rest[5])/nd,fat=(pre[6]+NV[o8+6]+rest[6])/nd,sat=(pre[7]+NV[o8+7]+rest[7])/nd;
    const kOut=Math.max(0,KLO-kcal-1e-6)+Math.max(0,kcal-KHI-1e-6);let g=(kOut>0?1+2*kOut/T.kcal:0)+Math.max(0,T.fiber-fiber-1e-9)/T.fiber;
    if(kcal>1){const sp=sugar*400/kcal,cp=carb*400/kcal,pp=pg*400/kcal,fp=fat*900/kcal,ap=sat*900/kcal;
      g+=oS(Math.max(0,sp-T.sugarPct)/T.sugarPct)+oS((Math.max(0,T.carb[0]-cp)+Math.max(0,cp-T.carb[1]))/100)
        +oS((Math.max(0,T.prot[0]-pp)+Math.max(0,pp-T.prot[1]))/100)+oS((Math.max(0,T.fat[0]-fp)+Math.max(0,fp-T.fat[1]))/100)+oS(Math.max(0,ap-T.sat)/T.sat)}
    LG=g;LGR=W.NA_W*Math.max(0,na-T.na-1e-6)/T.na}
  const usedIng=new Set();
  const repMark=new Uint8Array(NF),REUSE=new Uint8Array(NF),WRM=new Uint8Array(NF),ingCnt=new Int32Array(ingId.size+1),pre=new Float64Array(8+NMI),rest8=new Float64Array(8),PM=o.prot;
  for(let di=0;di<nd;di++){
    const prevKim=new Set(),prevAll=new Set();for(let e=0;e<di;e++){if(D[e][5]!==B)prevKim.add(KIM[D[e][5]]);D[e].forEach(x=>prevAll.add(CAN[x]))}
    /* 이 요일에서 변하지 않는 것: 반복 검사 창(rules와 같은 앞의 rep일), 이미 쓴 주재료(reuse), 같은 주 앞 요일 메뉴(wr) */
    repMark.fill(0);{let cnt=0;for(let e=di-1;e>=0&&cnt<o.rep;e--,cnt++)for(const y of D[e])repMark[CAN[y]]=1;for(let j=0;cnt<o.rep&&j<PAST.length;j++,cnt++)for(const y of PAST[j])if(y>=0)repMark[CAN[y]]=1}
    for(let i=0;i<NF;i++){REUSE[i]=ING[i].some(g=>usedIng.has(g))?1:0;WRM[i]=i!==B&&prevAll.has(CAN[i])?1:0}
    const AV=avoid[di];
    /* dayScore(di, cur에서 s칸만 n으로 바꾼 것)과 같은 값. 지금 최선(curS)보다 나은 후보만 받음 */
    const slotBest=(cur,s,curS)=>{let rep=0,reuse=0,wr=0,pf=0,dup=0,avK=0,pa=false,pp=false;
      for(let t=0;t<6;t++){if(t===s)continue;const x=cur[t];
        if(t<=4){if(x!==B&&repMark[CAN[x]])rep++;wr+=WRM[x]}
        if(t>=1){reuse+=REUSE[x];const L=ING[x];for(let q=0;q<L.length;q++){if(ingCnt[L[q]]++>0)dup++}}
        if(PROTA[x])pa=true;if(PROTP[x])pp=true;pf+=PREF[x];avK+=AV[x]}
      pre.fill(0);let pc=0;for(let t=0;t<s;t++){const x=cur[t],o8=x*8,m=x*NMI;for(let q=0;q<8;q++)pre[q]+=NV[o8+q];for(let q=0;q<NMI;q++)pre[8+q]+=MV[m+q];pc+=COST[x]}
      rest8.fill(0);for(let t=s+1;t<6;t++){const o8=cur[t]*8;for(let q=0;q<8;q++)rest8[q]+=NV[o8+q]}
      let bn=cur[s];const old=cur[s],cs=C[di][s],k5=cur[5];
      for(let j=0;j<cs.length;j++){const n=cs[j];if(n===old||cur.includes(n))continue;
        let ri=rep,dp=dup;if(s<=4&&n!==B&&repMark[CAN[n]])ri++;
        if(s>=1){const L=ING[n];for(let q=0;q<L.length;q++){if(ingCnt[L[q]]>0)dp++;ingCnt[L[q]]++}for(let q=0;q<L.length;q++)ingCnt[L[q]]--}
        ri+=dp;
        if(PM!=="off"){const a=pa||PROTA[n]===1,p=pp||PROTP[n]===1;if(PM==="animal"&&!a)ri++;else if(PM==="plant"&&!a&&!p)ri++;else if(PM==="both"&&(!a||!p))ri++}
        let r=ri;const ak=avK+AV[n];for(let q=0;q<ak;q++)r+=0.1;   // rules처럼 0.1을 하나씩 더함(같은 값)
        let c=pc;c+=COST[n];for(let t=s+1;t<6;t++)c+=COST[cur[t]];const over=c>T.cost?10+(c-T.cost)/T.cost:0;
        const kx=s===5?n:k5,kimRep=kx!==B&&prevKim.has(KIM[kx])?1:0,lk=kx!==B&&lastKim[KIM[kx]]?1:0;
        const wrn=wr+(s<=4?WRM[n]:0),pfn=pf+PREF[n],ru=reuse+(s>=1?REUSE[n]:0);
        if(CL*(BM*(10*r+over+kimRep+wrn)+VW*lk-pfn)-0.001*5>=curS-1e-9)continue;   // 영양 몫이 0이고 reuse가 최대(5)여도 못 이김
        nutLB(pre,rest8,n,1);
        if(CL*(BM*(LG+10*r+over+kimRep+wrn)+LGR+VW*lk-pfn)-0.001*ru>=curS-1e-9)continue;   // 영양 몫의 하한으로도 못 이김
        nutA(pre,n,cur,s,6,1);
        if(CL*(BM*(GA+10*r+over+kimRep+wrn)+GRA+VW*lk-pfn)-0.001*ru>=curS-1e-9)continue;   // 비타민·무기질 몫이 0이어도 못 이김
        nutB(pre,n,cur,s,6,1);
        const sc=CL*(BM*(G+10*r+over+kimRep+wrn)+GR+VW*lk-pfn)-0.001*ru;
        if(sc<curS-1e-9){curS=sc;bn=n}}
      for(let t=1;t<6;t++){if(t===s)continue;const L=ING[cur[t]];for(let q=0;q<L.length;q++)ingCnt[L[q]]--}
      return [bn,curS]};
    let best=null,bestS=Infinity;
    for(let k=0;k<W.RESTARTS;k++){const cur=[];C[di].forEach(p=>{const q=p.filter(n=>!cur.includes(n));const a=q.length?q:p;cur.push(a[Math.floor(Math.random()*a.length)])});
      let curS=dayScore(di,cur.slice(),prevKim,prevAll,usedIng);
      for(let pass=0;pass<W.PASSES;pass++){let ch=false;
        for(let s=0;s<6;s++){if(C[di][s].length<2)continue;const old=cur[s];const rs=slotBest(cur,s,curS);curS=rs[1];
          if(rs[0]!==old){cur[s]=rs[0];ch=true}}
        if(!ch)break}
      if(curS<bestS){bestS=curS;best=cur.slice()}}
    D[di]=best;for(let s=1;s<=5;s++)ING[best[s]].forEach(g=>usedIng.add(g))}
  /* 한 주 다듬기: 5일 평균 점수 */
  const wScore=()=>{let r=0,dk=0,ov=0;for(let di=0;di<nd;di++){r+=rules(D,di);dk+=dayK(D[di]);ov+=costOver(D[di])}
    const ks=new Set(),dsn=new Set();let kd=0,dd=0,lk=0;
    for(let di=0;di<nd;di++){const x=D[di][5];if(x!==B){if(ks.has(KIM[x]))kd++;else ks.add(KIM[x]);if(lastKim[KIM[x]])lk++}for(let s=0;s<=4;s++){const y=D[di][s];if(y===B)continue;if(dsn.has(CAN[y]))dd++;else dsn.add(CAN[y])}}
    let pf=0;for(const it of D)for(const i of it)pf+=PREF[i];const [g,gr]=nut(D.flat(),nd);return W.COST_LAST*(W.BASIC_M*(g+dk+10*r+ov+kd+dd)+gr+W.VAR_W*lk-pf)};
  let curW=wScore();
  /* 빠른 한 주 다듬기: wScore(한 칸만 바꾼 한 주)와 같은 값. 다른 요일 몫(rules·dayK·costOver)은 한 번만 세고, 바꾼 요일과 그 요일을 반복 검사 창에 넣는 뒤 요일만 다시 셈.
     요일 몫을 더하는 순서와 영양 합의 순서는 wScore와 같음. 하한(규칙·영양)으로도 못 이기는 후보는 건너뜀 */
  /* rules()와 같은 값(정수 몫을 센 뒤 0.1을 같은 순서로 더함). Set·some 대신 표시 배열을 써서 빠르게 */
  const ingSt=new Int32Array(ingId.size+1);let ist=0;
  function ruleF(Dx,di){const it=Dx[di];let r=0;
    for(let s=0;s<=4;s++){const x=it[s];if(x===B)continue;const cx=CAN[x];let cnt=0,hit=false;
      for(let e=di-1;e>=0&&cnt<o.rep;e--,cnt++){const de=Dx[e];if(de){for(let q=0;q<de.length;q++)if(CAN[de[q]]===cx){hit=true;break}}if(hit)break}
      if(!hit)for(let j=0;cnt<o.rep&&j<PAST.length;j++,cnt++){const pj=PAST[j];for(let q=0;q<pj.length;q++){const y=pj[q];if(y>=0&&CAN[y]===cx){hit=true;break}}if(hit)break}
      if(hit)r++}
    ist++;for(let s=1;s<=5;s++){const L=ING[it[s]];for(let q=0;q<L.length;q++){if(ingSt[L[q]]===ist)r++;else ingSt[L[q]]=ist}}
    if(o.prot!=="off"){let a=false,p=false;for(let q=0;q<it.length;q++){const i=it[q];if(PROTA[i])a=true;if(PROTP[i])p=true}
      if(o.prot==="animal"&&!a)r++;else if(o.prot==="plant"&&!a&&!p)r++;else if(o.prot==="both"&&(!a||!p))r++}
    const av=avoid[di];for(let q=0;q<it.length;q++)if(av[it[q]])r+=0.1;
    return r}
  const rE=new Float64Array(nd),dkE=new Float64Array(nd),ovE=new Float64Array(nd),ALL=new Int32Array(nd*6),preW=new Float64Array(8+NMI),restW=new Float64Array(8),kimC=new Int32Array(kimId.size+1),dishC=new Int32Array(NF);
  for(let pass=0;pass<W.WEEK_PASSES;pass++){let ch=false;
    for(let di=0;di<nd;di++)for(let s=0;s<6;s++){const cs=C[di][s];if(cs.length<2)continue;const old=D[di];let bn=-1;
      for(let e=0;e<nd;e++){rE[e]=ruleF(D,e);dkE[e]=dayK(D[e]);ovE[e]=costOver(D[e])}
      for(let e=0;e<nd;e++)for(let t=0;t<6;t++)ALL[e*6+t]=D[e][t];
      const pos=di*6+s,len=nd*6;preW.fill(0);for(let i=0;i<pos;i++){const x=ALL[i],o8=x*8,m=x*NMI;for(let q=0;q<8;q++)preW[q]+=NV[o8+q];for(let q=0;q<NMI;q++)preW[8+q]+=MV[m+q]}
      restW.fill(0);for(let i=pos+1;i<len;i++){const o8=ALL[i]*8;for(let q=0;q<8;q++)restW[q]+=NV[o8+q]}
      let pfB=0;for(let i=0;i<len;i++)if(i!==pos)pfB+=PREF[ALL[i]];
      const eMax=Math.min(nd-1,di+o.rep);
      /* 규칙 몫의 하한: 바뀌는 요일(이 요일과 반복 창이 겹치는 뒤 요일)을 0으로 둔 합 */
      let rLow=0;for(let e=0;e<nd;e++)rLow+=(e===di||(e>di&&e<=eMax))?0:rE[e];
      /* 같은 주 김치·메뉴 반복: 이 칸을 뺀 나머지로 세 두고 후보 몫만 더함(중복 수 = 전체 − 종류 수라 순서와 무관) */
      let kdB=0,ddB=0,lkB=0;
      for(let e=0;e<nd;e++)for(let t=0;t<6;t++){if(e===di&&t===s)continue;const x=D[e][t];if(x===B)continue;
        if(t===5){const kb=KIM[x];if(kimC[kb]++>0)kdB++;if(lastKim[kb])lkB++}else{if(dishC[CAN[x]]++>0)ddB++}}
      const tr=old.slice();D[di]=tr;
      for(let j=0;j<cs.length;j++){const n=cs[j];if(old.includes(n))continue;tr[s]=n;
        let kd=kdB,dd=ddB,lk=lkB;if(n!==B){if(s===5){const kb=KIM[n];if(kimC[kb]>0)kd++;if(lastKim[kb])lk++}else if(dishC[CAN[n]]>0)dd++}
        let dk=0,ov=0;const dkT=dayK(tr),ovT=costOver(tr);for(let e=0;e<nd;e++){if(e===di){dk+=dkT;ov+=ovT}else{dk+=dkE[e];ov+=ovE[e]}}
        const pf=pfB+PREF[n];
        nutLB(preW,restW,n,nd);
        if(CL*(BM*(LG+dk+10*rLow+ov+kd+dd)+LGR+VW*lk-pf)>=curW-1e-9)continue;   // 규칙·영양 몫의 하한으로도 못 이김
        let r=0;for(let e=0;e<nd;e++)r+=(e===di||(e>di&&e<=eMax))?ruleF(D,e):rE[e];
        nutA(preW,n,ALL,pos,len,nd);
        if(CL*(BM*(GA+dk+10*r+ov+kd+dd)+GRA+VW*lk-pf)>=curW-1e-9)continue;
        nutB(preW,n,ALL,pos,len,nd);
        const sc=CL*(BM*(G+dk+10*r+ov+kd+dd)+GR+VW*lk-pf);
        if(sc<curW-1e-9){curW=sc;bn=n}}
      for(let e=0;e<nd;e++)for(let t=0;t<6;t++){if(e===di&&t===s)continue;const x=e===di?old[t]:D[e][t];if(x===B)continue;if(t===5)kimC[KIM[x]]--;else dishC[CAN[x]]--}   // 센 것을 되돌림
      D[di]=old;if(bn>=0){const t2=old.slice();t2[s]=bn;D[di]=t2;ch=true}}
    if(!ch)break}
  const res={};ds.forEach((d,di)=>res[d]=D[di].map(i=>NM[i]));return res}
