export type MoodKey = "happy" | "calm" | "mixed" | "tired" | "stressed" | "sad";

export interface GroundedTag {
  name: string;
  quote?: string;
}

export interface GroundedText {
  text: string;
  quote?: string;
}

export interface DiaryEntry {
  id: string;
  /** Server-side optimistic concurrency version; absent on offline/sample fixtures. */
  revision?: number;
  entry_date: string;
  created_at: string;
  title?: string;
  transcript: string;
  clean_copy?: string | null;
  clean_corrections?: DictateCorrection[];
  summary?: string;
  language?: string;
  mood?: MoodKey;
  mood_score?: number;
  people?: Array<string | GroundedTag>;
  themes?: Array<string | GroundedTag>;
  wins?: Array<string | GroundedText>;
  intentions?: Array<string | GroundedText>;
  is_sample?: boolean;
  is_local?: boolean;
  /** Offline-queue fields: only set on is_local entries. */
  client_id?: string;
  written_at?: string;
  delete_generation?: number;
  _syncError?: string;
  degraded?: boolean;
  duration_ms?: number | null;
  source?: string;
  similarity?: number;
}

export interface HealthResponse {
  status: string;
  sarvam_enabled?: boolean;
  sarvam_configured?: boolean;
  server_key_configured?: boolean;
  byok_enabled?: boolean;
  byok_active?: boolean;
  demo_kill_switch?: boolean;
  features?: {
    dub?: boolean;
    semantic_search?: boolean;
    voice_agent?: boolean;
    document_ai?: boolean;
    dictate?: boolean;
    prism?: boolean;
  };
}

export interface InsightsResponse {
  days?: number;
  entry_count?: number;
  own_entry_count?: number;
  streak?: number;
  mood_series?: Array<{ date: string; mood_score: number; mood: MoodKey; count: number }>;
  top_people?: Array<{ name: string; count: number; quote?: string }>;
  top_themes?: Array<{ name: string; count: number; quote?: string }>;
  top_wins?: Array<{ text: string; date?: string; entry_id?: string }>;
  languages?: Array<{ code: string; count: number }>;
}

export interface LetterResponse {
  saved?: boolean;
  saved_at?: string;
  local_preview?: boolean;
  letter: string;
  entry_count: number;
  not_enough?: boolean;
  audio_base64?: string | null;
  audio_chunks?: string[] | null;
  audio_error?: string | null;
  language?: string;
  voice?: string;
  week_start?: string;
  week_end?: string;
  cached?: boolean;
  sample_only?: boolean;
  degraded?: boolean;
}

export interface AskCitation {
  entry_id: string;
  entry_date: string;
  title?: string;
  quote?: string;
}

export interface AskResponse {
  no_match?: boolean;
  sample_only?: boolean;
  answer: string;
  citations?: AskCitation[];
  question?: string;
  transcript?: string;
  note?: string;
  degraded?: boolean;
}

/** Same shape the server sends and stores. */
export interface DictateCorrection {
  heard: string;
  wrote: string;
  source?: string;
}

export interface DictateResponse {
  /** Exact words; empty when verbatim_available is false. */
  transcript: string;
  clean_copy: string;
  verbatim_available: boolean;
  language?: string;
  corrections: DictateCorrection[];
  /** Server's reason the clean-up did not fully run, or null. */
  degraded: string | null;
}

export interface PhotoPreviewResponse {
  preview_token: string;
  delete_generation: number;
  text: string;
  language?: string;
  partial?: boolean;
  degraded?: boolean;
  note?: string;
}

export interface VoiceInfo {
  id: string;
  name?: string;
  gender?: string;
  description?: string;
}

export type ThemePref = "auto" | "light" | "dark";
export type ScreenName = "today" | "calendar" | "insights" | "letter" | "person" | "settings";
