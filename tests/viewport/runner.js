"use strict";
const $ = id => document.getElementById(id), frame = $("frame");
const routes = {today:"#micBtn",calendar:'form[role="search"]',insights:"h1",letter:"h1",settings:"#deviceRecoveryCode",landing:".ld-hero"};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
let run=0;
async function inspect(route,lang,theme,width){
  localStorage.setItem("aaj_theme", JSON.stringify(theme));
  localStorage.setItem("aaj_lang", JSON.stringify(lang));
  localStorage.setItem("aaj_privacy_accepted","true");
  frame.width=width; frame.height=width<640?844:900;
  const loaded=new Promise(r=>frame.addEventListener("load",r,{once:true}));
  frame.src=(route==="landing"?"/landing":"/")+"?fixture="+(++run)+(route==="landing"?"":"#"+route);
  await loaded;
  const d=frame.contentDocument,w=frame.contentWindow;
  for(let n=0;n<120&&!d.querySelector(routes[route]);n++)await wait(35);
  check(d.querySelector(routes[route]),"page did not render");
  await d.fonts.ready;
  // Wait for CSS and motion to settle before measuring.
  await wait(280);
  const css=el=>w.getComputedStyle(el), rect=el=>el.getBoundingClientRect(), visible=el=>!!el&&el.getClientRects().length>0;
  check(d.documentElement.dataset.theme===theme,"theme mismatch");
  if(route!=="landing")check(d.documentElement.dataset.lang===lang,"language mismatch");
  check(w.innerWidth===width,"wrong frame viewport");
  check(d.documentElement.scrollWidth<=d.documentElement.clientWidth+1,"document has horizontal overflow");
  if(route==="landing"){
    const menu=d.getElementById("ld-menu-button");
    check(visible(menu)===(width<=850),"unexpected mobile menu visibility");
    if(width<640)check(rect(menu).height>=43.9,"small landing menu target");
    return;
  }
  const main=d.getElementById("main"), dock=d.querySelector("nav.fixed");
  check(main,"missing main landmark");
  if(width>=1024){check(!visible(dock),"mobile dock visible on desktop");return;}
  check(visible(dock),"missing mobile dock");
  check(parseFloat(css(main).paddingBottom)>=rect(dock).height,"dock may cover last action");
  for(const el of [...d.querySelectorAll('#main textarea,#main select,#main input[type="text"],#main input[type="search"],#main input[type="password"]')].filter(visible))
    check(parseFloat(css(el).fontSize)>=16,"phone text editor smaller than 16px");
  if(route==="settings"){
    const field=d.getElementById("deviceRecoveryCode"),toggle=d.querySelector('[aria-controls="deviceRecoveryCode"]');
    check(field.type==="password","recovery code is exposed");
    check(toggle&&toggle.getAttribute("aria-label"),"reveal button missing accessible name");
    toggle.click();await wait(40);check(field.type==="text","reveal did not toggle");
    toggle.click();await wait(40);check(field.type==="password","hide did not toggle");
  }
}
async function matrix(all){
  $("single").disabled=$("matrix").disabled=true;$("failures").replaceChildren();let passed=0,failed=0;
  const cases=all?[390,1280].flatMap(w=>["light","dark"].flatMap(t=>["en","gu","hi","bn","ta"].flatMap(l=>Object.keys(routes).filter(r=>r!=="landing"||l==="en").map(r=>[r,l,t,w]))))
    :[[$("route").value,$("lang").value,$("theme").value,Number($("width").value)]];
  for(const c of cases){$("status").textContent="Checking "+c.join(" · ");try{await inspect(...c);passed++}catch(e){failed++;const li=document.createElement("li");li.textContent=c.join(" · ")+": "+e.message;$("failures").append(li)}}
  $("status").textContent=passed+" passed · "+failed+" failed ("+cases.length+" layouts)";
  $("single").disabled=$("matrix").disabled=false;
}
$("single").onclick=()=>matrix(false);$("matrix").onclick=()=>matrix(true);matrix(false);
