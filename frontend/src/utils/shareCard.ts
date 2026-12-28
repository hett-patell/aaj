import type { DiaryEntry } from "../types/aaj";
import { normTags } from "./entries";

export function letterSentences(text: string): string[] {
  return (text || "")
    .split(/(?<=[.!?।])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 16);
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const REDACTED = "•••";
const VIRAMA_END = /[\u094D\u09CD\u0A4D\u0ACD\u0B4D\u0BCD\u0C4D\u0CCD\u0D4D]$/u;
// Case endings that attach to very short kinship names (મા, মা, आई …). Those names are also
// the first letters of ordinary words (માટે, মাটি), so they can't be matched as a bare prefix.
const SHORT_NAME_SUFFIXES = [
  "એ", "ને", "ના", "ની", "નું", "નો", "નાં", "થી", "માં", "જી",
  "ने", "ला", "शी", "चा", "ची", "चे", "च्या", "को", "का", "की", "के", "से", "जी", "त",
  "য়ের", "য়ের", "য়ে", "য়ে", "কে", "র", "ের", "রা",
  "ਨੇ", "ਨੂੰ", "ਦਾ", "ਦੀ", "ਦੇ", "ਜੀ", "ଙ୍କ", "ଙ୍କୁ", "କୁ", "ର",
];

/**
 * Replace people's names before a line is shared. Indian languages attach case endings to
 * the name itself (அம்மாவிடம், అమ్మతో), so for those scripts the whole word goes; hiding
 * one word too many is better than leaking half a name.
 */
export function hideNamesIn(text: string, entries: DiaryEntry[]): string {
  const names = Array.from(
    new Set(
      entries
        .flatMap((e) => normTags(e.people).map((p) => p.name.normalize("NFC").trim()))
        .filter((n) => n.length >= 2)
    )
  ).sort((a, b) => b.length - a.length);

  let out = text.normalize("NFC");
  for (const name of names) {
    let tail = "";
    let stem = name;
    if (!/[A-Za-z\u00C0-\u024F]$/.test(name)) {
      // A final virama disappears once a vowel ending joins it: ராஜ் → ராஜுடன்.
      const bare = name.replace(VIRAMA_END, "");
      if (Array.from(bare).length >= 3) {
        stem = bare;
        tail = "[\\p{L}\\p{M}\\u200c\\u200d]*";
      } else {
        tail = `(?:${SHORT_NAME_SUFFIXES.map((x) => escapeRegex(x.normalize("NFC"))).join("|")})?`;
      }
    }
    const re = new RegExp(
      `(?<![\\p{L}\\p{M}])${escapeRegex(stem)}${tail}(?![\\p{L}\\p{M}])`,
      "giu"
    );
    out = out.replace(re, REDACTED);
  }
  return out;
}

const MAX_CARD_LINES = 10;

function wrapCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const fits = (s: string) => ctx.measureText(s).width <= maxWidth;
  const lines: string[] = [];
  let line = "";
  for (let word of text.split(/\s+/)) {
    const test = line ? `${line} ${word}` : word;
    if (fits(test)) {
      line = test;
      continue;
    }
    if (line) lines.push(line);
    // A single word wider than the card has to be broken somewhere.
    while (!fits(word)) {
      const chars = Array.from(word);
      let n = chars.length - 1;
      while (n > 1 && !fits(chars.slice(0, n).join(""))) n--;
      lines.push(chars.slice(0, n).join(""));
      word = chars.slice(n).join("");
    }
    line = word;
  }
  if (line) lines.push(line);
  if (lines.length <= MAX_CARD_LINES) return lines;

  const kept = lines.slice(0, MAX_CARD_LINES);
  let last = kept[MAX_CARD_LINES - 1];
  while (last && !fits(`${last}…”`)) last = last.replace(/\s*\S+$/, "");
  kept[MAX_CARD_LINES - 1] = `${last}…”`;
  return kept;
}

