import type { DiaryEntry } from "../types/aaj";
import { translate, type UiLang } from "../data/i18n";
import { fmtDate } from "./dates";
import { normTags } from "./entries";

function esc(s: string): string {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// Inline linework stays sharp in a PDF and prints even with backgrounds off.
const sunrise = `<svg class="print-sunrise" viewBox="0 0 240 95" aria-hidden="true"
  fill="none" stroke="#24584b" stroke-linecap="round" stroke-linejoin="round">
  <circle cx="145" cy="39" r="22" fill="#e8aa51" stroke="none"/>
  <path stroke="#bd7928" d="M145 3v8m-18-4 4 7m-19 6 8 5m43-18-4 7m18 6-7 5m-61 13h8m56 0h8"/>
  <path stroke-width="1.7" d="M61 20q5-1 9 4 1-5 8-7M85 11q4 0 6 3 2-4 6-4"/>
  <path fill="#fff" stroke="#749486" d="M34 66Q62 51 85 54C111 56 112 42 132 44S154 55 180 48Q211 42 229 66"/>
  <path fill="#e4eee6" d="M12 68Q35 58 65 60C89 61 100 52 111 52S144 65 162 68"/>
  <path fill="#fff" d="M94 68C127 65 146 50 166 52S197 64 224 61L224 68"/>
  <path fill="#24584b" d="M126 68C165 66 184 39 214 44Q229 45 238 52Q221 48 206 54T172 68Z"/>
  <path stroke-width="1.6" d="M2 68H238M26 73h45m115 1h43M77 78h18m74 4h26"/>
  <path stroke="#be7b2a" stroke-width="1.7" d="M118 72h47m-56 4h31m6 0h12m-31 4h38m-45 4h26m-11 4h18m-15 4h6"/>
  <path fill="#24584b" d="M21 68q15-6 29-5t39 5M49 65v-22m-10 21V52m21 12V50"/>
  <path fill="#24584b" d="M49 35q-12 27 0 24 11 1 0-24M39 47q-9 19 0 14 8 0 0-14M60 43q-9 21 0 17 8 0 0-17"/>
</svg>`;

let finishPrint: (() => void) | undefined;

function printDocument(title: string, meta: string, body: string): void {
  const area = document.getElementById("printArea");
  if (!area) return;
  clearPrintArea();
  const previous = document.title;
  document.title = title;
  area.innerHTML = `<header class="print-heading">
    <div><h1>${esc(title)}</h1><p class="print-meta">${esc(meta)}</p></div>
    ${sunrise}
  </header>${body}`;

  const cleanup = () => {
    window.clearTimeout(timeout);
    window.removeEventListener("afterprint", cleanup);
    area.replaceChildren();
    document.title = previous;
    finishPrint = undefined;
  };
  finishPrint = cleanup;
  window.addEventListener("afterprint", cleanup);
  const timeout = window.setTimeout(cleanup, 60000);
  window.print();
}

function countLabel(n: number, lang: UiLang): string {
  return translate(lang, n === 1 ? "totalChipOne" : "totalChip", { n });
}

export function printDiaryEntries(entries: DiaryEntry[], lang: UiLang, sample = false): boolean {
  const rows = entries.filter(e => Boolean(e.is_sample) === sample)
    .sort((a, b) => a.entry_date.localeCompare(b.entry_date) || a.created_at.localeCompare(b.created_at));
  if (!rows.length) return false;
  const dates = [...new Set([rows[0].entry_date, rows[rows.length - 1].entry_date])];
  const range = dates.map(d => fmtDate(d, lang, { day: "numeric", month: "short", year: "numeric" })).join(" – ");
  const html = rows.map(e => {
    const people = normTags(e.people).map(p => p.name).join(", ");
    const day = fmtDate(e.entry_date, lang, { day: "2-digit" });
    const month = fmtDate(e.entry_date, lang, { month: "short", year: "numeric" });
    return `<article class="print-entry">
      <time datetime="${esc(e.entry_date)}"><strong>${esc(day)}</strong>${esc(month)}</time>
      ${e.title ? `<h2>${esc(e.title)}</h2>` : ""}
      <p class="print-transcript" dir="auto">${esc(e.transcript)}</p>
      ${people ? `<p class="print-people">${esc(translate(lang, "detailPeople"))} · ${esc(people)}</p>` : ""}
    </article>`;
  }).join("");
  const title = sample ? "Aaj — " + translate(lang, "sampleBadge") : translate(lang, "printDiaryTitle");
  printDocument(title, [range, countLabel(rows.length, lang)].filter(Boolean).join(" · "), html);
  return true;
}

export function printWeeklyLetter(text: string, range: string, count: number, lang: UiLang, sample: boolean): void {
  const meta = [sample && translate(lang, "sampleTag"), range, countLabel(count, lang)].filter(Boolean).join(" · ");
  const paragraphs = text.split(/\n{2,}/).filter(p => p.trim())
    .map(p => `<p dir="auto">${esc(p)}</p>`).join("");
  printDocument(translate(lang, "printLetterTitle"), meta, `<article class="print-letter">${paragraphs}
    <svg class="print-fleuron" viewBox="0 0 120 26" aria-hidden="true" fill="#24584b">
      <path d="M0 17Q44 16 60 21Q45 18 0 17M120 17Q76 16 60 21Q75 18 120 17"/>
      <path d="M56 18Q43 17 39 6Q51 7 56 18M64 18Q77 17 81 6Q69 7 64 18"/>
      <path fill="#c4832c" d="M60 18Q52 10 60 0Q68 10 60 18"/>
    </svg>
  </article>`);
}

export function clearPrintArea(): void {
  finishPrint?.();
}
