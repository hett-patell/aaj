export const MAX_REC_SECONDS = 120;
/** Server rejects Dictate clips over ~30s; stop just before that. */
export const MAX_DICTATE_SECONDS = 29;
export const MAX_ASK_SECONDS = 30;
export const MIN_REC_MS = 700;
export const MIN_BLOB_BYTES = 1024;

export function pickRecorderMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const webm = ["audio/webm;codecs=opus", "audio/webm"];
  const mp4 = ["audio/mp4;codecs=mp4a.40.2", "audio/mp4"];
  // WebKit (every iOS browser + Safari) may claim webm support but records mp4 reliably.
  const apple = typeof navigator !== "undefined" && (navigator.vendor || "").includes("Apple");
  const candidates = [...(apple ? [...mp4, ...webm] : [...webm, ...mp4]), "audio/ogg;codecs=opus"];
  for (const m of candidates) {
    if (typeof MediaRecorder.isTypeSupported === "function" && MediaRecorder.isTypeSupported(m)) {
      return m;
    }
  }
  return "";
}

export function audioFilename(mimeType: string): string {
  const m = (mimeType || "").toLowerCase();
  if (m.includes("mp4") || m.includes("m4a") || m.includes("aac")) return "entry.m4a";
  if (m.includes("ogg")) return "entry.ogg";
  if (m.includes("wav")) return "entry.wav";
  if (m.includes("mpeg") || m.includes("mp3")) return "entry.mp3";
  return "entry.webm";
}

