import type { DiaryEntry } from "../types/aaj";
import type { UiLang } from "../data/i18n";
import { fmtDate } from "./dates";
import { normTags } from "./entries";

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function triggerPrintHtml(title: string, bodyHtml: string): void {
  const area = document.getElementById("printArea");
  if (!area) {
    window.print();
    return;
  }
  const prevTitle = document.title;
  document.title = title;
  area.innerHTML = `<div class="print-doc"><h1>${esc(title)}</h1>${bodyHtml}</div>`;
  window.print();
  window.setTimeout(() => {
    document.title = prevTitle;
  }, 500);
}

export function printDiaryEntries(entries: DiaryEntry[], lang: UiLang): void {
  const own = entries.filter((e) => !e.is_sample);
  const pool = own.length ? own : entries;
  const html = pool
    .map((e) => {
      const people = normTags(e.people).map((p) => p.name).join(", ");
      return `<article class="print-entry">
        <div class="print-meta">${esc(fmtDate(e.entry_date, lang))}</div>
        <h2>${esc(e.title || e.entry_date)}</h2>
        <p>${esc(e.transcript)}</p>
        ${people ? `<p class="print-people">People: ${esc(people)}</p>` : ""}
      </article>`;
    })
    .join("");
  triggerPrintHtml("Aaj — My Diary", html);
}

export function printWeeklyLetter(text: string, meta: string): void {
  const paras = (text || "")
    .split(/\n+/)
    .filter(Boolean)
    .map((p) => `<p>${esc(p)}</p>`)
    .join("");
  triggerPrintHtml("Aaj — Weekly Letter", `<p class="print-meta">${esc(meta)}</p>${paras}`);
}
