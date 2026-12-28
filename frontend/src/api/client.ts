import { getDeviceId, getSarvamApiKey } from "../utils/storage";
import type {
  AskCitation,
  AskResponse,
  DiaryEntry,
  DictateResponse,
  HealthResponse,
  InsightsResponse,
  LetterResponse,
  MoodKey,
  PhotoPreviewResponse,
  VoiceInfo,
} from "../types/aaj";
import type { PromptItem } from "../data/prompts";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch(
  path: string,
  opts: RequestInit = {},
  timeoutMs = 30000
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  const headers = new Headers(opts.headers || {});
  headers.set("X-Device-Id", getDeviceId());
  const sarvamKey = getSarvamApiKey();
  if (sarvamKey && !headers.has("X-Sarvam-Api-Key")) {
    headers.set("X-Sarvam-Api-Key", sarvamKey);
  }
  try {
    const res = await fetch(path, { ...opts, headers, signal: ctrl.signal });
    if (!res.ok) {
      let detail = `Request failed (${res.status})`;
      try {
        const j = await res.json();
        if (j && typeof j.detail === "string") detail = j.detail;
      } catch {
        // ignore
      }
      throw new ApiError(detail, res.status);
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
    entry_date: entryDate,
    created_at: String(unwrapped.created_at ?? ""),
    title: typeof unwrapped.title === "string" ? unwrapped.title : undefined,
    transcript: String(unwrapped.transcript ?? ""),
    clean_copy:
      typeof unwrapped.clean_copy === "string" && unwrapped.clean_copy.trim()
        ? unwrapped.clean_copy
        : null,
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
    citations,
    question: typeof raw.question === "string" ? raw.question : undefined,
    transcript: typeof raw.transcript === "string" ? raw.transcript : undefined,
    note: typeof raw.note === "string" ? raw.note : undefined,
    degraded: Boolean(raw.degraded),
  };
}

async function resolveGeneration(provided?: number): Promise<number> {
  if (typeof provided === "number" && Number.isFinite(provided)) return provided;
  const g = await apiJSON<{ generation: number }>("/api/entries/generation", {}, 8000);
  return g.generation;
}

export const aajApi = {
  health: async (): Promise<HealthResponse> => {
    const raw = await apiJSON<RawRecord>("/health", {}, 8000);
    return normalizeHealth(raw);
  },

  prompts: () => apiJSON<{ prompts: PromptItem[] }>("/api/prompts", {}, 8000),

  entries: async (
    q?: string
  ): Promise<{ entries: DiaryEntry[]; has_own?: boolean; total?: number; generation?: number }> => {
    const raw = await apiJSON<RawRecord>(
      q ? `/api/entries?q=${encodeURIComponent(q)}` : "/api/entries",
      {},
      15000
    );
    const list = Array.isArray(raw.entries) ? raw.entries.map(normalizeEntry) : [];
    return {
      entries: list,
      has_own: list.some((e) => !e.is_sample),
      total: typeof raw.total === "number" ? raw.total : list.length,
      generation: typeof raw.generation === "number" ? raw.generation : undefined,
    };
  },

  generation: () => apiJSON<{ generation: number }>("/api/entries/generation", {}, 8000),

  createTextEntry: async (payload: {
    transcript: string;
    language: string;
    entry_date?: string;
    clean_copy?: string | null;
    client_generation?: number;
    delete_generation?: number;
  }): Promise<DiaryEntry> => {
    const delete_generation = await resolveGeneration(
      payload.delete_generation ?? payload.client_generation
    );
    const raw = await apiJSON<RawRecord>(
      "/api/entries/text",
      jsonPost({
        transcript: payload.transcript,
        language: payload.language,
        diary_date: payload.entry_date,
        clean_copy: payload.clean_copy,
        delete_generation,
      }),
      45000
    );
    return normalizeEntry(raw);
  },

  createAudioEntry: async (form: FormData): Promise<DiaryEntry> => {
    if (!form.has("delete_generation")) {
      const gen = await resolveGeneration();
      form.append("delete_generation", String(gen));
    }
    const raw = await apiJSON<RawRecord>(
      "/api/entries/audio",
      { method: "POST", body: form },
      90000
    );
    return normalizeEntry(raw);
  },

  photoPreview: async (form: FormData): Promise<PhotoPreviewResponse> => {
    if (!form.has("delete_generation")) {
      const gen = await resolveGeneration();
      form.append("delete_generation", String(gen));
    }
    const raw = await apiJSON<RawRecord>(
      "/api/entries/photo",
      { method: "POST", body: form },
      60000
    );
    const preview = (raw.preview && typeof raw.preview === "object" ? raw.preview : {}) as RawRecord;
    const token = String(raw.preview_token ?? raw.preview_id ?? "");
    return {
      preview_id: token,
      preview_token: token,
      delete_generation:
        typeof raw.delete_generation === "number" ? raw.delete_generation : undefined,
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
    preview_id?: string;
    preview_token?: string;
    delete_generation?: number;
    transcript: string;
    language?: string;
    entry_date?: string;
  }): Promise<DiaryEntry> => {
    const delete_generation = await resolveGeneration(payload.delete_generation);
    const raw = await apiJSON<RawRecord>(
      "/api/entries/photo/confirm",
      jsonPost({
        preview_token: payload.preview_token || payload.preview_id || "",
        delete_generation,
        transcript: payload.transcript,
        language: payload.language,
        diary_date: payload.entry_date,
      }),
      45000
    );
    return normalizeEntry(raw);
  },

  dictateAudio: async (form: FormData): Promise<DictateResponse> => {
    const raw = await apiJSON<RawRecord>("/api/dictate", { method: "POST", body: form }, 60000);
    const clean = String(raw.clean_copy ?? raw.text ?? "");
    const transcript = String(raw.transcript || clean);
    return {
      transcript,
      clean_copy: clean,
      language:
        typeof raw.language === "string"
          ? raw.language
          : typeof raw.language_code === "string"
          ? raw.language_code
          : undefined,
      corrections: Array.isArray(raw.corrections)
        ? (raw.corrections as DictateResponse["corrections"])
        : [],
      degraded: Boolean(raw.degraded),
      note: typeof raw.note === "string" ? raw.note : undefined,
    };
  },

  updateEntry: async (
    entryId: string,
    payload: { transcript: string; language?: string; title?: string }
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

  deleteEntry: (entryId: string) =>
    apiJSON<{ ok?: boolean; deleted?: number | string }>(
      `/api/entries/${encodeURIComponent(entryId)}`,
      { method: "DELETE" },
      15000
    ),

  deleteAllEntries: () =>
    apiJSON<{ deleted: number; generation?: number }>("/api/entries", { method: "DELETE" }, 20000),

  clearSamples: () => apiJSON<{ ok: boolean }>("/api/sample/clear", { method: "POST" }, 15000),

  translateEntry: async (
    entryId: string,
    target: string
  ): Promise<{ translation: string; target_language: string }> => {
    const raw = await apiJSON<RawRecord>(
      `/api/entries/${encodeURIComponent(entryId)}/translation?to=${encodeURIComponent(target)}`,
      {},
      30000
    );
    return {
      translation: String(raw.translation ?? ""),
      target_language: String(raw.to ?? raw.target_language ?? target),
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
    includeSample = false
  ): Promise<{ entries: DiaryEntry[]; mode?: string }> => {
    const raw = await apiJSON<RawRecord>(
      "/api/search/semantic",
      jsonPost({ query, ...(includeSample ? { include_sample: 1 } : {}) }),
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
    const firstUrl =
      typeof raw.download_url === "string"
        ? raw.download_url
        : typeof downloads[0]?.download_url === "string"
        ? String(downloads[0].download_url)
        : undefined;
    return {
      status: String(raw.status ?? "unknown").toLowerCase(),
      download_url: firstUrl,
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
