export const MAX_REC_SECONDS = 120;
export const MIN_REC_MS = 700;
export const MIN_BLOB_BYTES = 1024;

export function pickRecorderMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4;codecs=mp4a.40.2",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const m of candidates) {
    if (typeof MediaRecorder.isTypeSupported === "function" && MediaRecorder.isTypeSupported(m)) {
      return m;
    }
  }
  return "";
}

export function audioFilename(mimeType: string): string {
  if (mimeType.includes("mp4") || mimeType.includes("m4a")) return "entry.m4a";
  if (mimeType.includes("ogg")) return "entry.ogg";
  if (mimeType.includes("wav")) return "entry.wav";
  return "entry.webm";
}

export function chunkSrc(b64: string): string {
  if (!b64) return "";
  return b64.startsWith("data:") ? b64 : `data:audio/wav;base64,${b64}`;
}

export function wavDurationFromBase64(b64: string): number {
  try {
    const clean = b64.replace(/^data:[^,]+,/, "");
    const bin = atob(clean.slice(0, 128));
    if (bin.length < 44 || bin.slice(0, 4) !== "RIFF") return 0;
    const byteRate =
      bin.charCodeAt(28) |
      (bin.charCodeAt(29) << 8) |
      (bin.charCodeAt(30) << 16) |
      (bin.charCodeAt(31) << 24);
    const totalBytes = Math.floor((clean.length * 3) / 4) - 44;
    return byteRate > 0 ? Math.max(0, totalBytes / byteRate) : 0;
  } catch {
    return 0;
  }
}

export function fmtAudioTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

export interface ActiveRecording {
  stop: () => Promise<{ blob: Blob; durationMs: number; mimeType: string }>;
  cancel: () => void;
}

export async function startAudioRecording(options: {
  maxSeconds?: number;
  onTick?: (elapsedSec: number) => void;
  onLevels?: (bars: number[]) => void;
  onAutoStop?: (res: { blob: Blob; durationMs: number; mimeType: string }) => void;
}): Promise<ActiveRecording> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error("Microphone is not supported in this browser.");
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });

  const mimeType = pickRecorderMime();
  const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  const chunks: Blob[] = [];
  const startedAt = Date.now();
  const maxSec = options.maxSeconds ?? MAX_REC_SECONDS;

  let wakeLock: { release?: () => Promise<void> } | null = null;
  try {
    const nav = navigator as Navigator & { wakeLock?: { request: (t: string) => Promise<{ release?: () => Promise<void> }> } };
    if (nav.wakeLock) wakeLock = await nav.wakeLock.request("screen");
  } catch {
    // ignore wake lock errors
  }

  let audioCtx: AudioContext | null = null;
  let rafId = 0;
  if (options.onLevels && typeof AudioContext !== "undefined") {
    try {
      audioCtx = new AudioContext();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const loop = () => {
        analyser.getByteFrequencyData(data);
        const bars: number[] = [];
        for (let i = 0; i < 20; i++) {
          const val = data[i] || 0;
          bars.push(Math.max(0.14, Math.min(1, val / 190)));
        }
        options.onLevels?.(bars);
        rafId = requestAnimationFrame(loop);
      };
      rafId = requestAnimationFrame(loop);
    } catch {
      // ignore analyser errors
    }
  }

  const cleanup = () => {
    window.clearInterval(tickId);
    if (rafId) cancelAnimationFrame(rafId);
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
    stream.getTracks().forEach((t) => t.stop());
    if (wakeLock && typeof wakeLock.release === "function") {
      wakeLock.release().catch(() => {});
    }
  };

  let stopResolve: ((res: { blob: Blob; durationMs: number; mimeType: string }) => void) | null = null;
  let stopped = false;

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  recorder.onstop = () => {
    cleanup();
    const durationMs = Date.now() - startedAt;
    const finalMime = recorder.mimeType || mimeType || "audio/webm";
    const blob = new Blob(chunks, { type: finalMime });
    if (stopResolve) {
      stopResolve({ blob, durationMs, mimeType: finalMime });
      stopResolve = null;
    } else if (!stopped && options.onAutoStop) {
      options.onAutoStop({ blob, durationMs, mimeType: finalMime });
    }
  };

  const tickId = window.setInterval(() => {
    const elapsed = (Date.now() - startedAt) / 1000;
    options.onTick?.(elapsed);
    if (elapsed >= maxSec && recorder.state === "recording") {
      recorder.stop();
    }
  }, 200);

  recorder.start(250);

  return {
    stop: () =>
      new Promise((resolve) => {
        if (recorder.state === "inactive") {
          const finalMime = recorder.mimeType || mimeType || "audio/webm";
          resolve({ blob: new Blob(chunks, { type: finalMime }), durationMs: Date.now() - startedAt, mimeType: finalMime });
          return;
        }
        stopResolve = resolve;
        recorder.stop();
      }),
    cancel: () => {
      stopped = true;
      if (recorder.state !== "inactive") recorder.stop();
      else cleanup();
    },
  };
}