export function chunkSrc(b64: string): string {
  if (!b64) return "";
  if (b64.startsWith("data:")) return b64;
  // "SUQz" = ID3 tag, "//" = raw MPEG frame sync; WAV starts with "UklG" (RIFF).
  const mime = b64.startsWith("SUQz") || b64.startsWith("//") ? "audio/mpeg" : "audio/wav";
  return `data:${mime};base64,${b64}`;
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

/** Seconds of audio before chunk `idx`. */
export function chunkBase(durations: number[], idx: number): number {
  return durations.slice(0, idx).reduce((a, b) => a + b, 0);
}

/** Map a position on the whole letter to (chunk, offset inside it). */
export function locateChunk(
  durations: number[],
  seconds: number,
  currentIdx: number
): { idx: number; offset: number } {
  if (durations.some((d) => !(d > 0))) {
    // A chunk of unknown length makes the global map ambiguous: stay in this chunk.
    return { idx: currentIdx, offset: Math.max(0, seconds - chunkBase(durations, currentIdx)) };
  }
  let base = 0;
  for (let i = 0; i < durations.length; i++) {
    if (seconds < base + durations[i] || i === durations.length - 1) {
      return { idx: i, offset: Math.max(0, Math.min(durations[i], seconds - base)) };
    }
    base += durations[i];
  }
  return { idx: 0, offset: 0 };
}

export function fmtAudioTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

export interface RecordingResult {
  blob: Blob;
  durationMs: number;
  mimeType: string;
  /** Tab hidden, mic taken away, or recorder error: the audio is what was captured so far. */
  interrupted?: boolean;
}

export interface ActiveRecording {
  stop: () => Promise<RecordingResult>;
  cancel: () => void;
}

/**
 * Start capturing. `onAutoStop` fires exactly once if the recording ends for any
 * reason other than stop()/cancel(): time limit, tab hidden, track ended, or error.
 */
export async function startAudioRecording(options: {
  maxSeconds?: number;
  onTick?: (elapsedSec: number) => void;
  onLevels?: (bars: number[]) => void;
  onAutoStop: (res: RecordingResult) => void;
}): Promise<ActiveRecording> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    throw new Error("Microphone is not supported in this browser.");
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });

  if(document.hidden){
    stream.getTracks().forEach(track=>track.stop());
    throw new Error("Return to Aaj and tap the microphone again.");
  }
  let stopWatchdog=0;
  let audioCtx: AudioContext | null = null;
  let rafId = 0;
  let tickId = 0;
  let released = false;
  let wakeLock: { release?: () => Promise<void> } | null = null;
  let onVisibility: (() => void) | null = null;

  const cleanup = () => {
    if (released) return;
    released = true;
    window.clearInterval(tickId);window.clearTimeout(stopWatchdog);
    if (rafId) cancelAnimationFrame(rafId);
    if (onVisibility) document.removeEventListener("visibilitychange", onVisibility);
    audioCtx?.close().catch(() => {});
    audioCtx = null;
    stream.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    wakeLock?.release?.().catch(() => {});
    wakeLock = null;
  };

  try {
    const mimeType = pickRecorderMime();
    let recorder: MediaRecorder;
    try {
      recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    } catch {
      recorder = new MediaRecorder(stream);
    }
    const chunks: Blob[] = [];
    const startedAt = Date.now();
    const maxSec = options.maxSeconds ?? MAX_REC_SECONDS;

    let mode: "auto" | "user" | "cancel" = "auto";
    let interrupted = false;
    let endedAt = 0;
    let finalized = false;
    let resolveDone: (res: RecordingResult) => void = () => {};
    const done = new Promise<RecordingResult>((resolve) => {
      resolveDone = resolve;
    });

    const finalize = () => {
      if (finalized) return;
      finalized = true;
      cleanup();
      const type = recorder.mimeType || mimeType || "audio/webm";
      const res: RecordingResult = {
        blob: new Blob(chunks, { type }),
        durationMs: (endedAt || Date.now()) - startedAt,
        mimeType: type,
        interrupted,
      };
      resolveDone(res);
      if (mode === "auto") options.onAutoStop(res);
    };

    const stopRecorder = () => {
      if(finalized || stopWatchdog)return;
      // Some mobile recorders lose onstop after an interruption. Keep delivered data,
      // bound manual stop(), and release every track even if that event never arrives.
      stopWatchdog=window.setTimeout(()=>{interrupted=true;finalize();},1600);
      try{if(recorder.state!=="inactive")recorder.stop();}catch{interrupted=true;}
    };

    /** iOS can drop the tail unless it is asked to flush shortly before stop(). */
    const endCapture = (flushMs: number) => {
      if (endedAt) return;
      endedAt = Date.now();
      window.clearInterval(tickId);
      try {
        if (recorder.state === "recording") recorder.requestData();
      } catch {
        // not supported everywhere
      }
      if (flushMs > 0) window.setTimeout(stopRecorder, flushMs);
      else stopRecorder();
    };

    const interrupt = () => {
      if (endedAt) return;
      interrupted = true;
      endCapture(0);
    };

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onstop = finalize;
    recorder.onerror = () => {
      interrupted = true;
      endedAt = endedAt || Date.now();
      // The spec fires dataavailable + stop after error; don't rely on it.
      window.setTimeout(stopRecorder, 100);
    };
    stream.getAudioTracks().forEach((t) => {
      t.onended = interrupt;
    });
    onVisibility = () => {
      if (document.hidden) interrupt();
    };
    document.addEventListener("visibilitychange", onVisibility);

    recorder.start(250);

    tickId = window.setInterval(() => {
      const elapsed = (Date.now() - startedAt) / 1000;
      options.onTick?.(elapsed);
      if (elapsed >= maxSec) endCapture(80);
    }, 200);

    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (options.onLevels && Ctx) {
      try {
        audioCtx = new Ctx();
        audioCtx.resume?.().catch(() => {});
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
        // the waveform is decorative; keep recording without it
      }
    }

    // Never block capture on the wake lock; release it if it arrives too late.
    const nav = navigator as Navigator & {
      wakeLock?: { request: (t: string) => Promise<{ release?: () => Promise<void> }> };
    };
    nav.wakeLock
      ?.request("screen")
      .then((lock) => {
        if (released) lock.release?.().catch(() => {});
        else wakeLock = lock;
      })
      .catch(() => {});

    return {
      stop: () => {
        if (!finalized && mode !== "cancel") mode = "user";
        endCapture(80);
        return done;
      },
      cancel: () => {
        mode = "cancel";
        endedAt = endedAt || Date.now();
        try{if(recorder.state!=="inactive")recorder.stop();}finally{finalize();}
      },
    };
  } catch (err) {
    cleanup();
    throw err;
  }
}
