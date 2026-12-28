/* Fills shared content into each mockup. Page sets window.D = {week(el), moods:{}, second, greet} first. */
{
  const D = window.D || {}, $$ = (s) => document.querySelectorAll(s);
  const I = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const MIC = I('<rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5"/>');
  $$("[data-micicon]").forEach((e) => (e.innerHTML = MIC));
  $$("[data-f]").forEach((e) => (e.textContent = e.dataset.f.split(".").reduce((o, k) => o[k], AAJ)));
  $$("[data-tags]").forEach((e) => (e.innerHTML = AAJ.entry.tags.map((t) => `<button type="button" aria-pressed="false" data-quote="${t.quote}">${t.name}</button>`).join("")));
  $$("[data-letter]").forEach((e) => (e.innerHTML = AAJ.letter.text.map((t) => `<p>${t}</p>`).join("")));
  $$("[data-foot]").forEach((e) => (e.innerHTML = ["No sign-up. Your diary stays tied to this browser.", "Your voice is transcribed by Sarvam, then the recording is discarded.", "Export everything, or erase it in one tap.", "Entries before 4 am count for the day before."].map((t) => `<li>${t}</li>`).join("") + '<li class="sample">Entries shown here are samples.</li>'));
  const m = D.moods || {}, tabs = (cur) => `<div class="tabs">${[["Today", '<path d="M4 11l8-7 8 7v9H4z"/>'], ["Calendar", '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>'], 0, ["Insights", '<path d="M4 19l5-7 4 3 7-10"/>'], ["Letter", '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 8l9 6 9-6"/>']].map((t) => (t ? `<button type="button" ${t[0] === cur ? 'aria-current="page"' : ""}>${I(t[1])}${t[0]}</button>` : `<button type="button" class="m" aria-label="Record">${MIC}</button>`)).join("")}</div>`;
  const cal = `<div class="ph"><header><span>Aaj</span><span>2026</span></header><div class="bd"><h3>December</h3><div class="mon">${"MTWTFSS".split("").map((d) => `<span>${d}</span>`).join("")}<span></span>${Array.from({ length: 31 }, (_, i) => { const e = AAJ.week.find((w) => w.d === i + 1), c = e && m[e.mood]; return `<button type="button" class="${e ? "has" : ""}${i === 27 ? " now" : ""}" ${c ? `style="--c:${c[0]};--ci:${c[1]}"` : ""} aria-label="${i + 1} December${e ? ", " + e.mood : ""}">${i + 1}</button>`; }).join("")}</div><div class="key">${Object.entries(m).map(([k, c]) => `<span><i style="--c:${c[0]}"></i>${k}</span>`).join("")}</div><h4>Who was in your week</h4><ul class="ppl">${[["Rohan", 2], ["Mummy", 2], ["Baa", 1], ["Papa", 1]].map(([n, c]) => `<li><span>${n}</span><i style="width:${c * 50}%"></i><span>${c}</span></li>`).join("")}</ul></div>${tabs("Calendar")}</div>`;
  const today = `<div class="ph"><header><span>Aaj</span><span>Settings</span></header><div class="bd"><div><h3>${D.greet || "Kem cho?"}</h3><p>Monday, 28 December</p></div><div class="say"><q>${AAJ.prompt.en}</q><button type="button" class="mic" data-mic aria-pressed="false" aria-label="Record today">${D.mic || MIC}</button><p><span data-timer>0:00</span> of about a minute</p><p data-live></p><div class="alt"><button type="button">Type instead</button><button type="button">Photograph a page</button></div></div><h4>Recent days</h4><ul class="rows">${AAJ.week.slice(-3).reverse().map((e) => `<li><b>${e.d}</b><span><strong>${e.title}</strong><small>${e.day}, ${e.mood}</small></span>${m[e.mood] ? `<i style="width:14px;height:14px;border-radius:50%;background:${m[e.mood][0]}"></i>` : ""}</li>`).join("")}</ul></div>${tabs("Today")}</div>`;
  $$("[data-phones]").forEach((e) => { e.className = "phones"; e.innerHTML = today + cal; });
  $$("[data-week]").forEach((e) => (e.innerHTML = AAJ.week.map(D.week).join("")));
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-listen]"); if (!b) return;
    const ps = b.closest("[data-part]").querySelectorAll("[data-letter] p"); let i = 0;
    const end = () => { clearInterval(b._t); b._t = 0; b.textContent = "Listen to the letter"; ps.forEach((p) => (p.style.opacity = "")); };
    if (b._t) return end();
    const step = () => { if (i >= ps.length) return end(); ps.forEach((p, k) => (p.style.opacity = k === i ? 1 : 0.55)); i++; };
    b.textContent = "Stop"; b._t = setInterval(step, 2600); step();
  });
  D.ready && D.ready();
}
