/* 특식 상자 (2026-12-17): 이번 주 특식의 레시피·확인 필요 항목·승인. 레시피는 /api/special에서 읽고(무료, 저장된 파일), 승인·반려도 같은 API로 기록한다.
   저장된 3가지는 새 유행 판정을 받은 적이 없어 "유행 확인 안 됨"으로 보여 준다. 출처 글은 레시피를 만들 때 참고한 글이며 유행 판정이 아니다. */
{const st=document.createElement("style");st.textContent=".sp-box .sp-b{padding:6px 0}.sp-box .sp-p{margin:6px 0;font-size:13px}.sp-box .sp-l{margin:4px 0 8px;padding-left:18px;font-size:13px}.sp-box details{margin:6px 0}.sp-box th.l{text-align:left;white-space:nowrap}.lim.low{color:#8a6d00}";document.head.appendChild(st)}
let SPX=null,SPX_ERR="";
/* 이번 주 특식 상자는 처음에 접혀 나옴(사용자 결정 2026-12-17). 사용자가 펼치면 다시 그려도 펼친 채로 둠 */
let SP_OPEN=false;
function spLoad(){fetch("/api/special").then(r=>r.json()).then(j=>{SPX=j;if(typeof renderAll==="function")renderAll()}).catch(e=>{SPX_ERR="레시피를 읽지 못했습니다: "+e.message;if(typeof renderAll==="function")renderAll()})}
spLoad();
const spEsc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const spNum=(v,d=0)=>v==null?"—":(+v).toLocaleString("ko-KR",{minimumFractionDigits:d,maximumFractionDigits:d});
function specialBox(){
  if(!S.week)return "";
  const x=specialFor();
  if(!x)return S.meal==="lunch"?`<details class="ingd sp-box"><summary>${"★"} 특식 <span class="note">특식 요일 없음</span></summary></details>`:"";
  if(x.skip)return `<details class="ingd sp-box" open><summary>★ 특식 <span class="note">이번 주 없음</span></summary><p class="sp-p">${spEsc(x.skip)}</p></details>`;
  const sp=x.sp,run=SPX&&SPX.runs.find(r=>r.run===sp.run),c=run&&run.candidates.find(k=>k.dishName===sp.dish);
  const apv=SPX?SPX.approvals.filter(a=>a.run===sp.run&&a.dishName===sp.dish):[],last=apv[apv.length-1];
  const NL={kcal:"열량",na:"나트륨",sugar:"당류",carb:"탄수화물",fiber:"식이섬유",pg:"단백질",fat:"지방",sat:"포화지방",va:"비타민 A",b1:"티아민",b2:"리보플라빈",vc:"비타민 C",ca:"칼슘",fe:"철"};
  const miss=Object.entries(sp.miss||{}).map(([k,a])=>`${NL[k]||k}: ${a.map(spEsc).join(", ")}`);
  let h=`<details class="ingd sp-box"${SP_OPEN?" open":""} ontoggle="SP_OPEN=this.open"><summary>★ 이번 주 특식 · ${DAYS[x.d]}요일 <span class="note">유행 확인 안 됨</span></summary><div class="sp-b">
  <p class="sp-n"><b>${spEsc(sp.name)}</b> <small>중식 주찬 칸에 고정${sp.rice?" · 덮밥이라 밥 칸을 비움":""}</small></p>
  <table class="t num"><tbody>
   <tr><th class="l">당류 (1인)</th><td>일반 ${spNum(sp.sugarReg,2)} g → 저당 ${spNum(sp.sugarLow,2)} g</td></tr>
   <tr><th class="l">열량</th><td>${spNum(sp.n.kcal,1)} kcal</td></tr>
   <tr><th class="l">나트륨</th><td>${spNum(sp.n.na)} mg <small>(숫자만 표시, 문제로 세지 않음)</small></td></tr>
   <tr><th class="l">원가</th><td>${spNum(sp.costPart)}원 <small>일부 가격 없음: ${(sp.noPrice||[]).map(spEsc).join(", ")||"—"}</small></td></tr>
  </tbody></table>
  ${miss.length?`<p class="sp-p"><b>값이 없어 0으로 센 것</b><br>${miss.join("<br>")}</p>`:""}`;
  if(SPX_ERR)h+=`<p class="sp-p">${spEsc(SPX_ERR)}</p>`;
  else if(!c)h+=`<p class="sp-p">레시피를 읽는 중입니다.</p>`;
  else{
    const rv=(c.result&&c.result.checks||[]).filter(k=>k.status!=="통과");
    h+=`<p class="sp-p"><b>코드 검사</b> ${c.result&&c.result.pass?"통과":"통과 못 함"} · 확인 필요 ${rv.filter(k=>k.status==="확인 필요").length}건${rv.some(k=>k.status!=="확인 필요")?` · 판정 불가 ${rv.filter(k=>k.status!=="확인 필요").length}건`:""}</p>
    ${rv.length?`<ul class="sp-l">${rv.map(k=>`<li><b>${spEsc(k.label)}</b> — ${spEsc(k.status)}<br><small>${spEsc(k.detail)}</small></li>`).join("")}</ul>`:""}
    <details><summary>재료와 양 (저당, 1인)</summary><ul class="sp-l">${c.lowSugar.map(g=>`<li>${spEsc(g.name)} ${spNum(g.grams,1)} g</li>`).join("")}</ul></details>
    <details><summary>조리 순서와 기구</summary><ol class="sp-l">${c.steps.map(s=>`<li>${spEsc(s.action)}${s.tool&&s.tool!=="해당 없음"?` <small>(${spEsc(s.tool)}${s.tempC?` · ${s.tempC}℃`:""}${s.maxMinutes?` · ${s.minMinutes}~${s.maxMinutes}분`:""})</small>`:""}</li>`).join("")}</ol></details>
    <details><summary>레시피를 만들 때 참고한 글 (유행 판정 아님)</summary><ul class="sp-l">${(c.sources||[]).map(s=>`<li>${spEsc(s.title)}<br><small>${spEsc(s.url)}</small></li>`).join("")}</ul></details>
    <div class="sp-ap"><p class="sp-p"><b>영양사 확인</b> ${last?`마지막 기록: ${spEsc(last.decision)} (${spEsc(new Date(last.at).toLocaleString("ko-KR",{dateStyle:"short",timeStyle:"short"}))}${last.via==="화면"?" · 화면":""})`:"아직 기록 없음"}</p>
      <label class="check"><input type="checkbox" id="sp-cook"> 우리 급식 주방에서 만들 수 있는지 확인함</label>
      <input id="sp-memo" type="text" placeholder="메모 (선택)" style="width:100%;margin:6px 0">
      <div style="display:flex;gap:6px"><button class="btn primary" type="button" onclick="spDecide('승인',${c.no})" ${c.result&&c.result.pass?"":"disabled"}>승인</button><button class="btn" type="button" onclick="spDecide('반려',${c.no})">반려</button></div>
      <p class="sp-p" id="sp-msg" role="status"></p></div>`}
  return h+"</div></details>"}
async function spDecide(decision,no){const sp=specialFor().sp,cook=document.getElementById("sp-cook"),memo=document.getElementById("sp-memo"),msg=document.getElementById("sp-msg");
  if(decision==="승인"&&!(cook&&cook.checked)){msg.textContent="승인하려면 '만들 수 있는지 확인함'에 표시하세요.";return}
  const r=await fetch("/api/special",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({run:sp.run,no,decision,cookableChecked:!!(cook&&cook.checked),memo:memo?memo.value:""})});
  const j=await r.json().catch(()=>({error:"응답을 읽지 못했습니다"}));
  if(!r.ok){msg.textContent=j.error||"기록하지 못했습니다";return}
  spLoad()}
