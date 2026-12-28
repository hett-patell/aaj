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

export function hideNamesIn(text: string, entries: DiaryEntry[]): string {
  const names = Array.from(
    new Set(
      entries
        .flatMap((e) => normTags(e.people).map((p) => p.name))
        .filter((n) => n.length >= 2)
    )
  ).sort((a, b) => b.length - a.length);

  let out = text;
  for (const name of names) {
    try {
      const re = new RegExp(`(?<!\\p{L})${escapeRegex(name)}(?!\\p{L})`, "giu");
      out = out.replace(re, "someone close");
    } catch {
      out = out.split(name).join("someone close");
    }
  }
  return out;
}

function wrapCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

let cachedLogo: HTMLImageElement | null = null;
function getShareLogo(): HTMLImageElement | null {
  if (typeof Image === "undefined") return null;
  if (!cachedLogo) {
    cachedLogo = new Image();
    cachedLogo.src = "/logo.png";
  }
  return cachedLogo;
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
  ctx.font = '500 28px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(metaLine || "Aaj — Weekly Letter", pad + 64, pad + 124);

  // Quote body
  ctx.fillStyle = ink;
  const fontSize = excerpt.length > 160 ? 44 : 52;
  ctx.font = `400 ${fontSize}px "Newsreader", "Noto Serif Gujarati", "Noto Serif Devanagari", Georgia, serif`;
  const lines = wrapCanvasText(ctx, `“${excerpt}”`, w - (pad + 64) * 2);
  const lineH = fontSize * 1.42;
  const startY = Math.max(pad + 260, (h - lines.length * lineH) / 2);
  lines.slice(0, 10).forEach((ln, idx) => {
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
  ctx.font = '400 24px "Plus Jakarta Sans", sans-serif';
  ctx.fillText("Speak your day, in your language", pad + 135, h - pad - 73);

  const logo = getShareLogo();
  if (logo && logo.complete && logo.naturalWidth > 0) {
    ctx.drawImage(logo, w - pad - 124, h - pad - 114, 60, 60);
  }
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
}
