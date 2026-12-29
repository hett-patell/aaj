import { ensureDeviceIdPersisted, getDeviceId, getSarvamApiKey, getStoredLang } from "../utils/storage";
import { translate } from "../data/i18n";
import type {
  AskCitation,
  AskResponse,
  DiaryEntry,
  DictateCorrection,
  DictateResponse,
  HealthResponse,
  InsightsResponse,
  LetterResponse,
  MoodKey,
  PhotoPreviewResponse,
  VoiceInfo,
} from "../types/aaj";
import type { PromptItem } from "../data/prompts";
import { audioFilename } from "../utils/audio";

export class ApiError extends Error {
  status: number;
  detail?: unknown;
  constructor(message: string, status: number, detail?: unknown) {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

/** Worth retrying later: no connection, timeout, rate limit, or a server fault. */
export function isTransientError(err: unknown): boolean {
  if (!(err instanceof ApiError)) return true;
  return err.status >= 500 || err.status === 429 || err.status === 408;
}

/** Server messages are written for people; raw network errors are not. */
export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

export async function apiFetch(
  path: string,
  opts: RequestInit = {},
  timeoutMs = 30000
): Promise<Response> {
  const owner = getDeviceId();
  // A missing identity makes a successful save unrecoverable after refresh.
  // Fail before dispatch, including provider-backed writes and delete operations.
  if (!["GET", "HEAD", "OPTIONS"].includes((opts.method || "GET").toUpperCase()) &&
      !ensureDeviceIdPersisted(owner)) {
    throw new ApiError(translate(getStoredLang(), "recoveryStorageBlocked"), 428);
  }
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  const headers = new Headers(opts.headers || {});
  headers.set("X-Device-Id", owner);
  const sarvamKey = getSarvamApiKey();
  if (sarvamKey && !headers.has("X-Sarvam-Api-Key")) {
    headers.set("X-Sarvam-Api-Key", sarvamKey);
  }
  try {
    const res = await fetch(path, { ...opts, headers, signal: ctrl.signal });
    if (!res.ok) {
      let message = `Request failed (${res.status})`;
      let detail: unknown;
      try {
        const j = await res.json();
        detail = j?.detail;
        if (typeof detail === "string") message = detail;
        else if (detail && typeof detail === "object" && "message" in detail &&
                 typeof detail.message === "string") message = detail.message;
      } catch {
        // ignore
      }
      throw new ApiError(message, res.status, detail);
    }
    return res;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function apiJSON<T>(
  path: string,
  opts: RequestInit = {},
  timeoutMs = 30000
): Promise<T> {
  const res = await apiFetch(path, opts, timeoutMs);
  return (await res.json()) as T;
}

function jsonPost(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

type RawRecord = Record<string, unknown>;

function normalizeLetter(raw:RawRecord):LetterResponse {
    const chunks = Array.isArray(raw.audio_chunks_b64)
      ? (raw.audio_chunks_b64 as string[])
      : Array.isArray(raw.audio_chunks)
      ? (raw.audio_chunks as string[])
      : null;
    const base64 =
      typeof raw.audio_b64 === "string"
        ? raw.audio_b64
        : typeof raw.audio_base64 === "string"
        ? raw.audio_base64
        : null;
    return {
      letter: String(raw.letter ?? ""),
      saved: raw.saved === true,
      saved_at: typeof raw.saved_at === "string" ? raw.saved_at : undefined,
      entry_count: typeof raw.entry_count === "number" ? raw.entry_count : 0,
      not_enough: Boolean(raw.not_enough),
      audio_base64: base64,
      audio_chunks: chunks,
      audio_error: typeof raw.audio_error === "string" ? raw.audio_error : null,
      language: typeof raw.lang === "string" ? raw.lang : typeof raw.language === "string" ? raw.language : undefined,
      voice: typeof raw.voice === "string" ? raw.voice : undefined,
      week_start: typeof raw.week_start === "string" ? raw.week_start : undefined,
      week_end: typeof raw.week_end === "string" ? raw.week_end : undefined,
      cached: Boolean(raw.cached),
      sample_only: Boolean(raw.sample_only),
      degraded: Boolean(raw.degraded),
    };
}

function toMoodKey(value: unknown): MoodKey | undefined {
  if (
    value === "happy" ||
    value === "calm" ||
    value === "mixed" ||
    value === "tired" ||
    value === "stressed" ||
    value === "sad"
  ) {
    return value;
  }
  if (value === "good") return "happy";
  if (value === "heavy") return "sad";
  return undefined;
}

function normalizeCorrections(raw: unknown): DictateCorrection[] {
  if (!Array.isArray(raw)) return [];
  return (raw as RawRecord[])
    .filter((c) => c && typeof c.heard === "string" && typeof c.wrote === "string")
    .map((c) => ({
      heard: String(c.heard),
      wrote: String(c.wrote),
      source: typeof c.source === "string" ? c.source : undefined,
    }));
}

/** Normalize FastAPI row_to_entry payload into the frontend DiaryEntry shape. */
export function normalizeEntry(rawInput: unknown): DiaryEntry {
  const raw = (rawInput && typeof rawInput === "object" ? rawInput : {}) as RawRecord;
  const unwrapped =
    raw.entry && typeof raw.entry === "object" ? (raw.entry as RawRecord) : raw;

  const entryDate =
    (typeof unwrapped.entry_date === "string" && unwrapped.entry_date) ||
    (typeof unwrapped.diary_date === "string" && unwrapped.diary_date) ||
    (typeof unwrapped.date === "string" && unwrapped.date) ||
    "";

  const wins = Array.isArray(unwrapped.wins)
    ? (unwrapped.wins as DiaryEntry["wins"])
    : typeof unwrapped.win === "string" && unwrapped.win.trim()
    ? [unwrapped.win.trim()]
    : [];

  const intentions = Array.isArray(unwrapped.intentions)
    ? (unwrapped.intentions as DiaryEntry["intentions"])
    : typeof unwrapped.intention === "string" && unwrapped.intention.trim()
    ? [unwrapped.intention.trim()]
    : [];

  return {
    id: String(unwrapped.id ?? ""),
    client_id: typeof unwrapped.client_id === "string" ? unwrapped.client_id : undefined,
    revision: typeof unwrapped.revision === "number" ? unwrapped.revision : undefined,
    entry_date: entryDate,
    created_at: String(unwrapped.created_at ?? ""),
    title: typeof unwrapped.title === "string" ? unwrapped.title : undefined,
    transcript: String(unwrapped.transcript ?? ""),
    clean_copy:
      typeof unwrapped.clean_copy === "string" && unwrapped.clean_copy.trim()
        ? unwrapped.clean_copy
        : null,
    clean_corrections: normalizeCorrections(unwrapped.clean_corrections),
    summary: typeof unwrapped.summary === "string" ? unwrapped.summary : undefined,
    language: typeof unwrapped.language === "string" ? unwrapped.language : undefined,
    mood: toMoodKey(unwrapped.mood) ?? toMoodKey(unwrapped.mood_label),
    mood_score: typeof unwrapped.mood_score === "number" ? unwrapped.mood_score : undefined,
    people: Array.isArray(unwrapped.people) ? (unwrapped.people as DiaryEntry["people"]) : [],
    themes: Array.isArray(unwrapped.themes) ? (unwrapped.themes as DiaryEntry["themes"]) : [],
    wins,
    intentions,
    is_sample: Boolean(unwrapped.is_sample),
    is_local: Boolean(unwrapped.is_local),
    degraded: Boolean(unwrapped.degraded),
    duration_ms: typeof unwrapped.duration_ms === "number" ? unwrapped.duration_ms : null,
    source: typeof unwrapped.source === "string" ? unwrapped.source : undefined,
    similarity: typeof unwrapped.similarity === "number" ? unwrapped.similarity : undefined,
  };
}

function normalizeHealth(raw: RawRecord): HealthResponse {
  const caps = (raw.caps && typeof raw.caps === "object" ? raw.caps : {}) as RawRecord;
  const feat = (raw.features && typeof raw.features === "object" ? raw.features : {}) as RawRecord;
  const configured = Boolean(raw.key_configured ?? raw.sarvam_configured ?? raw.sarvam_enabled);
  return {
    status: raw.ok === false ? "error" : String(raw.status ?? "ok"),
    sarvam_enabled: configured,
    sarvam_configured: configured,
    server_key_configured:
      raw.server_key_configured !== undefined ? Boolean(raw.server_key_configured) : undefined,
    byok_enabled: raw.byok_enabled !== undefined ? Boolean(raw.byok_enabled) : true,
    byok_active: Boolean(raw.byok_active),
    demo_kill_switch: Boolean(caps.kill_switch ?? raw.demo_kill_switch),
    features: {
      dub: Boolean(feat.dubbing ?? feat.dub),
      semantic_search: feat.embeddings !== undefined ? Boolean(feat.embeddings) : feat.semantic_search !== false,
      voice_agent: Boolean(feat.voice_agents ?? feat.voice_agent),
      document_ai: feat.document_ai !== undefined ? Boolean(feat.document_ai) : undefined,
      dictate: feat.dictate !== undefined ? Boolean(feat.dictate) : undefined,
      prism: feat.prism !== undefined ? Boolean(feat.prism) : undefined,
    },
  };
}

function normalizeInsights(raw: RawRecord): InsightsResponse {
  const rawSeries = Array.isArray(raw.mood_series) ? (raw.mood_series as RawRecord[]) : [];
  const mood_series = rawSeries.map((pt) => ({
    date: String(pt.date ?? ""),
    mood_score:
      typeof pt.mood_score === "number"
        ? pt.mood_score
        : typeof pt.score === "number"
        ? pt.score
        : 0,
    mood: toMoodKey(pt.mood) ?? toMoodKey(pt.label) ?? "mixed",
    count: typeof pt.count === "number" ? pt.count : 1,
  }));

  const rawPeople = (Array.isArray(raw.top_people) ? raw.top_people : raw.people) as
    | Array<{ name: string; count: number; quote?: string }>
    | undefined;
  const rawThemes = (Array.isArray(raw.top_themes) ? raw.top_themes : raw.themes) as
    | Array<{ name: string; count: number; quote?: string }>
    | undefined;

  const rawLangs = Array.isArray(raw.languages)
    ? (raw.languages as Array<{ code: string; count: number }>)
    : undefined;

  return {
    days: typeof raw.days === "number" ? raw.days : 30,
    entry_count:
      typeof raw.entry_count === "number"
        ? raw.entry_count
        : typeof raw.total === "number"
        ? raw.total
        : undefined,
    own_entry_count: typeof raw.own_entry_count === "number" ? raw.own_entry_count : undefined,
    streak: typeof raw.streak === "number" ? raw.streak : 0,
    mood_series,
    top_people: Array.isArray(rawPeople) ? rawPeople : [],
    top_themes: Array.isArray(rawThemes) ? rawThemes : [],
    top_wins: Array.isArray(raw.top_wins)
      ? (raw.top_wins as InsightsResponse["top_wins"])
      : undefined,
    languages: rawLangs,
  };
}

function normalizeAsk(raw: RawRecord): AskResponse {
  const rawCites = Array.isArray(raw.citations) ? (raw.citations as RawRecord[]) : [];
  const citations: AskCitation[] = rawCites.map((c) => ({
    entry_id: String(c.entry_id ?? c.id ?? ""),
    entry_date: String(c.entry_date ?? c.date ?? ""),
    title: typeof c.title === "string" ? c.title : undefined,
    quote: typeof c.quote === "string" ? c.quote : undefined,
  }));
  return {
    answer: String(raw.answer ?? ""),
    no_match: Boolean(raw.no_match),
    sample_only: Boolean(raw.sample_only),
    citations,
    question: typeof raw.question === "string" ? raw.question : undefined,
    transcript: typeof raw.transcript === "string" ? raw.transcript : undefined,
    note: typeof raw.note === "string" ? raw.note : undefined,
    degraded: Boolean(raw.degraded),
  };
}

// Every create call takes delete_generation from its caller. The client never fetches
// one on its own: doing that for a queued item would resurrect it after a Delete All.
export const aajApi = {
  health: async (): Promise<HealthResponse> => {
    const raw = await apiJSON<RawRecord>("/health", {}, 8000);
    return normalizeHealth(raw);
  },

  prompts: () => apiJSON<{ prompts: PromptItem[] }>("/api/prompts", {}, 8000),

  entries: async (
    q?: string
  ): Promise<{ entries: DiaryEntry[]; has_own?: boolean; total?: number; generation?: number; sample_cleared?: boolean }> => {
    const raw = await apiJSON<RawRecord>(
      q ? `/api/entries?q=${encodeURIComponent(q)}` : "/api/entries",
      {},
      15000
    );
    const list = Array.isArray(raw.entries) ? raw.entries.map(normalizeEntry) : [];
    return {
      entries: list,
      has_own: list.some((e) => !e.is_sample),
      sample_cleared: typeof raw.sample_cleared === "boolean" ? raw.sample_cleared : undefined,
      total: typeof raw.total === "number" ? raw.total : list.length,
      generation: typeof raw.generation === "number" ? raw.generation : undefined,
    };
  },

  generation: () => apiJSON<{ generation: number }>("/api/entries/generation", {}, 8000),

  createTextEntry: async (payload: {
    transcript: string;
    language?: string;
    entry_date?: string;
    clean_copy?: string | null;
    clean_corrections?: DictateCorrection[];
    source?: "text" | "dictate";
    client_id: string;
    written_at: string;
    delete_generation: number;
  }): Promise<DiaryEntry> => {
    const raw = await apiJSON<RawRecord>(
      "/api/entries/text",
      jsonPost({
        transcript: payload.transcript,
        language: payload.language,
        diary_date: payload.entry_date,
        clean_copy: payload.clean_copy,
        clean_corrections: payload.clean_corrections,
        source: payload.source,
        client_id: payload.client_id,
        written_at: payload.written_at,
        delete_generation: payload.delete_generation,
      }),
      45000
    );
    return normalizeEntry(raw);
  },

  createAudioEntry: async (payload: {
    blob: Blob;
    duration_ms: number;
    entry_date: string;
    client_id: string;
    written_at: string;
    delete_generation: number;
  }): Promise<DiaryEntry> => {
    const form = new FormData();
    form.append("audio", payload.blob, audioFilename(payload.blob.type || "audio/webm"));
    form.append("duration_ms", String(Math.round(payload.duration_ms || 0)));
    // explicit_date, so a recording retried tomorrow still lands on the day it was spoken.
    form.append("explicit_date", payload.entry_date);
    form.append("client_id", payload.client_id);
    form.append("written_at", payload.written_at);
    form.append("delete_generation", String(payload.delete_generation));
    const raw = await apiJSON<RawRecord>(
      "/api/entries/audio",
      { method: "POST", body: form },
      90000
    );
    return normalizeEntry(raw);
  },

  photoPreview: async (payload: {
    photo: File;
    language: string;
    delete_generation: number;
  }): Promise<PhotoPreviewResponse> => {
    const form = new FormData();
    form.append("photo", payload.photo, payload.photo.name);
    form.append("language", payload.language);
    form.append("delete_generation", String(payload.delete_generation));
    const raw = await apiJSON<RawRecord>(
      "/api/entries/photo",
      { method: "POST", body: form },
      105000 // the server itself polls Document AI for up to 90s
    );
    const preview = (raw.preview && typeof raw.preview === "object" ? raw.preview : {}) as RawRecord;
    return {
      preview_token: String(raw.preview_token ?? ""),
      delete_generation:
        typeof raw.delete_generation === "number" ? raw.delete_generation : payload.delete_generation,
      text: String(preview.transcript ?? raw.text ?? ""),
      language: typeof preview.language === "string"
        ? preview.language
        : typeof raw.language === "string"
        ? raw.language
        : undefined,
      partial: Boolean(preview.partial),
      degraded: Boolean(raw.degraded),
      note: typeof raw.note === "string" ? raw.note : undefined,
    };
  },

  photoConfirm: async (payload: {
    preview_token: string;
    delete_generation: number;
    transcript: string;
    language?: string;
    entry_date?: string;
    client_id: string;
    written_at: string;
  }): Promise<DiaryEntry> => {
    const raw = await apiJSON<RawRecord>(
      "/api/entries/photo/confirm",
      jsonPost({
        preview_token: payload.preview_token,
        delete_generation: payload.delete_generation,
        client_id: payload.client_id,
        written_at: payload.written_at,
        transcript: payload.transcript,
        language: payload.language,
        diary_date: payload.entry_date,
      }),
      45000
    );
    return normalizeEntry(raw);
  },

  dictateAudio: async (form: FormData): Promise<DictateResponse> => {
    const raw = await apiJSON<RawRecord>("/api/dictate", { method: "POST", body: form }, 90000);
    const clean = String(raw.clean_copy ?? raw.text ?? "");
    const transcript = String(raw.transcript ?? "");
    return {
      transcript,
      clean_copy: clean,
      // Without the exact words the edited text is only a draft, never "verbatim".
      verbatim_available: Boolean(raw.verbatim_available ?? transcript) && Boolean(transcript),
      language:
        typeof raw.language === "string"
          ? raw.language
          : typeof raw.language_code === "string"
          ? raw.language_code
          : undefined,
      corrections: normalizeCorrections(raw.corrections),
      degraded: typeof raw.degraded === "string" && raw.degraded ? raw.degraded : null,
    };
  },

  updateEntry: async (
    entryId: string,
    payload: { expected_revision: number; transcript?: string; language?: string; title?: string }
  ): Promise<DiaryEntry> => {
    const raw = await apiJSON<RawRecord>(
      `/api/entries/${encodeURIComponent(entryId)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      45000
    );
    return normalizeEntry(raw);
  },

  deleteEntryByClient: (clientId: string) =>
    apiJSON<{ok:boolean}>(`/api/entries/by-client?client_id=${encodeURIComponent(clientId)}`,
      {method:"DELETE"}, 15000),

  deleteEntry: (entryId: string) =>
    apiJSON<{ ok?: boolean; deleted?: number | string }>(
      `/api/entries/${encodeURIComponent(entryId)}`,
      { method: "DELETE" },
      15000
    ),

  deleteAllEntries: () =>
    apiJSON<{ deleted: number; generation?: number }>("/api/entries", { method: "DELETE" }, 20000),

  restoreSamples: () => apiJSON<{ ok: boolean }>("/api/sample/restore", { method: "POST" }, 15000),

  clearSamples: () => apiJSON<{ ok: boolean }>("/api/sample/clear", { method: "POST" }, 15000),

  translateEntry: async (
    entryId: string,
    target: string
  ): Promise<{ translation: string; target_language: string; source: string }> => {
    const raw = await apiJSON<RawRecord>(
      `/api/entries/${encodeURIComponent(entryId)}/translation?to=${encodeURIComponent(target)}`,
      {},
      60000 // long entries are translated in several chunks
    );
    return {
      translation: String(raw.translation ?? ""),
      target_language: String(raw.to ?? raw.target_language ?? target),
      source: String(raw.source ?? ""),
    };
  },

  mergePeople: (fromName: string, toName: string) =>
    apiJSON<{ ok?: boolean; updated_entries: number; updated?: number }>(
      "/api/people/merge",
      jsonPost({ from: fromName, to: toName }),
      20000
    ),

  insights: async (days = 30, includeSample = false): Promise<InsightsResponse> => {
    const qs = includeSample ? `?days=${days}&include_sample=1` : `?days=${days}`;
    const raw = await apiJSON<RawRecord>(`/api/insights${qs}`, {}, 15000);
    return normalizeInsights(raw);
  },

  letter: async (payload: {
    language?: string;
    voice?: string;
    force?: boolean;
    allow_sample?: boolean;
  }): Promise<LetterResponse> => {
    const raw = await apiJSON<RawRecord>(
      "/api/letter",
      jsonPost({
        lang: payload.language,
        voice: payload.voice,
        force: Boolean(payload.force),
        make_now: Boolean(payload.force),
        include_sample: payload.allow_sample ? 1 : undefined,
      }),
      90000
    );
    return normalizeLetter(raw);
  },

  savedLetters: async (language:string, voice:string, offset=0) => {
    const raw=await apiJSON<RawRecord>("/api/letters?"+new URLSearchParams({lang:language,voice,offset:String(offset)}),{},10000);
    return {
      current:raw.current ? normalizeLetter(raw.current as RawRecord):null,
      letters:Array.isArray(raw.letters)?(raw.letters as RawRecord[]).map(normalizeLetter):[],
      nextOffset:typeof raw.next_offset==="number"?raw.next_offset:null,
    };
  },

  voices: async (): Promise<{ voices: VoiceInfo[] }> => {
    const raw = await apiJSON<RawRecord>("/api/voices", {}, 10000);
    const list = Array.isArray(raw.voices) ? raw.voices : [];
    const normalized: VoiceInfo[] = list.map((v) =>
      typeof v === "string" ? { id: v, name: v } : (v as VoiceInfo)
    );
    return { voices: normalized };
  },

  voicePreview: async (payload: {
    voice: string;
    language: string;
  }): Promise<{ audio_base64: string }> => {
    const raw = await apiJSON<RawRecord>(
      "/api/voice/preview",
      jsonPost({ voice: payload.voice, lang: payload.language }),
      30000
    );
    return {
      audio_base64: String(raw.audio_b64 ?? raw.audio_base64 ?? ""),
    };
  },

  ask: async (question: string, includeSample = false): Promise<AskResponse> => {
    const raw = await apiJSON<RawRecord>(
      "/api/ask",
      jsonPost({ question, ...(includeSample ? { include_sample: 1 } : {}) }),
      45000
    );
    return normalizeAsk(raw);
  },

  askAudio: async (form: FormData, includeSample = false): Promise<AskResponse> => {
    if (includeSample && !form.has("include_sample")) {
      form.append("include_sample", "1");
    }
    const raw = await apiJSON<RawRecord>("/api/ask/audio", { method: "POST", body: form }, 60000);
    return normalizeAsk(raw);
  },

  semanticSearch: async (
    query: string,
    includeSample = false,
    consent = false
  ): Promise<{ entries: DiaryEntry[]; mode?: string }> => {
    const raw = await apiJSON<RawRecord>(
      "/api/search/semantic",
      jsonPost({ query, consent, ...(includeSample ? { include_sample: 1 } : {}) }),
      30000
    );
    if (Array.isArray(raw.results)) {
      const entries = (raw.results as RawRecord[])
        .filter((item) => item && typeof item.entry === "object")
        .map((item) => ({
          ...normalizeEntry(item.entry),
          similarity: typeof item.score === "number" ? item.score : undefined,
        }));
      return { entries, mode: typeof raw.mode === "string" ? raw.mode : undefined };
    }
    const entries = Array.isArray(raw.entries) ? raw.entries.map(normalizeEntry) : [];
    return { entries, mode: typeof raw.mode === "string" ? raw.mode : undefined };
  },

  dubStart: (form: FormData) =>
    apiJSON<{ job_id: string; status: string }>("/api/dub", { method: "POST", body: form }, 60000),

  dubStatus: async (
    jobId: string
  ): Promise<{ status: string; download_url?: string; error?: string }> => {
    const raw = await apiJSON<RawRecord>(`/api/dub/${encodeURIComponent(jobId)}`, {}, 15000);
    const downloads = Array.isArray(raw.downloads) ? (raw.downloads as RawRecord[]) : [];
    // Exports also include .srt subtitles, so pick the audio one by type.
    const audio = downloads.find(
      (d) => d.export_type === "audio" && typeof d.download_url === "string"
    );
    return {
      status: String(raw.status ?? "unknown").toLowerCase(),
      download_url: audio ? String(audio.download_url) : undefined,
      error: typeof raw.error === "string" ? raw.error : undefined,
    };
  },

  exportBlob: (format: "md" | "json") =>
    apiFetch(`/api/export?format=${format}`, {}, 30000).then((r) => r.blob()),

  verifyApiKey: (overrideKey?: string) => {
    const headers: Record<string, string> = {};
    if (overrideKey && overrideKey.trim()) {
      headers["X-Sarvam-Api-Key"] = overrideKey.trim();
    }
    return apiJSON<{ ok: boolean; detail?: string; byok_active?: boolean }>(
      "/api/key/verify",
      { method: "POST", headers },
      15000
    );
  },
};