const INDIC = (kind: "Serif" | "Sans") =>
  ["Gujarati", "Devanagari", "Bengali", "Tamil", "Telugu", "Kannada", "Malayalam", "Gurmukhi", "Oriya"]
    .map((script) => `"Noto ${kind} ${script}"`)
    .join(", ");
const QUOTE_FAMILY = `"Newsreader", ${INDIC("Serif")}, ${INDIC("Sans")}, Georgia, serif`;
const SANS_FAMILY = `"Plus Jakarta Sans", ${INDIC("Sans")}, sans-serif`;

const quoteFont = (excerpt: string) => `400 ${excerpt.length > 160 ? 44 : 52}px ${QUOTE_FAMILY}`;

let logo: HTMLImageElement | null = null;
let logoReady: Promise<void> | null = null;

function loadLogo(): Promise<void> {
  if (!logoReady) {
    logoReady = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        logo = img;
        resolve();
      };
      img.onerror = () => {
        logoReady = null; // try again next time
        resolve();
      };
      img.src = "/logo.png";
    });
  }
  return logoReady;
}

/** Logo and web fonts the card needs. Never rejects: a missing one falls back. */
export async function loadShareAssets(excerpt: string): Promise<void> {
  const fonts = document.fonts;
  await Promise.allSettled([
    loadLogo(),
    ...(fonts
      ? [
          fonts.load(quoteFont(excerpt), excerpt),
          fonts.load(`500 28px ${SANS_FAMILY}`),
          fonts.load(`600 32px ${QUOTE_FAMILY}`),
        ]
      : []),
  ]);
}

export function drawShareCard(
  canvas: HTMLCanvasElement,
  excerpt: string,
  metaLine: string,
  dark: boolean
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;

  // Dhoop & Syaahi / Lamplight Study palette
  const bg = dark ? "#120F0D" : "#F3ECE1";
  const sheet = dark ? "#1B1714" : "#FCF9F2";
  const border = dark ? "#312922" : "#DFD4C4";
  const ink = dark ? "#F2EAE0" : "#1E1814";
  const accent = dark ? "#6BBAA3" : "#1F5246";
  const brass = dark ? "#E5AF5E" : "#C68228";
  const muted = dark ? "#B5A798" : "#564B43";

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Inner framed stationery card
  const pad = 64;
  ctx.fillStyle = sheet;
  ctx.fillRect(pad, pad, w - pad * 2, h - pad * 2);
  ctx.strokeStyle = border;
  ctx.lineWidth = 2;
  ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);

  // Subtle brass top rule
  ctx.fillStyle = brass;
  ctx.fillRect(pad + 64, pad + 64, 72, 4);

  // Meta date
  ctx.fillStyle = muted;
  ctx.font = `500 28px ${SANS_FAMILY}`;
  ctx.fillText(metaLine || "Aaj — Weekly Letter", pad + 64, pad + 124);

  // Quote body
  ctx.fillStyle = ink;
  const fontSize = excerpt.length > 160 ? 44 : 52;
  ctx.font = quoteFont(excerpt);
  const lines = wrapCanvasText(ctx, `“${excerpt}”`, w - (pad + 64) * 2);
  const lineH = fontSize * 1.42;
  const startY = Math.max(pad + 260, (h - lines.length * lineH) / 2);
  lines.forEach((ln, idx) => {
    ctx.fillText(ln, pad + 64, startY + idx * lineH);
  });

  // Footer colophon
  ctx.strokeStyle = border;
  ctx.beginPath();
  ctx.moveTo(pad + 64, h - pad - 130);
  ctx.lineTo(w - pad - 64, h - pad - 130);
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.font = '600 32px "Newsreader", Georgia, serif';
  ctx.fillText("Aaj", pad + 64, h - pad - 72);

  ctx.fillStyle = muted;
  ctx.font = `400 24px ${SANS_FAMILY}`;
  ctx.fillText("Speak your day, in your language", pad + 135, h - pad - 73);

  if (logo && logo.naturalWidth > 0) {
    ctx.drawImage(logo, w - pad - 124, h - pad - 114, 60, 60);
  }
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
}
