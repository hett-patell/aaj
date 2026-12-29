import type { AskResponse, DiaryEntry, GroundedTag, InsightsResponse, LetterResponse, MoodKey } from "../types/aaj";
import type { UiLang } from "../data/i18n";
import { LOCAL_LETTER } from "../data/prompts";
import { computeStreak, daysAgo, diaryDate } from "./dates";

export const MOOD_ORDER: readonly MoodKey[] = ["happy", "calm", "mixed", "tired", "stressed", "sad"] as const;

export const MOODS: Record<MoodKey, { score: number; labelKey: string }> = {
  happy: { score: 2, labelKey: "mood_happy" },
  calm: { score: 1, labelKey: "mood_calm" },
  mixed: { score: 0, labelKey: "mood_mixed" },
  tired: { score: -1, labelKey: "mood_tired" },
  stressed: { score: -1, labelKey: "mood_stressed" },
  sad: { score: -2, labelKey: "mood_sad" },
};

function moodFromScore(score: number): MoodKey {
  if (score >= 1.5) return "happy";
  if (score >= 0.5) return "calm";
  if (score <= -1.5) return "sad";
  if (score <= -0.5) return "tired";
  return "mixed";
}

export function moodOf(entry: DiaryEntry): MoodKey {
  const raw = entry.mood as string | undefined;
  if (raw && raw in MOODS) return raw as MoodKey;
  if (raw === "good") return "happy";
  if (raw === "heavy") return "sad";
  const s = typeof entry.mood_score === "number" ? entry.mood_score : 0;
  return moodFromScore(s);
}

export function normTags(list?: Array<string | GroundedTag | { text: string; quote?: string }>): GroundedTag[] {
  if (!Array.isArray(list)) return [];
  const out: GroundedTag[] = [];
  for (const item of list) {
    if (typeof item === "string" && item.trim()) {
      out.push({ name: item.trim() });
    } else if (item && typeof item === "object") {
      const name = ("name" in item ? item.name : "text" in item ? item.text : "") || "";
      if (name.trim()) out.push({ name: name.trim(), quote: item.quote });
    }
  }
  return out;
}

export function personMentions(entries: DiaryEntry[], name: string): Array<{ entry: DiaryEntry; quote?: string }> {
  const lower = name.trim().toLowerCase();
  const out: Array<{ entry: DiaryEntry; quote?: string }> = [];
  for (const entry of entries) {
    const people = normTags(entry.people);
    const hit = people.find((p) => p.name.toLowerCase() === lower);
    if (hit) out.push({ entry, quote: hit.quote });
  }
  return out.sort((a, b) => b.entry.entry_date.localeCompare(a.entry.entry_date));
}

export function onThisDayPick(entries: DiaryEntry[]): DiaryEntry | null {
  const own = entries.filter((e) => !e.is_sample);
  const pool = own.length ? own : entries;
  const sorted = [...pool].sort((a, b) => b.entry_date.localeCompare(a.entry_date));
  const today = diaryDate(0);
  const [, tm, td] = today.split("-").map(Number);
  // Exact anniversaries first: same month/day in earlier years (leap-safe:
  // Feb 29 matches Feb 28 in non-leap years), then ~30d, then 7d.
  const anniversary = sorted.find((e) => {
    const [, m, d] = e.entry_date.split("-").map(Number);
    const leapMatch = tm === 2 && td === 28 && m === 2 && d === 29;
    return daysAgo(e.entry_date) >= 300 && ((m === tm && d === td) || leapMatch);
  });
  if (anniversary) return anniversary;
  for (const target of [30, 7]) {
    const hit = sorted.find((e) => daysAgo(e.entry_date) === target);
    if (hit) return hit;
  }
  const older = sorted.find((e) => daysAgo(e.entry_date) >= 7);
  if (older) return older;
  // Earlier this week tier for new users.
  return sorted.find((e) => { const d = daysAgo(e.entry_date); return d >= 1 && d < 7; }) || null;
}

