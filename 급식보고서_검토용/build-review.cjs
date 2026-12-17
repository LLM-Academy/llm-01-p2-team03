const fs = require("node:fs");
const path = require("node:path");
const source = path.join(__dirname, "..", "공유_2026-12-17", "최종MVP_식단설계_2026-12-17.html");
let html = fs.readFileSync(source, "utf8");
const css = `
#dlg-rep .review-bar{position:sticky;top:0;z-index:2;background:#f2f6f2;border:1px solid #d6e0d6;padding:9px 14px;margin:0 auto 12px;width:min(100%,210mm);display:flex;flex-wrap:wrap;align-items:center;gap:8px;border-radius:8px}
#dlg-rep .review-bar .btn[aria-pressed=true]{background:#174d34;color:white;border-color:#174d34}
#dlg-rep .review-paper{--ink:#153b2d;--line:#d5ded8;--tint:#eff5f0;padding:14mm 13mm;background:white}
#dlg-rep .review-paper .review-head{border-top:4px solid var(--ink);border-bottom:1px solid var(--line);padding:12px 0}
#dlg-rep .review-paper .review-head b{font-size:9pt;color:var(--ink)}
#dlg-rep .review-paper h1{font-size:24pt;line-height:1.22;margin:4px 0 8px;color:var(--ink);font-weight:800}
#dlg-rep .review-paper p{margin:4px 0}
#dlg-rep .review-paper h3{margin:14px 0 6px;border:0;padding:0;color:var(--ink);font-size:12pt;break-after:avoid}
#dlg-rep .review-paper .review-note{font-size:8.5pt;color:#414b44;line-height:1.45}
#dlg-rep .review-paper table{border-collapse:collapse;width:100%;font-size:9pt;line-height:1.4;table-layout:auto}
#dlg-rep .review-paper th,#dlg-rep .review-paper td{border-bottom:1px solid var(--line);padding:5px 7px;text-align:left;vertical-align:top;overflow-wrap:anywhere}
#dlg-rep .review-paper th{background:var(--tint);color:var(--ink);font-weight:700}
#dlg-rep .review-paper .nowrap{white-space:nowrap}
#dlg-rep .review-paper .menu-table :is(th,td):nth-child(n+3){white-space:nowrap}
#dlg-rep .review-paper .menu-table td:nth-child(2){word-break:keep-all}
#dlg-rep .review-paper .menu-table td:nth-child(5){min-width:56px}
#dlg-rep .review-paper .num{text-align:right;font-variant-numeric:tabular-nums}
#dlg-rep .review-paper .review-foot{border-top:1px solid var(--line);margin-top:14px;padding-top:7px}
@media print{
@page{margin:13mm 15mm 14mm;@top-right{content:none}}
#dlg-rep .review-paper{padding:0}
#dlg-rep .review-paper thead{display:table-header-group}
#dlg-rep .review-paper tr{break-inside:avoid}
}
`;
const code = String.raw`
let reviewType = "plan";
const reviews = {plan:"식단 운영계획",actual:"급식 운영실적"};
const sampleCounts = [292,305,298,301,284];
const samplePurchases = [540000,554000,558000,552000,580000];
function reviewTable(headers, rows) {
  return '<table'+(headers[1]==="식단"?' class="menu-table"':'')+'><thead><tr>'+headers.map(h=>'<th scope="col">'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map((v,i)=>'<td'+(i===0?' class="nowrap"':'')+'>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
}
function renderReview() {
  const days = AD(), planCost = costCheck(S.week), target = targets();
  const planHeads = S.cond.heads * days.length;
  const planTotal = planCost.avg * planHeads;
  const actualHeads = sampleCounts.reduce((a,b)=>a+b,0);
  const actualTotal = samplePurchases.reduce((a,b)=>a+b,0);
  const daysInfo = days.map(d=>({d,stat:dayStatus(S.week,d),sum:sums(S.week[d].items)}));
  const exceptions = daysInfo.filter(x=>x.stat.bad);
  const currency = n=>won(n)+"원", meals = n=>won(n)+"식";
  const diff = (n,format)=>(n>0?"+":"")+format(n);
  const date = d=>dstr(d)+" "+DAYS[d];
  const P = reviewType === "plan", title = reviews[reviewType];
  const summary = P ? reviewTable(["급식일","계획 식수","1식 예상 식재료비","1식 식재료비 한도","식단 검증 통과"],
    [[days.length+"일",meals(planHeads),currency(planCost.avg),currency(target.cost),days.length-exceptions.length+"/"+days.length+"일"]])
    : reviewTable(["항목","계획","실적","차이","근거"],[
      ["제공 식수",meals(planHeads),meals(actualHeads),diff(actualHeads-planHeads,meals),"일별 식수 집계 (예시)"],
      ["식재료 구매액",currency(planTotal),currency(actualTotal),diff(actualTotal-Math.round(planTotal),currency),"일별 구매 집계 (예시)"],
      ["1식 식재료비",currency(planCost.avg),currency(actualTotal/actualHeads), diff(Math.round(actualTotal/actualHeads)-Math.round(planCost.avg),currency),"식재료비 ÷ 식수"],
      ["청구액","미산정","미입력","—","계약 조건 및 부가세 기준 확인 후 기재"]
    ]);
  const body = P
    ? '<h3>2. 날짜별 식단과 검증</h3>'+reviewTable(["날짜","식단","1인 열량","1식 식재료비","검증"],daysInfo.map(({d,sum,stat})=>[
      date(d),SL().map(s=>esc(S.week[d].items[s])).join(" · "),'<span class="nowrap">'+won(sum.kcal)+' kcal</span>',currency(planCost.days[d]),stat.bad?"확인 필요":"통과"]))
      +'<h3>3. 영양사 검토</h3>'
      +(exceptions.length?reviewTable(["날짜","확인 항목","영양사 메모"],exceptions.map(({d,stat})=>[
        date(d),esc([...stat.n,...stat.r].map(x=>x.label).join(", ")),"검토 전 (예시)"])):"<p>이 주의 일별 검사에서 확인이 필요한 항목이 없습니다.</p>")
      +'<p class="review-note">검증 결과는 프로젝트의 일별 영양·식단 구성 검사 기준으로 집계했습니다.</p>'
    : '<h3>2. 일별 식수 및 구매 내역</h3>'+reviewTable(["날짜","계획 식수","제공 식수","식재료 구매액"],days.map((d,i)=>[date(d),meals(S.cond.heads),meals(sampleCounts[i]),currency(samplePurchases[i])]))
      +'<h3>3. 위생 점검과 고객 의견</h3>'+reviewTable(["날짜","점검 결과 또는 고객 의견","조치","상태"],[
        [date(days[1]),"자체 위생 점검 1회 (예시)","점검 결과 기록","완료"],
        [date(days[3]),"국의 간이 세다는 의견 1건 (예시)","다음 주 국의 염도 확인","예정"]])
      +'<p class="review-note">만족도 조사 미실시 (예시). 다음 주에는 국 염도 확인과 배식 전 점검을 진행할 예정입니다.</p>';
  $("rep-body").innerHTML =
    '<div class="review-bar no-print" role="group" aria-label="보고서 종류">'+Object.entries(reviews).map(([key,label])=>
      '<button type="button" class="btn" data-review="'+key+'" aria-pressed="'+(reviewType===key)+'">'+label+'</button>').join('')
    +'</div><article class="paper review-paper"><header class="review-head"><b>중식 1주 · 검토용 시안</b><h1>'+title+'</h1><p>'
    +esc(S.cond.site)+'　|　2027. 01. 04.~01. 08.　|　중식</p><p class="review-note">'
    +(P?'식단 상태: 예시 확정 · 계약 식단가 6,500원/식':'실적 상태: 예시 입력 · 계약 방식: 식단가제')+'</p></header>'
    +'<h3>1. '+(P?'운영계획 요약':'계획 대비 운영실적')+'</h3>'+summary
    +(P?'<p class="review-note">주간 식재료비 추정액 '+currency(planTotal)+' · 주간 식재료비 한도 '+currency(target.cost*planHeads)+'</p>':'')
    +body+'<footer class="review-foot review-note">'
    +(P?'식단과 영양·원가 수치는 프로젝트 식단 생성 및 검증 결과입니다.':'식수·구매액·점검·고객 의견은 양식 검토용으로 입력한 가상 실적입니다.')
    +'</footer></article>';
}
$("rep-body").addEventListener("click",e=>{
  const b=e.target.closest("[data-review]");if(!b)return;
  reviewType=b.dataset.review;renderReview();
  $("rep-body").querySelector('[aria-pressed="true"]').focus({preventScroll:true});
  $("rep-body").scrollTop=0;
});
`;
function replaceOnce(from, to) {
  if (!html.includes(from)) throw new Error("시안 연결 위치가 없습니다: " + from);
  html = html.replace(from, () => to);
}
replaceOnce("</head>", "<style>" + css + "</style></head>");
replaceOnce("const OPEN={", code + "\nconst OPEN={");
replaceOnce('rep:()=>{REP_MEALS=null;REP_SCOPE=WEEKS().length>1?"all":"wk";renderRep();$("dlg-rep").showModal()}', 'rep:()=>{renderReview();$("dlg-rep").showModal()}');
replaceOnce('renderAll();\n</script>', `
S.cond={...S.cond,period:{start:"2027-01-04",end:"2027-01-08"},site:"대전 ○○사업장",heads:300,price:6500,foodPct:55,off:[],meals:["lunch"],days:[0,1,2,3,4],comp:{breakfast:4,lunch:6,dinner:5},share:{breakfast:0.3333,lunch:0.3333,dinner:0.3333},male:60,repeat:3,protein:"animal",excluded:[],request:"",prefer:[],special:-1,swaps:[]};
WS=monOf(pdate(S.cond.period.start));
const previousRandom=Math.random;
let sampleSeed=1493;
try {
  Math.random=()=>{sampleSeed=(Math.imul(1664525,sampleSeed)+1013904223)>>>0;return sampleSeed/4294967296};
  S.week=generate().week;
} finally { Math.random=previousRandom; }
S.confirmed=true;
$("rep-xls").hidden=true;
$("h-rep").textContent="급식 운영 보고서 미리보기";
renderAll();
const reviewParams=new URLSearchParams(location.search);
if(reviewParams.get("view")==="actual")reviewType="actual";
const openReport=document.querySelector('.wh-r [data-open="rep"],.wh-cf [data-open="rep"]');
if(openReport)openReport.click();else OPEN.rep();
$("rep-print").onclick=()=>{
  DOC_TITLE=document.title;
  document.title=reviews[reviewType]+"_중식1주_검토용";
  document.body.classList.add("print-rep");
  window.print();
};
if(reviewParams.has("print"))document.body.classList.add("print-rep");
</script>`);
fs.writeFileSync(path.join(__dirname, "급식보고서_중식1주_검토용.html"), html);

