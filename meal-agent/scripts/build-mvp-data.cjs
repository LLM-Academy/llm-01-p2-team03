// 우리 자료(final-mvp.html)와 저장된 특식 3가지를 동료 화면용 public/mvp/our-data.js로 옮긴다 (2026-12-17)
// 실행: node scripts/build-mvp-data.cjs
const fs=require("fs"),path=require("path");const R=p=>path.join(__dirname,"..",p);
const html=fs.readFileSync(R("public/final-mvp.html"),"utf8").split("\n");
const line=pre=>{const l=html.find(x=>x.startsWith(pre));if(!l)throw new Error("없음: "+pre);return l};
const grab=(pre,end)=>{const i=html.findIndex(x=>x.startsWith(pre));let s="";for(let k=i;k<html.length;k++){s+=html[k]+"\n";if(html[k].trim().endsWith(end))break}return s};
let out="/* 자동 생성: scripts/build-mvp-data.cjs. 원본은 public/final-mvp.html(메뉴·가격·기준)과 data/special-runs/2026-12-16T05-56-10.json(특식). 직접 고치지 말 것 */\n";
out+=grab("const RAW=","};");
out+=line("const PRICE=")+"\n"+line("const FRUIT=")+"\n"+line("const CD=")+"\n";
out+=grab("const KDRI=",";").split("\n")[0]+"\n";
out+=grab("const MICRO=","]];");
const ds=line("const DATA_SRC=");out+=ds+"\n";
// 특식
const run="2026-12-16T05-56-10.json";
const j=JSON.parse(fs.readFileSync(R("data/special-runs/"+run),"utf8"));
const Y=JSON.parse(fs.readFileSync(R("data/yori_ingredients.json"),"utf8")).ingredients;
const CJ=JSON.parse(fs.readFileSync(R("data/cj_low_sugar.json"),"utf8")).products;
const K=[["kcal","에너지(kcal)"],["na","나트륨(mg)"],["sugar","당류(g)"],["carb","탄수화물(g)"],["fiber","식이섬유(g)"],["pg","단백질(g)"],["fat","지방(g)"],["sat","포화지방산(g)"],["va","비타민 A(μg RAE)"],["b1","티아민(mg)"],["b2","리보플라빈(mg)"],["vc","비타민 C(mg)"],["ca","칼슘(mg)"],["fe","철(mg)"]];
const cjMap={kcal:"kcal",na:"sodiumMg",sugar:"sugarG",carb:"carbG",pg:"proteinG",fat:"fatG"};
// 주재료 표시(같은 재료 검사용)는 사람이 정한 값: 레시피의 주된 고기·채소
const ING={"닭강정":["닭고기"],"간장찜닭":["닭고기","감자"],"로제 마라샹궈 덮밥":["소고기"]};
const SAME={"닭강정":["닭강정"],"간장찜닭":["안동찜닭"],"로제 마라샹궈 덮밥":[]}; // 우리 메뉴 중 같은 음식
const SP=j.candidates.map(c=>{const n={},miss={};K.forEach(([k])=>{n[k]=0;miss[k]=[]});
  for(const g of c.candidate.lowSugar){const y=Y[g.name],p=CJ.find(x=>x.name===g.name);
    for(const [k,lab] of K){let v=null;if(y&&y.per100)v=y.per100[lab];else if(p&&cjMap[k])v=p[cjMap[k]];if(v==null)miss[k].push(g.name);else n[k]+=v*g.grams/100}}
  const r=c.result;const dish=c.candidate.dishName;
  return {dish,name:"저당 "+dish+" (특식)",run,rice:c.candidate.lowSugar.some(g=>/^쌀/.test(g.name)),ing:ING[dish]||[],same:SAME[dish]||[],
    n:Object.fromEntries(Object.entries(n).map(([k,v])=>[k,+v.toFixed(3)])),miss:Object.fromEntries(Object.entries(miss).filter(([,a])=>a.length)),
    sugarReg:+r.regular.sugarG.toFixed(2),sugarLow:+r.lowSugar.sugarG.toFixed(2),costPart:Math.round(r.lowSugar.pricePartialWon),noPrice:r.lowSugar.noPrice,pass:r.pass,needsReview:r.needsReview}});
out+="const SPECIALS="+JSON.stringify(SP)+";\n";
fs.writeFileSync(R("public/mvp/our-data.js"),out);
console.log("ok",SP.map(s=>s.name+" "+s.n.kcal.toFixed(1)+"kcal").join(", "));
