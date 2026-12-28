/* Shared content + behaviour for every redesign mockup. Load BEFORE the page's own script. */
window.AAJ = {
  prompt: { en: "What was the smallest good moment of today?" },
  // The one entry every mockup shows in data-part="entry" (index 2)
  week: [
    { d: 19, day: "Sat", lang: "gu", mood: "mixed", score: 0, title: "બા નો ફોન, ગરમ દૂધ", win: "અધૂરું કામ પૂરું કર્યું", people: ["Baa"] },
    { d: 20, day: "Sun", lang: "hi", mood: "tired", score: -1, title: "भारी दिन, थोड़ा आराम", win: "फोन बंद करके आधा घंटा आराम किया", people: ["Mummy"] },
    { d: 21, day: "Mon", lang: "hi-Latn", mood: "happy", score: 2, title: "Teen din wala kaam, finally done", win: "woh wala kaam ho gaya", people: ["Priya", "Rohan"] },
    { d: 22, day: "Tue", lang: "en", mood: "calm", score: 1, title: "A day without a headline", win: "I cooked dal and rice", people: ["Papa"] },
    { d: 23, day: "Wed", lang: "gu", mood: "happy", score: 2, title: "ભજીયાં અને જૂની નોટબુક", win: "એક-બે તો પૂરાં પણ થઈ ગયાં છે", people: ["Rohan"] },
    { d: 24, day: "Thu", lang: "hi-Latn", mood: "stressed", score: -2, title: "Restless mann, kal ki list", win: "kal ki list bana li", people: ["Mummy"] },
    { d: 25, day: "Fri", lang: "hi", mood: "happy", score: 2, title: "हल्का मन, लंबी सैर", win: "अगले महीने की छोटी-सी यात्रा की योजना बनाई", people: ["Aman"] },
  ],
  entry: {
    date: "Monday, 21 December", mood: "happy", lang: "hi-Latn", title: "Teen din wala kaam, finally done",
    transcript: "Aaj finally woh wala kaam ho gaya jisme teen din se atka tha. Priya ne bola, 'dekha, bas overthink ho raha tha.' Sach mein, solution saamne tha, dimag hi idhar-udhar ghoom raha tha. Shaam ko Rohan ke saath chai pi aur ghar aake bina phone dekhe khana khaya. Chhoti si jeet hai, par mood full fresh ho gaya. Kal subah pehle sabse mushkil kaam, phone baad mein.",
    win: "woh wala kaam ho gaya jisme teen din se atka tha",
    intention: "Kal subah pehle sabse mushkil kaam, phone baad mein",
    tags: [ // each quote is an exact substring of transcript
      { name: "Priya", kind: "person", quote: "Priya ne bola" },
      { name: "Rohan", kind: "person", quote: "Rohan ke saath chai pi" },
      { name: "work", kind: "theme", quote: "woh wala kaam ho gaya" },
      { name: "food", kind: "theme", quote: "bina phone dekhe khana khaya" },
    ],
  },
  ask: { q: "When did I last meet Rohan?", a: "Wednesday, 23 December. You ate bhajiya together in the old lane and talked about childhood.",
         quote: "રોહન સાથે જૂની ગલીમાં ભજીયાં ખાધાં", from: "ભજીયાં અને જૂની નોટબુક",
         q2: "When did I go to the gym?", a2: "No entry records that." },
  letter: { range: "19 to 25 December", text: [
    "This week you spoke every day, in three languages.",
    "It began with Baa on the phone telling you to drink warm milk, and home felt far away. Sunday was heavy. By Monday the work you had been stuck on for three days was done, and you had chai with Rohan.",
    "Thursday was restless until Mummy said “sab ho jayega, pehle khana kha le.” On Friday you took a long walk with Aman and planned a small trip for next month." ] },
  live: "આજે સવારે બા નો ફોન આવ્યો, phir office mein thoda kaam tha, aur shaam ko I just sat by the window with chai.",
};
/* Behaviours (opt in with attributes):
   [data-mic]            click = simulated recording. Toggles .is-recording on its closest [data-part];
                         types AAJ.live into that part's [data-live]; counts in its [data-timer];
                         adds .is-done when finished. aria-pressed is kept in sync.
   [data-quote="..."]    click = highlights that exact text with <mark> inside closest [data-part] [data-transcript]
   .is-recording also gets --level (0..1) updated ~12x/s for waveforms. */
document.addEventListener("click", (ev) => {
  const q = ev.target.closest("[data-quote]");
  if (q) {
    const part = q.closest("[data-part]") || document, t = part.querySelector("[data-transcript]");
    if (!t) return;
    const text = t.textContent, i = text.indexOf(q.dataset.quote);
    part.querySelectorAll("[data-quote]").forEach((b) => b.setAttribute("aria-pressed", b === q));
    if (i < 0) return;
    const m = document.createElement("mark"); m.textContent = q.dataset.quote;
    t.replaceChildren(text.slice(0, i), m, text.slice(i + q.dataset.quote.length));
    return;
  }
  const mic = ev.target.closest("[data-mic]");
  if (!mic) return;
  const part = mic.closest("[data-part]") || document.body;
  const live = part.querySelector("[data-live]"), timer = part.querySelector("[data-timer]");
  const stop = () => { clearInterval(part._t); part._t = null; part.classList.remove("is-recording"); part.classList.add("is-done"); mic.setAttribute("aria-pressed", "false"); };
  if (part._t) return stop();
  part.classList.remove("is-done"); part.classList.add("is-recording"); mic.setAttribute("aria-pressed", "true");
  const words = AAJ.live.split(" "); let n = 0;
  part._t = setInterval(() => {
    n++;
    part.style.setProperty("--level", (0.25 + Math.random() * 0.75).toFixed(2));
    if (timer) timer.textContent = "0:" + String(Math.floor(n / 12)).padStart(2, "0");
    if (live) live.textContent = words.slice(0, Math.ceil(n / 3)).join(" ");
    if (n / 3 >= words.length + 2) stop();
  }, 83);
});
/* Gallery support: page.html#only-entry shows just that part and reports its height to the parent. */
addEventListener("DOMContentLoaded", () => {
  const m = location.hash.match(/^#only-(\w+)$/); if (!m) return;
  const part = document.querySelector(`[data-part="${m[1]}"]`); if (!part) return;
  for (let e = part; e !== document.body; e = e.parentElement)
    for (const s of e.parentElement.children) if (s !== e && !/^(SCRIPT|STYLE|LINK)$/.test(s.tagName)) s.style.setProperty("display", "none", "important");
  document.documentElement.style.overflow = "hidden";
  const send = () => parent.postMessage({ aajPart: m[1], h: Math.ceil(part.getBoundingClientRect().height) }, "*");
  new ResizeObserver(send).observe(part); addEventListener("load", send);
});
