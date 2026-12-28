import{n as s,f as m}from"./index-C1pxq14P.js";function r(t){return t.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")}function o(t,i){const e=document.getElementById("printArea");if(!e){window.print();return}const p=document.title;document.title=t,e.innerHTML=`<div class="print-doc"><h1>${r(t)}</h1>${i}</div>`,window.print(),window.setTimeout(()=>{document.title=p},500)}function u(t,i){const e=t.filter(n=>!n.is_sample),l=(e.length?e:t).map(n=>{const a=s(n.people).map(c=>c.name).join(", ");return`<article class="print-entry">
        <div class="print-meta">${r(m(n.entry_date,i))}</div>
        <h2>${r(n.title||n.entry_date)}</h2>
        <p>${r(n.transcript)}</p>
        ${a?`<p class="print-people">People: ${r(a)}</p>`:""}
      </article>`}).join("");o("Aaj — My Diary",l)}function f(t,i){const e=(t||"").split(/\n+/).filter(Boolean).map(p=>`<p>${r(p)}</p>`).join("");o("Aaj — Weekly Letter",`<p class="print-meta">${r(i)}</p>${e}`)}export{u as a,f as p};
