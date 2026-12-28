import { loadJSON, saveJSON } from "./storage";

const SOUND_KEY = "aaj_sounds";

export function isSoundEnabled(): boolean {
  return loadJSON<boolean>(SOUND_KEY, false);
}

export function setSoundEnabled(enabled: boolean): void {
  saveJSON(SOUND_KEY, enabled);
}

let sharedCtx: AudioContext | null = null;

/** One context for the whole app: browsers cap how many can exist, and iOS starts them suspended. */
function getAudioCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    if (!sharedCtx || sharedCtx.state === "closed") sharedCtx = new Ctx();
    if (sharedCtx.state !== "running") sharedCtx.resume().catch(() => {});
    return sharedCtx;
  } catch {
    return null;
  }
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

/** Soft wood/paper tap when starting a voice recording. */
export function playRecordTap(force = false): void {
  if (!force && (!isSoundEnabled() || prefersReducedMotion())) return;
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.065);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.09, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  } catch {
    // a missing sound must never get in the way of the diary
  }
}

/** Gentle warm brass two-note chime when an entry is saved. */
export function playSaveChime(force = false): void {
  if (!force && (!isSoundEnabled() || prefersReducedMotion())) return;
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const notes = [523.25, 659.25]; // C5 -> E5 warm interval
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.09;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.07, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  } catch {
    // a missing sound must never get in the way of the diary
  }
}
