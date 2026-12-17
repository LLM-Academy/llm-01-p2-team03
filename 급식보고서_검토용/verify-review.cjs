const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const dir = __dirname;
const profile = fs.mkdtempSync(path.join(dir,".chrome-review-"));
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe",[
  "--headless","--no-sandbox","--disable-gpu","--disable-background-networking","--no-first-run","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"
],{stdio:"inherit",windowsHide:true});
const pause = ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const p = path.join(profile,"DevToolsActivePort");
  for(let i=0; !fs.existsSync(p) && i<100; i++)await pause(100);
  const port = fs.readFileSync(p,"utf8").split(/\r?\n/)[0];
  const pages = await (await fetch("http://127.0.0.1:"+port+"/json/list")).json();
  const ws = new WebSocket(pages[0].webSocketDebuggerUrl);
  await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});
  let id=0;
  const pending = new Map();
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const [r,j]=pending.get(m.id);pending.delete(m.id);m.error?j(m.error):r(m.result)}};
  const send=(method,params={})=>new Promise((r,j)=>{pending.set(++id,[r,j]);ws.send(JSON.stringify({id,method,params}))});
  const evalJs=async expression=>{const x=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(x.exceptionDetails)throw Error(JSON.stringify(x.exceptionDetails));return x.result.value};
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:1120,deviceScaleFactor:1,mobile:false});
  await send("Page.navigate",{url:pathToFileURL(path.join(dir,"급식보고서_중식1주_검토용.html")).href});
  for(let i=0;i<100;i++){if(await evalJs('!!document.querySelector(".review-paper")'))break;await pause(100)}
  for(const [type,title] of [["plan","식단_운영계획"],["actual","급식_운영실적"]]){
    if(type==="actual") await evalJs('document.querySelector("[data-review=actual]").click()');
    await evalJs('document.fonts.ready.then(()=>true)');
    const observed=await evalJs('({heading:document.querySelector(".review-paper h1").textContent, open:document.querySelector("#dlg-rep").open,text:document.querySelector(".review-paper").innerText})');
    if(!observed.open || observed.heading!==title.replaceAll("_"," ") || !observed.text.includes(type==="plan"?"1,500식":"1,480식"))throw Error(JSON.stringify(observed));
    const screen=await send("Page.captureScreenshot",{format:"png",captureBeyondViewport:false});
    fs.writeFileSync(path.join(dir,title+"_미리보기.png"),Buffer.from(screen.data,"base64"));
    await evalJs('window.print=()=>{window.reviewPrintRequested=true};document.querySelector("#rep-print").click();if(!window.reviewPrintRequested)throw Error("인쇄 버튼 미동작")');
    const pdf=await send("Page.printToPDF",{printBackground:true,preferCSSPageSize:true});
    fs.writeFileSync(path.join(dir,title+".pdf"),Buffer.from(pdf.data,"base64"));
    await evalJs('document.body.classList.remove("print-rep")');
    console.log(title,observed.text.slice(0,270));
  }
  ws.close();
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>chrome.kill());