export function computeLocalInsights(entries: DiaryEntry[], days = 30): InsightsResponse {
  const own = entries.filter((e) => !e.is_sample);
  const pool = own.length ? own : entries;
  const cutoff = diaryDate(-(Math.max(1, days) - 1));
  const windowed = pool.filter((e) => !e.entry_date || e.entry_date >= cutoff);

  const peopleCount = new Map<string, { display: string; count: number; quote?: string }>();
  const themeCount = new Map<string, { display: string; count: number; quote?: string }>();
  const byDate = new Map<string, { sum: number; count: number; moods: Map<MoodKey, number> }>();
  const top_wins: Array<{ text: string; date?: string; entry_id?: string }> = [];

  for (const e of windowed) {
    const m = moodOf(e);
    const score = typeof e.mood_score === "number" ? e.mood_score : MOODS[m].score;
    const prev = byDate.get(e.entry_date) || { sum: 0, count: 0, moods: new Map<MoodKey, number>() };
    prev.moods.set(m, (prev.moods.get(m) || 0) + 1);
    byDate.set(e.entry_date, { sum: prev.sum + score, count: prev.count + 1, moods: prev.moods });

    for (const p of normTags(e.people)) {
      const key = p.name.toLowerCase();
      const cur = peopleCount.get(key) || { display: p.name, count: 0, quote: p.quote };
      peopleCount.set(key, { display: cur.display, count: cur.count + 1, quote: cur.quote || p.quote });
    }
    for (const t of normTags(e.themes)) {
      const key = t.name.toLowerCase();
      const cur = themeCount.get(key) || { display: t.name, count: 0, quote: t.quote };
      themeCount.set(key, { display: cur.display, count: cur.count + 1, quote: cur.quote || t.quote });
    }
    for (const w of normTags(e.wins)) {
      if (top_wins.length < 8) {
        top_wins.push({ text: w.name, date: e.entry_date, entry_id: e.id });
      }
    }
  }

  const mood_series = Array.from(byDate.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-days)
    .map(([date, v]) => {
      const avg = v.sum / v.count;
      const counts = Array.from(v.moods.entries()).sort((a, b) => b[1] - a[1]);
      const mood =
        counts.length > 1 && counts[0][1] === counts[1][1]
          ? moodFromScore(avg)
          : counts[0][0];
      return {
        date,
        mood_score: avg,
        mood,
        count: v.count,
      };
    });

  const top_people = Array.from(peopleCount.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
    .map((v) => ({ name: v.display, count: v.count, quote: v.quote }));

  const top_themes = Array.from(themeCount.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
    .map((v) => ({ name: v.display, count: v.count, quote: v.quote }));

  const langCount = new Map<string, number>();
  for (const e of windowed) {
    const code = e.language || "unknown";
    langCount.set(code, (langCount.get(code) || 0) + 1);
  }
  const languages = Array.from(langCount.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([code, count]) => ({ code, count }));

  let streak = computeStreak(entries);
  if (own.length === 0) {
    const dates = new Set(windowed.map((e) => e.entry_date));
    if (dates.size > 0) {
      let offset = dates.has(diaryDate(0)) ? 0 : -1;
      streak = 0;
      while (dates.has(diaryDate(offset))) {
        streak++;
        offset--;
      }
    }
  }

  return {
    days,
    languages,
    entry_count: windowed.length,
    own_entry_count: own.length,
    streak,
    mood_series,
    top_people,
    top_themes,
    top_wins,
  };
}

/** Grapheme-safe first character for Indic & Latin monogram seals. */
export function firstGrapheme(text: string): string {
  const trimmed = (text || "").trim();
  if (!trimmed) return "•";
  try {
    const SegmenterCtor = (Intl as unknown as { Segmenter?: new (loc?: string, opts?: { granularity: string }) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter;
    if (SegmenterCtor) {
      const seg = new SegmenterCtor(undefined, { granularity: "grapheme" });
      for (const part of seg.segment(trimmed)) {
        return part.segment;
      }
    }
  } catch {
    // fallback below
  }
  return Array.from(trimmed)[0] || "•";
}

function reflectPool(entries: DiaryEntry[], sample: boolean) {
  const own = entries.filter(e => !e.is_sample);
  return own.length || !sample ? own : entries.filter(e => e.is_sample);
}

function offsetDate(iso: string, delta: number) {
  const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function buildLocalLetter(entries: DiaryEntry[], requested: string, {includeSample=false, force=false, today=diaryDate(0)} = {}): LetterResponse {
  const corpus = reflectPool(entries, includeSample);
  const sample_only = corpus.length > 0 && corpus.every(e => e.is_sample);
  let week_start = offsetDate(today,-((new Date(today + "T00:00:00Z").getUTCDay()+6)%7)), week_end = offsetDate(week_start,6);
  let pool = corpus.filter(e => e.entry_date >= week_start && e.entry_date <= week_end);
  if (sample_only && pool.length < 2) {
    const start = offsetDate(today,-6), rolling = corpus.filter(e => e.entry_date >= start && e.entry_date <= today);
    if (rolling.length > pool.length) { pool=rolling; week_start=start; week_end=today; }
  }
  const counts = new Map<string,number>(); for(const e of pool) { const c=(e.language||"en").split("-")[0]; counts.set(c,(counts.get(c)||0)+1); }
  const language = (requested==="auto" ? [...counts].sort((a,b)=>b[1]-a[1])[0]?.[0]||"en" : requested.split("-")[0]).replace(/^or$/, "od");
  const base = {entry_count:pool.length, sample_only, degraded:true, language, week_start, week_end};
  if (!pool.length || (!force && pool.length<2)) return {...base, letter:"",not_enough:true};
  const tpl = LOCAL_LETTER[language] || ["Dear friend,", "This week's reflection comes from {n} diary entries.", "{people} appeared in your entries.", "— Your diary, Aaj"];
  const people = [...new Set(pool.flatMap(e=>normTags(e.people).map(p=>p.name)))].slice(0,3);
  return {...base, not_enough:false, letter:tpl.filter(line=>people.length||!line.includes("{people}")).map(line=>line.replace("{n}",String(pool.length)).replace("{people}", people.join(", "))).join("\n\n")};
}

// Keep these fallback query words aligned with _ASK_STOPWORDS in server/app.py.
const STOP = new Set("between a aaje about ago am an and anything are ask at baare baat batao be been being bola boli bolo by call called can chhelle could day days diary did do does doing done earlier entries entry ever find for from gaikal go gone had hai hain happened has have he how i in into is it its journal just ka kab kaha kahan kal kari kariyon kaun ke ki kis kisko kisne ko kone kya kyare last latest maine malya malyo may me meet meeting mein mene mention mentioned mera mere merely meri met mil mila most mula my myself not of on or our please recall recent recently remember said sathe say se search she should show shu something speak speaking spoke spoken su talk talked talking tell tha that the thi this time to today us vaat vishe was we week went were what when where which who whom whose why will with without would yesterday you your अंतिम आख़िरी आखिरी आज और कधी कब कल कहा का काय काल की कुठे के कैसे को कौन क्या था थी थे पर बात बार बारे बोललो माझे मिल मिला मिली मी मुझ मुझे में मेरा मेरी मैं मैंने साथ से हम हुई हूँ हूं है हैँ আজ আমার আমি এবং কখন কথা কি কী কোথায় গত সঙ্গে ਅੱਜ ਕਦੋਂ ਕੀ ਕੱਲ੍ਹ ਮੇਰੀ ਮੈਂ અને અમે આજે એક કરી કરેલી કે કેમ કોણ ક્યાં ક્યારે ગઈકાલ ગઈકાલે છું છે છેલ્લે તમે થયા થી ને મને મળી મળ્યા મળ્યો માં માટે મારી મારું મારો મેં વાત વિશે શું સાથે સુ હતા હતી હતું હતો હું ଆଜି କଣ କେବେ ଗତକାଲି ମୁଁ ମୋ இன்று எனது என்ன எப்போது நான் நேற்று யார் ఎప్పుడు ఏమి నా నిన్న నేడు నేను ಇಂದು ಏನು ನನ್ನ ನಾನು ನಿನ್ನೆ ಯಾವಾಗ ഇന്നലെ ഇന്ന് എന്ത് എന്റെ എപ്പോൾ ഞാൻ".split(/\s+/u));
const words = (s:string) => [...s.matchAll(/[\p{L}][\p{L}\p{M}\p{N}\u200c\u200d]*/gu)].map(m=>({word:m[0].normalize("NFKC").toLowerCase().replace(/[\u200c\u200d]/g,""), at:m.index!, end:m.index!+m[0].length}));
// Mirror server/app.py:_ask_query_scope; shared fixtures verify the date and result rules.
const ASK_DATE_PHRASES = [
  ["yesterday", /\byesterday\b|ગઈકાલ(?:ે)?|gaikal|बीते कल|कल था|कल थी/giu],
  ["today", /\btoday\b|આજે|\baaje\b|आज/giu],
  ["last_week", /\blast week\b|ગયા અઠવાડિય(?:ે|ા)?|પાછલા અઠવાડિયે|पिछले ह(?:फ़|फ)्ते/giu],
] as const;
const ASK_LATEST = /\b(?:last|latest|most recent|recently|chhelle)\b|છેલ્લે|आख़िरी|आखिरी/giu;
const validIso = (iso: string) => {
  const d = new Date(iso+"T00:00:00Z");
  return iso >= "0001-01-01" && !Number.isNaN(d.valueOf()) && d.toISOString().slice(0,10) === iso;
};
export function askQueryScope(question: string, today=diaryDate(0)) {
  const isos=question.match(/\d{4}-\d\d-\d\d/g)||[];
  let remaining=question.replace(/\d{4}-\d\d-\d\d/g," ");
  let start: string | undefined=isos[0], end: string | undefined=isos[isos.length-1];
  const invalid=Boolean(isos.length && (isos.length>2 || !validIso(start || "") || !validIso(end || "") || (start||"")>(end||"")));
  if(isos.length && (!validIso(start || "") || !validIso(end || ""))) {start=end=undefined;}
  for (const [name, pattern] of ASK_DATE_PHRASES) {
    // replace both recognizes and consumes the phrase; no stateful .test() on global RegExp.
    remaining=remaining.replace(pattern, () => {
      if(!start && !isos.length) {
        if(name==="yesterday") start=end=offsetDate(today,-1);
        else if(name==="today") start=end=today;
        else {
          const monday=offsetDate(today,-((new Date(today+"T00:00:00Z").getUTCDay()+6)%7));
          start=offsetDate(monday,-7);end=offsetDate(monday,-1);
        }
      }
      return " ";
    });
  }
  let latest=false;
  remaining=remaining.replace(ASK_LATEST,()=>{latest=true;return " ";});
  const terms=[...new Set(words(remaining).map(x=>x.word).filter(w=>!STOP.has(w)))];
  return {start,end,latest,terms,invalid};
}

export function runLocalAsk(entries: DiaryEntry[], question: string, includeSample=false, today=diaryDate(0)): AskResponse {
  const pool=reflectPool(entries,includeSample);
  const sample_only=pool.length>0 && pool.every(e=>e.is_sample);
  const {start,end,latest,terms,invalid}=askQueryScope(question,today);
  const no={answer:"",no_match:true,degraded:true,sample_only,citations:[]};
  if(invalid || (!terms.length && !start)) return no;
  const citations=[];
  for(const e of [...pool].sort((a,b)=>b.entry_date.localeCompare(a.entry_date)||b.created_at.localeCompare(a.created_at))){
    if((start && e.entry_date<start)||(end && e.entry_date>end)||!e.transcript.trim()) continue;
    let quote=e.transcript.slice(0,180);
    if(terms.length) {
      const found=words(e.transcript), hits=[];
      for(const term of terms){
        const hit=found.slice().reverse().find(x=>x.word===term);
        if(hit){hits.push(hit);continue;}
        const tag=[...normTags(e.people),...normTags(e.themes)].find(t=>t.quote && e.transcript.includes(t.quote) && words(t.name).some(w=>w.word===term));
        if(tag?.quote){const at=e.transcript.indexOf(tag.quote);hits.push({at,end:at+tag.quote.length});}
      }
      if(hits.length!==terms.length) continue;
      quote=e.transcript.slice(Math.max(0,Math.min(...hits.map(h=>h.at))-35),Math.max(...hits.map(h=>h.end))+45);
    }
    citations.push({entry_id:e.id,entry_date:e.entry_date,title:e.title,quote});
    if(citations.length>=(latest?1:3))break;
  }
  return citations.length ? {...no,no_match:false,citations,answer:citations.map(c=>c.entry_date+": “"+c.quote+"”").join("\n")} : no;
}
