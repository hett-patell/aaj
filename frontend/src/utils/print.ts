import type { DiaryEntry } from "../types/aaj";
import { translate, type UiLang } from "../data/i18n";
import { fmtDate } from "./dates";
import { normTags } from "./entries";

function esc(s: string | null | undefined): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    area.innerHTML = "";
    document.title = prevTitle;
  };
  window.addEventListener("afterprint", cleanup, { once: true });
  window.print();
  window.setTimeout(cleanup, 60000);
}

export function printDiaryEntries(entries: DiaryEntry[], lang: UiLang): void {
  const own = entries.filter((e) => !e.is_sample);
  const pool = own.length ? own : entries;
  const html = pool
    .map((e) => {
      const people = normTags(e.people).map((p) => p.name).join(", ");
      return `<article class="print-entry">
        <div class="print-meta">${esc(fmtDate(e.entry_date, lang))}</div>
        <h2>${esc(e.title || fmtDate(e.entry_date, lang))}</h2>
        <p>${esc(e.transcript)}</p>
        ${people ? `<p class="print-people">${esc(translate(lang, "detailPeople"))}: ${esc(people)}</p>` : ""}
      </article>`;
    })
    .join("");
  triggerPrintHtml(translate(lang, "printDiaryTitle"), html);
}

export function printWeeklyLetter(text: string, meta: string, lang: UiLang = "en"): void {
  const paras = (text || "")
    .split(/\n+/)
    .filter(Boolean)
    .map((p) => `<p>${esc(p)}</p>`)
    .join("");
  triggerPrintHtml(translate(lang, "printLetterTitle"), `<p class="print-meta">${esc(meta)}</p>${paras}`);
}

export function clearPrintArea(): void {
  const area = document.getElementById("printArea");
  if (area) area.innerHTML = "";
}
