/* 동료에게 보낼 단독 파일 만들기 (2026-12-17).
   public/mvp/index.html + our-*.js + 저장된 특식 레시피를 HTML 한 파일에 넣어, 서버 없이 더블클릭으로 열리게 한다.
   - 식단 짜기: 코드 조합(클로드를 부르지 않음, 요금 없음). /api/mvp-compose 대신 {mock:true}를 돌려준다.
   - 특식: data/special-runs의 저장본을 /api/special GET과 같은 모양으로 넣는다. 화면 시험 승인 기록은 넣지 않는다.
   - 특식 승인·반려: 서버와 같은 검사 후 그 브라우저(localStorage)에만 기록한다.
   - 키(.env.local)는 읽지 않는다.
   실행: node scripts/build-share-file.cjs  →  ../공유_2026-12-17/최종MVP_식단설계_2026-12-17.html */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const MVP = path.join(ROOT, "public", "mvp");
const RUNS = ["2026-12-16T05-56-10.json"]; // app/api/special/route.ts 와 같은 목록
const OUT_DIR = path.join(ROOT, "..", "공유_2026-12-17");
const OUT = path.join(OUT_DIR, "최종MVP_식단설계_2026-12-17.html");

const read = (p) => fs.readFileSync(p, "utf-8");
const once = (s, a, b) => {
  const n = s.split(a).length - 1;
  if (n !== 1) throw new Error(`바꿀 곳이 ${n}번 나옴: ${a.slice(0, 60)}`);
  return s.replace(a, () => b);
};

// /api/special GET과 같은 모양
const runs = RUNS.map((file) => {
  const run = JSON.parse(read(path.join(ROOT, "data", "special-runs", file)));
  return {
    run: file,
    candidates: run.candidates.map((c, i) => ({
      no: i + 1,
      dishName: c.candidate?.dishName,
      cookType: c.candidate?.cookType,
      baseRecipe: c.candidate?.baseRecipe,
      sources: c.candidate?.sources ?? [],
      regular: c.candidate?.regular ?? [],
      lowSugar: c.candidate?.lowSugar ?? [],
      steps: c.candidate?.stepTargets ?? [],
      result: c.result ? { pass: c.result.pass, checks: c.result.checks, needsReview: c.result.needsReview, swaps: c.result.swaps, regular: c.result.regular, lowSugar: c.result.lowSugar } : null,
    })),
  };
});
const json = JSON.stringify({ runs }).replace(/</g, "\\u003c");

const shim = `<script>
/* 단독 파일 (2026-12-17): 서버 없이 열리게 함. 식단은 코드 조합(클로드 호출 없음), 특식 레시피는 저장본, 승인·반려는 이 브라우저에만 기록 */
(function(){
  var SP=${json};
  var KEY="share-special-approvals";
  function load(){try{return JSON.parse(localStorage.getItem(KEY)||"[]")}catch(e){return []}}
  function res(o,s){return new Response(JSON.stringify(o),{status:s||200,headers:{"Content-Type":"application/json"}})}
  var orig=window.fetch?window.fetch.bind(window):null;
  window.fetch=function(u,opt){
    var url=String(u&&u.url||u);
    if(/\\/api\\/mvp-compose$/.test(url))return Promise.resolve(res({mock:true}));
    if(/\\/api\\/special$/.test(url)){
      if(!opt||!opt.method||opt.method==="GET")return Promise.resolve(res({runs:SP.runs,approvals:load()}));
      var b={};try{b=JSON.parse(opt.body||"{}")}catch(e){}
      var run=SP.runs.find(function(r){return r.run===b.run}),no=Number(b.no);
      var decision=b.decision==="승인"?"승인":b.decision==="반려"?"반려":null;
      if(!run||!Number.isInteger(no)||!decision)return Promise.resolve(res({error:"실행 파일·후보 번호·결정(승인/반려)이 필요합니다."},400));
      var cook=decision==="승인"&&b.cookableChecked===true;
      if(decision==="승인"&&!cook)return Promise.resolve(res({error:"승인하려면 급식 주방에서 만들 수 있는지 확인(조리 가능 확인)이 필요합니다."},400));
      var c=run.candidates[no-1];
      if(!c||!c.result)return Promise.resolve(res({error:"후보 "+no+"번이 없거나 레시피가 없습니다."},400));
      if(decision==="승인"&&!c.result.pass)return Promise.resolve(res({error:"코드 검사를 통과하지 못한 후보는 승인할 수 없습니다."},400));
      var rec={at:new Date().toISOString(),run:run.run,no:no,dishName:c.dishName,decision:decision,cookableChecked:cook,needsReview:c.result.needsReview==null?null:c.result.needsReview,memo:String(b.memo==null?"":b.memo).slice(0,300),checkPass:c.result.pass,via:"단독 파일"};
      var L=load();L.push(rec);try{localStorage.setItem(KEY,JSON.stringify(L))}catch(e){}
      return Promise.resolve(res({ok:true,rec:rec}));
    }
    return orig?orig(u,opt):Promise.reject(new Error("fetch 없음"));
  };
})();
</script>`;

const inline = (name, code) => `<script>/* ${name} */\n${code}\n</script>`;

let html = read(path.join(MVP, "index.html"));
let ai = read(path.join(MVP, "our-ai.js"));
ai = ai.split("모의 모드 서버라 클로드를 부르지 않음").join("단독 파일이라 클로드를 부르지 않음");

html = once(html, '<script src="/mvp/our-data.js"></script>', shim + "\n" + inline("our-data.js", read(path.join(MVP, "our-data.js"))));
html = once(html, '<script src="/mvp/our-engine.js"></script>', inline("our-engine.js", read(path.join(MVP, "our-engine.js"))));
html = once(html, '<script src="/mvp/our-special.js"></script>', inline("our-special.js", read(path.join(MVP, "our-special.js"))));
html = once(html, '<script src="/mvp/our-ai.js"></script>', inline("our-ai.js", ai));

if (/ANTHROPIC|sk-ant-|NAVER_|DATA_GO_KR_KEY/.test(html)) throw new Error("키로 보이는 글자가 들어 있음");
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT, html, "utf-8");
console.log("만듦:", OUT, (Buffer.byteLength(html) / 1024).toFixed(0) + " KB");
