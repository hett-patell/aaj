import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  Mail,
  Mic,
  Pause,
  Play,
  Printer,
  RefreshCw,
  Search,
  Share2,
  Square,
} from "lucide-react";
import { useAaj } from "../context/AajContext";
import { aajApi, ApiError, errorMessage } from "../api/client";
import { API_LANG_OPTIONS } from "../data/languages";
import { keepLocalLetter, recoverLocalLetters } from "../utils/letterReceipts";
import { getChosenVoice, getDeviceId } from "../utils/storage";
import { buildLocalLetter, normTags, runLocalAsk } from "../utils/entries";
import {
  audioFilename,
  chunkBase,
  chunkSrc,
  fmtAudioTime,
  locateChunk,
  MAX_ASK_SECONDS,
  MIN_BLOB_BYTES,
  MIN_REC_MS,
  startAudioRecording,
  wavDurationFromBase64,
  type ActiveRecording,
  type RecordingResult,
} from "../utils/audio";
import { canvasToBlob, drawShareCard, hideNamesIn, letterSentences, loadShareAssets } from "../utils/shareCard";
import { printWeeklyLetter } from "../utils/print";
import { diaryDate, fmtDate } from "../utils/dates";
import { ClickSpark } from "../components/bits/ClickSpark";
import { ElasticSlider } from "../components/bits/ElasticSlider";
import type { AskResponse, LetterResponse } from "../types/aaj";

export const LetterPage: React.FC = () => {
  const { entries, hasOnlySamples, loadingEntries, offline, lang, t, resolvedTheme, openEntryModal, showToast, ensurePrivacy } = useAaj();

  const localOnly=hasOnlySamples || offline || (typeof navigator !== "undefined" && navigator.onLine === false) || entries.some(e=>e.is_local);
  const owner=typeof window==="undefined"?"":getDeviceId();
  const scope=JSON.stringify([owner,entries.map(e=>[e.id,e.transcript,e.entry_date,e.language,e.title,e.people,e.themes])]);
  const scopeRef=useRef(scope); scopeRef.current=scope;
  const askExamples=hasOnlySamples?Array.from(new Set(entries.flatMap(e=>normTags(e.people).filter(p=>p.quote && e.transcript.includes(p.quote)).map(p=>p.name)))).slice(0,3):[t("askEx1"),t("askEx2"),t("askEx3")];

  // Letter state
  const [letterLang, setLetterLang] = useState(() => { try { return localStorage.getItem("aaj_letter_lang") || "auto"; } catch { return "auto"; } });
  const [day,setDay]=useState(()=>diaryDate());
  const [history,setHistory]=useState<LetterResponse[]>([]);
  const [nextOffset,setNextOffset]=useState<number|null>(null);
  const [archivedView,setArchivedView]=useState(false);
  const [reopen,setReopen]=useState(0);
  const [archiveError,setArchiveError]=useState(false);
  const ticket=useRef(0);
  const [generating, setGenerating] = useState(false);
  const [letterText, setLetterText] = useState("");
  const [letterRange,setLetterRange]=useState("");
  const [letterCount, setLetterCount] = useState(0);
  const [letterMsg, setLetterMsg] = useState("");
  const [notEnough, setNotEnough] = useState(false);
  const [audioChunks, setAudioChunks] = useState<string[]>([]);
  // Length of each chunk: estimated from the WAV header, corrected once it loads.
  const [durations, setDurations] = useState<number[]>([]);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const totalDuration = durations.reduce((a, b) => a + b, 0);
  // Which chunk the player is on, and where to land in it once its metadata is ready.
  const chunkRef = useRef({ idx: 0, loaded: false, seekTo: null as number | null });

  // Share card state
  const [shareOpen, setShareOpen] = useState(false);
  const [shareLineIdx, setShareLineIdx] = useState(0);
  const [shareHideNames, setShareHideNames] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Ask state
  const askInputRef=useRef<HTMLInputElement|null>(null);
  const letterHeadingRef=useRef<HTMLHeadingElement|null>(null);
  const previousScope=useRef(scope);
  const [askQuery, setAskQuery] = useState("");
  const [asking, setAsking] = useState(false);
  const [askResult, setAskResult] = useState<AskResponse | null>(null);
  const [askRecording, setAskRecording] = useState(false);
  const askRecRef = useRef<ActiveRecording | null>(null);
  const askBusyRef = useRef(false);
  const mountedRef = useRef(true);

  const sentences = useMemo(() => letterSentences(letterText), [letterText]);
  const selectedRawLine = sentences[shareLineIdx] || letterText.slice(0, 180);
  const shareExcerpt = useMemo(
    () => (shareHideNames ? hideNamesIn(selectedRawLine, entries) : selectedRawLine),
    [selectedRawLine, shareHideNames, entries]
  );

  const drawCard = () => {
    if (!canvasRef.current || !shareExcerpt) return;
    drawShareCard(
      canvasRef.current,
      shareExcerpt,
      t("letterMeta", { n: letterCount || entries.length }),
      resolvedTheme === "dark",
      t("shareCardFooter")
    );
  };

  useEffect(() => {
    if (!shareOpen) return;
    let stale = false;
    drawCard();
    // Again once the logo and fonts have arrived.
    void loadShareAssets(shareExcerpt).then(() => {
      if (!stale) drawCard();
    });
    return () => {
      stale = true;
    };
  }, [shareOpen, shareExcerpt, letterCount, entries.length, resolvedTheme, t]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      askRecRef.current?.cancel();
      askRecRef.current = null;
    };
  }, []);

  const resetAudio = (chunks: string[] = []) => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    chunkRef.current = { idx: 0, loaded: false, seekTo: null };
    setPlaying(false);
    setCurrentTime(0);
    setAudioChunks(chunks);
    setDurations(chunks.map(wavDurationFromBase64));
  };

  useEffect(() => {
    if(previousScope.current!==scope){previousScope.current=scope;setAskResult(null);}
  },[scope]);
  useEffect(()=>{
    const update=()=>setDay(diaryDate());
    window.addEventListener("focus",update);
    const timer=window.setInterval(update,60_000);
    return ()=>{window.removeEventListener("focus",update);window.clearInterval(timer);};
  },[]);
  const displayLetter=(res:LetterResponse)=>{
    setLetterText(res.letter);setLetterCount(res.entry_count);setShareLineIdx(0);setShareOpen(false);
    setNotEnough(false);
    setLetterRange(res.week_start && res.week_end ? [res.week_start,res.week_end].map(d=>fmtDate(d,lang,{day:"numeric",month:"short",year:"numeric"})).join(" – "):"");
    const chunks=res.audio_chunks?.length?res.audio_chunks:res.audio_base64?[res.audio_base64]:[];
    resetAudio(chunks);
    setLetterMsg([res.saved?t("savedLetter"):res.local_preview?t("previewRemembered"):t("previewUnsaved"),
      res.sample_only?t("sampleTag"):"",res.degraded?t("templateLetter"):""].filter(Boolean).join(" · "));
  };
  // Opening a letter reads saved text only. It never calls a generator or a provider.
  useEffect(()=>{
    const id=++ticket.current;
    const current=()=>mountedRef.current && ticket.current===id && scopeRef.current===scope && getDeviceId()===owner;
    setLetterText("");setLetterMsg("");setLetterRange("");setLetterCount(0);resetAudio();
    setHistory([]);setNextOffset(null);setArchivedView(false);setArchiveError(false);setNotEnough(false);setGenerating(false);
    if(loadingEntries)return;
    void (async()=>{
      const local=await recoverLocalLetters(owner,letterLang,entries,hasOnlySamples);
      if(!current())return;
      const previewWeek=buildLocalLetter(entries,letterLang,{includeSample:hasOnlySamples,force:true,today:day}).week_start;
      const preview=local.find(x=>x.week_start===previewWeek);
      if(preview)displayLetter(preview);
      setHistory(local);
      if(hasOnlySamples || offline || navigator.onLine===false)return;
      try{
        const data=await aajApi.savedLetters(letterLang,getChosenVoice());
        if(!current())return;
        if(data.current && !(preview && entries.some(e=>e.is_local)))displayLetter(data.current);
        setHistory([...data.letters,...local]);setNextOffset(data.nextOffset);
      }catch{if(current())setArchiveError(true);}
    })();
    return ()=>{ticket.current++;};
  },[scope,owner,letterLang,day,lang,loadingEntries,hasOnlySamples,offline,reopen]);
  const fetchEarlier=async()=>{
    if(nextOffset===null)return;
    const id=ticket.current;
    try{
      const data=await aajApi.savedLetters(letterLang,getChosenVoice(),nextOffset);
      if(!mountedRef.current || ticket.current!==id || getDeviceId()!==owner)return;
      setHistory(old=>[...old,...data.letters.filter(n=>!old.some(o=>o.week_start===n.week_start && o.language===n.language && o.saved===n.saved))]);
      setNextOffset(data.nextOffset);setArchiveError(false);
    }catch{if(mountedRef.current && ticket.current===id)setArchiveError(true);}
  };
  // A guide link can focus a section, never trigger transmission of personal content.
  useEffect(() => {
    try {
      if(sessionStorage.getItem("aaj_focus_ask")==="1"){
        sessionStorage.removeItem("aaj_focus_ask");
        askInputRef.current?.focus({preventScroll:true}); askInputRef.current?.scrollIntoView({block:"center"});
      }
      if(loadingEntries || sessionStorage.getItem("aaj_focus_letter")!=="1") return;
      sessionStorage.removeItem("aaj_focus_letter");
    } catch { return; }
    if(hasOnlySamples && entries.length>0 && entries.every(e=>e.is_sample)){
      const preview=buildLocalLetter(entries,letterLang,{includeSample:true});
      setLetterText(preview.letter);setLetterCount(preview.entry_count);
      setNotEnough(Boolean(preview.not_enough && preview.entry_count>0));
      setLetterMsg(preview.not_enough?t("letterNotEnough"):t("sampleTag")+" · "+t("templateLetter"));
      if(preview.week_start && preview.week_end)setLetterRange([preview.week_start,preview.week_end].map(d=>fmtDate(d,lang,{day:"numeric",month:"short",year:"numeric"})).join(" – "));
    }
    letterHeadingRef.current?.focus({preventScroll:true});letterHeadingRef.current?.scrollIntoView({block:"start"});
  },[loadingEntries,scope,hasOnlySamples]);
  const handleGenerateLetter = (force = false) => {
    const run = async () => {
      if(!mountedRef.current || scopeRef.current!==scope || getDeviceId()!==owner)return;
      const id=++ticket.current;
      const current=()=>mountedRef.current && ticket.current===id && scopeRef.current===scope && getDeviceId()===owner;
      setGenerating(true);setLetterMsg("");setArchiveError(false);setNotEnough(false);
      try{
        let res:LetterResponse;
        const local=()=>buildLocalLetter(entries,letterLang,{includeSample:hasOnlySamples,force,today:day});
        let preview=localOnly;
        if(preview)res=local();
        else{
          try{res=await aajApi.letter({language:letterLang==="auto"?undefined:letterLang,voice:getChosenVoice(),force,allow_sample:false});}
          catch(err){
            // A cancelled/deleted diary or refused request must not produce a stale local "save".
            if(err instanceof ApiError && err.status>=400 && err.status<500)throw err;
            res=local();preview=true;
          }
        }
        if(!current())return;
        if(res.not_enough || !res.letter.trim()){
          setLetterMsg(t("letterNotEnough"));setNotEnough(!force && res.entry_count>0);return;
        }
        if(preview)res={...res,local_preview:await keepLocalLetter(owner,day,letterLang,res,entries,current)};
        if(!current())return;
        displayLetter(res);setArchivedView(false);
        if(res.saved || res.local_preview)setHistory(old=>[res,...old.filter(x=>!(x.week_start===res.week_start && x.language===res.language && Boolean(x.local_preview)===Boolean(res.local_preview)))]);
      }catch(err){
        if(current())setLetterMsg(errorMessage(err,t("letterNotSaved")));
      }finally{if(current())setGenerating(false);}
    };
    if(localOnly)void run();else ensurePrivacy(run);
  };

  const playAudio = () => {
    audioRef.current?.play().catch((err: unknown) => {
      // AbortError only means another chunk was loaded before this one started.
      if (err instanceof DOMException && err.name === "AbortError") return;
      setPlaying(false);
      showToast(t("letterNoAudio"));
    });
  };

  const loadChunk = (idx: number, offset: number, autoplay: boolean) => {
    const audio = audioRef.current;
    if (!audio || !audioChunks[idx]) return;
    chunkRef.current = { idx, loaded: true, seekTo: offset };
    audio.src = chunkSrc(audioChunks[idx]);
    if (autoplay) playAudio();
  };

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio || !audioChunks.length) return;
    if (playing) {
      audio.pause();
      return;
    }
    if (chunkRef.current.loaded) playAudio();
    else loadChunk(0, 0, true);
  };

  /** Seek on the whole letter, crossing chunks when needed. Works before the first play too. */
  const seekLetter = (next: number) => {
    const audio = audioRef.current;
    if (!audio || !audioChunks.length) return;
    setCurrentTime(next);
    const cur = chunkRef.current;
    const { idx, offset } = locateChunk(durations, next, cur.idx);
    if (!cur.loaded || idx !== cur.idx) {
      loadChunk(idx, offset, playing);
    } else if (cur.seekTo !== null) {
      cur.seekTo = offset; // still loading: land here instead
    } else {
      audio.currentTime = offset;
    }
  };

  const handleAudioMetadata = () => {
    const audio = audioRef.current;
    if (!audio) return;
    const { idx, seekTo } = chunkRef.current;
    const real = audio.duration;
    if (Number.isFinite(real) && real > 0) {
      setDurations((prev) => prev.map((d, i) => (i === idx ? real : d)));
    }
    chunkRef.current.seekTo = null;
    if (seekTo) audio.currentTime = seekTo;
  };

  const handleAudioEnded = () => {
    const nextIdx = chunkRef.current.idx + 1;
    if (nextIdx < audioChunks.length) {
      loadChunk(nextIdx, 0, true);
      return;
    }
    chunkRef.current = { idx: 0, loaded: false, seekTo: null };
    setPlaying(false);
    setCurrentTime(0);
  };

  const handleDownloadCard = async () => {
    if (!canvasRef.current) return;
    await loadShareAssets(shareExcerpt);
    drawCard();
    const blob = await canvasToBlob(canvasRef.current);
    if (!blob) {
      showToast(t("shareFailed"));
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "aaj-letter-card.png";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(t("shareDone"));
  };

  const handleNativeShare = async () => {
    if (!canvasRef.current) return;
    await loadShareAssets(shareExcerpt);
    drawCard();
    const blob = await canvasToBlob(canvasRef.current);
    if (!blob) {
      showToast(t("shareFailed"));
      return;
    }
    const file = new File([blob], "aaj-letter-card.png", { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: "Aaj — Weekly Letter" });
        return;
      } catch (err) {
        // The user closed the share sheet: don't surprise them with a download.
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }
    await handleDownloadCard();
  };

  const handleAskSubmit = (ev?: React.FormEvent, overrideQ?: string) => {
    ev?.preventDefault();
    const q = (overrideQ ?? askQuery).trim();
    if (!q || asking || askRecording) return;
    const run=async()=>{
      if(!mountedRef.current || scopeRef.current!==scope)return;
      setAsking(true);setAskResult(null);
      try{
        let res: AskResponse;
        try{res=localOnly?runLocalAsk(entries,q,hasOnlySamples):await aajApi.ask(q,false);}
        catch{res=runLocalAsk(entries,q,false);}
        if(mountedRef.current && scopeRef.current===scope)setAskResult(res);
      } finally{if(mountedRef.current)setAsking(false);}
    };
    if(localOnly)void run();else ensurePrivacy(run);
  };

  const finishAsk = async (res: RecordingResult) => {
    askRecRef.current = null;
    setAskRecording(false);
    if (!mountedRef.current) return;
    if (res.durationMs < MIN_REC_MS || res.blob.size < MIN_BLOB_BYTES) {
      showToast(t("noAudio"));
      return;
    }
    setAsking(true);
    try {
      const form = new FormData();
      form.append("audio", res.blob, audioFilename(res.mimeType));
      form.append("duration_ms", String(Math.round(res.durationMs)));
      const data = await aajApi.askAudio(form, false);
      if (!mountedRef.current || scopeRef.current!==scope) return;
      if (data.question || data.transcript) setAskQuery(data.question || data.transcript || "");
      setAskResult(data);
    } catch (err) {
      showToast(errorMessage(err, t("genericError")));
    } finally {
      setAsking(false);
    }
  };

  const toggleAskMic = async () => {
    if (askRecRef.current) {
      const handle = askRecRef.current;
      askRecRef.current = null;
      askBusyRef.current = true;
      const res = await handle.stop();
      askBusyRef.current = false;
      await finishAsk(res);
      return;
    }
    if (askBusyRef.current || asking) return;

    ensurePrivacy(async () => {
      if (askBusyRef.current || !mountedRef.current) return;
      askBusyRef.current = true;
      try {
        const handle = await startAudioRecording({
          maxSeconds: MAX_ASK_SECONDS,
          onAutoStop: (res) => void finishAsk(res),
        });
        if (!mountedRef.current) {
          handle.cancel();
          return;
        }
        askRecRef.current = handle;
        setAskRecording(true);
      } catch (err) {
        const denied = err instanceof Error && err.name === "NotAllowedError";
        showToast(denied ? t("micDenied") : errorMessage(err, t("noMic")));
      } finally {
        askBusyRef.current = false;
      }
    });
  };

  return (
    <div className="space-y-8" data-busy={generating || asking || askRecording || playing || shareOpen}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 ref={letterHeadingRef} tabIndex={-1} className="font-serif-editorial text-3xl font-normal" style={{ color: "var(--ink)" }}>
          {t("letterTitle")}
        </h1>
      </div>

      {/* Sunday Weekly Letter Heirloom Stationery Card */}
      <section className="letter-stationery rounded-3xl p-6 sm:p-9 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b" style={{ borderColor: "var(--border)" }}>
          <div className="flex items-center gap-2.5">
            <Mail className="w-4 h-4" style={{ color: "var(--accent)" }} />
            <label htmlFor="letterLangSelect" className="text-sm font-medium" style={{ color: "var(--ink-soft)" }}>
              {t("letterLangLabel")}
            </label>
          </div>
          <div className="flex items-center gap-3">
            <span
              className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-md border border-dashed text-[10px] font-mono-code uppercase tracking-widest"
              style={{ borderColor: "var(--border-strong)", color: "var(--ink-faint)" }}
            >
              {fmtDate(diaryDate(0), lang, { day: "2-digit", month: "short", year: "numeric" })}
            </span>
            <select
              id="letterLangSelect"
              value={letterLang}
              onChange={(e) => { setLetterLang(e.target.value); try { localStorage.setItem("aaj_letter_lang", e.target.value); } catch { /* ignore */ } }}
              className="rounded-xl border px-3 py-1.5 text-sm"
              style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)", color: "var(--ink)" }}
            >
              <option value="auto">{t("letterLangAuto")}</option>
              {API_LANG_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {!letterText ? (
          <div className="py-8 text-center space-y-4">
            <p className="text-sm sm:text-base max-w-md mx-auto leading-relaxed" style={{ color: "var(--ink-soft)" }}>
              {t("letterEmpty")}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <ClickSpark sparkColor="var(--warm)" sparkCount={6} sparkRadius={18}>
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => handleGenerateLetter(false)}
                  className="px-6 py-2.5 rounded-full text-sm font-semibold cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
                >
                  {generating ? t("letterWriting") : t("letterGen")}
                </button>
              </ClickSpark>
              {notEnough && (
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => handleGenerateLetter(true)}
                  className="px-5 py-2.5 rounded-full text-sm font-medium border cursor-pointer disabled:opacity-50"
                  style={{ borderColor: "var(--border-strong)", color: "var(--ink)" }}
                >
                  {t("letterMakeNow")}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-medium" style={{ color: "var(--ink-faint)" }}>
                {t("letterMeta", { n: letterCount })}{letterRange && " · "+letterRange}
              </p>
              <img src="/logo.png" alt="" width={34} height={34} className="rounded-lg opacity-85" aria-hidden="true" />
            </div>

            <div className="font-serif-editorial text-lg sm:text-[1.18rem] leading-[1.8] max-w-[64ch] space-y-4" style={{ color: "var(--ink)" }}>
              {letterText.split(/\n{2,}/).map((para, idx) => {
                // A one-line salutation is too short to wrap round a drop cap.
                const dropcap = idx === 0 && para.trim().length >= 80 && /^[A-Za-z]/.test(para.trim());
                return (
                  <p key={idx} className={`whitespace-pre-wrap ${dropcap ? "letter-dropcap" : ""}`}>
                    {para}
                  </p>
                );
              })}
            </div>

            {/* Tactile Read-aloud player with ElasticSlider */}
            {audioChunks.length > 0 && (
              <div className="rounded-2xl border surface-well p-4 flex flex-wrap items-center gap-3.5">
                <button
                  type="button"
                  onClick={togglePlay}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold cursor-pointer"
                  style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
                >
                  {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  {playing ? t("letterPause") || "Pause" : t("letterPlay") || "Listen"}
                </button>
                <ElasticSlider
                  min={0}
                  max={Math.max(1, totalDuration || 100)}
                  value={currentTime}
                  onChange={seekLetter}
                  ariaLabel={t("letterSeekAria") || "Playback progress"}
                />
                <span className="text-xs font-medium tabular-nums" style={{ color: "var(--ink-faint)" }}>
                  {fmtAudioTime(currentTime)}
                  {totalDuration > 0 ? ` / ${fmtAudioTime(totalDuration)}` : ""}
                </span>
                <audio
                  ref={audioRef}
                  preload="metadata"
                  onLoadedMetadata={handleAudioMetadata}
                  onTimeUpdate={() => {
                    const { idx, loaded, seekTo } = chunkRef.current;
                    if (!audioRef.current || !loaded || seekTo !== null) return;
                    setCurrentTime(chunkBase(durations, idx) + audioRef.current.currentTime);
                  }}
                  onPlay={() => setPlaying(true)}
                  onPause={() => {
                    // Fires at the end of every chunk too; onEnded handles that one.
                    if (!audioRef.current?.ended) setPlaying(false);
                  }}
                  onEnded={handleAudioEnded}
                />
              </div>
            )}

            {/* Letter action row */}
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <button
                type="button"
                disabled={generating}
                onClick={() => archivedView ? setReopen(x=>x+1) : handleGenerateLetter(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium border cursor-pointer"
                style={{ borderColor: "var(--border)", color: "var(--ink)" }}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {archivedView?t("backToThisWeek"):generating?t("letterWriting"):t("letterRegen")}
              </button>
              <button
                type="button"
                onClick={() => setShareOpen((v) => !v)}
                aria-expanded={shareOpen}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium border cursor-pointer"
                style={{
                  borderColor: shareOpen ? "var(--accent)" : "var(--border)",
                  backgroundColor: shareOpen ? "var(--accent-soft)" : "transparent",
                  color: shareOpen ? "var(--accent)" : "var(--ink)",
                }}
              >
                <Share2 className="w-3.5 h-3.5" />
                {t("shareBtn")}
              </button>
              <button
                type="button"
                onClick={() => printWeeklyLetter(letterText, letterRange, letterCount, lang, hasOnlySamples)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium border cursor-pointer"
                style={{ borderColor: "var(--border)", color: "var(--ink)" }}
              >
                <Printer className="w-3.5 h-3.5" />
                {t("exportPdf")}
              </button>
            </div>

            {/* Shareable PNG Card Studio */}
            {shareOpen && (
              <div
                className="rounded-2xl border p-5 space-y-4"
                style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
              >
                <h3 className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>
                  {t("shareTitle")}
                </h3>

                {sentences.length > 0 && (
                  <div className="space-y-1.5">
                    <label htmlFor="shareLineSelect" className="block text-xs font-medium" style={{ color: "var(--ink-soft)" }}>
                      {t("sharePickLine")}
                    </label>
                    <select
                      id="shareLineSelect"
                      value={shareLineIdx}
                      onChange={(e) => setShareLineIdx(Number(e.target.value))}
                      className="w-full rounded-xl border px-3 py-2 text-sm"
                      style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
                    >
                      {sentences.map((s, idx) => (
                        <option key={idx} value={idx}>
                          {s.slice(0, 90)}
                          {s.length > 90 ? "…" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <label className="inline-flex items-center gap-2 text-sm cursor-pointer" style={{ color: "var(--ink)" }}>
                  <input
                    id="shareHideNames"
                    type="checkbox"
                    checked={shareHideNames}
                    onChange={(e) => setShareHideNames(e.target.checked)}
                  />
                  <span>{t("shareHideNames")}</span>
                </label>

                <div className="max-w-xs mx-auto">
                  <canvas
                    ref={canvasRef}
                    width={1080}
                    height={1350}
                    role="img"
                    aria-label={t("shareCanvasAria")}
                    className="w-full h-auto rounded-xl border shadow-sm"
                    style={{ borderColor: "var(--border)" }}
                  />
                </div>

                <p className="text-xs text-center" style={{ color: "var(--ink-faint)" }}>
                  {t("sharePreviewNote")}
                </p>

                <div className="flex flex-wrap justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleDownloadCard}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-semibold cursor-pointer"
                    style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
                  >
                    <Download className="w-4 h-4" />
                    {t("shareDownload")}
                  </button>
                  <button
                    type="button"
                    onClick={handleNativeShare}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium border cursor-pointer"
                    style={{ borderColor: "var(--border)", color: "var(--ink)" }}
                  >
                    <Share2 className="w-4 h-4" />
                    {t("shareShare")}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {letterMsg && (
          <p role="status" className="text-xs" style={{ color: "var(--ink-soft)" }}>
            {letterMsg}
          </p>
        )}
      </section>

      {archiveError && <p role="status" className="text-sm">{t("savedLetterUnavailable")} <button type="button" className="underline" onClick={()=>setReopen(x=>x+1)}>{t("retry")}</button></p>}
      {history.length>0 && <details className="rounded-2xl border p-4" style={{borderColor:"var(--border)",background:"var(--surface)"}}>
        <summary className="cursor-pointer font-medium">{t("savedLetters")}</summary>
        <ul className="mt-3 space-y-1">{history.map((item,i)=><li key={item.week_start+":"+item.language+":"+i}><button type="button" disabled={generating}
          className="w-full text-left rounded-md px-2 py-2 hover:underline" onClick={()=>{ticket.current++;displayLetter(item);setArchivedView(true);letterHeadingRef.current?.focus();}}>
          {fmtDate(item.week_start||"",lang,{day:"numeric",month:"short",year:"numeric"})} – {fmtDate(item.week_end||"",lang,{day:"numeric",month:"short"})} · {item.language}
          {item.local_preview?" · "+t("templateLetter"):""}
        </button></li>)}</ul>
        {nextOffset!==null && <button type="button" className="mt-2 underline" onClick={()=>void fetchEarlier()}>{t("earlierLetters")}</button>}
      </details>}
      {/* Ask your diary */}
      <section
        className="rounded-3xl border p-6 sm:p-8 space-y-5"
        style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
      >
        <div>
          <h2 className="font-serif-editorial text-2xl font-normal" style={{ color: "var(--ink)" }}>
            {t("askTitle")}
          </h2>
          <p className="text-sm mt-1" style={{ color: "var(--ink-soft)" }}>
            {t("askHint")}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {askExamples.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => {
                setAskQuery(q);
                handleAskSubmit(undefined, q);
              }}
              className="px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer"
              style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)", color: "var(--ink-soft)" }}
            >
              {q}
            </button>
          ))}
        </div>

        <form onSubmit={(e) => handleAskSubmit(e)} className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search
              className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: "var(--ink-faint)" }}
            />
            <input
              type="text"
              maxLength={500}
              ref={askInputRef}
              value={askQuery}
              onChange={(e) => setAskQuery(e.target.value)}
              placeholder={t("askPlaceholder")}
              aria-label={t("askLabel")}
              className="w-full h-11 pl-10 pr-4 rounded-xl border text-sm"
              style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)", color: "var(--ink)" }}
            />
          </div>
          <button
            type="submit"
            disabled={asking || !askQuery.trim()}
            className="h-11 px-5 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
          >
            {asking ? t("askThinking") : t("askBtn")}
          </button>
          <button
            type="button"
            hidden={localOnly && !askRecording}
            onClick={toggleAskMic}
            disabled={asking}
            aria-pressed={askRecording}
            className="h-11 px-4 rounded-xl text-sm font-medium inline-flex items-center gap-1.5 border cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: askRecording ? "var(--record)" : "var(--bg)",
              borderColor: askRecording ? "var(--record)" : "var(--border)",
              color: askRecording ? "#FFFFFF" : "var(--ink)",
            }}
          >
            {askRecording ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-4 h-4" />}
            <span>{askRecording ? t("dictateStop") : t("askMic")}</span>
          </button>
        </form>

        {askResult && (
          <div
            className="rounded-2xl border p-5 space-y-3"
            style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
          >
            {askResult.sample_only && (
              <span
                className="inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-medium"
                style={{ backgroundColor: "var(--warm-soft)", color: "var(--warm-text)" }}
              >
                {t("sampleTag")}
              </span>
            )}
            <p className="text-sm sm:text-base leading-relaxed" style={{ color: "var(--ink)" }}>
              {askResult.no_match ? t("askNoMatch") : askResult.degraded ? t("keywordEvidence") : t("selectedEvidence")}
            </p>
            {askResult.citations && askResult.citations.length > 0 && (
              <div className="pt-2 border-t grid gap-2" style={{ borderColor: "var(--border)" }}>
                {askResult.citations.map((c) => (
                  <button
                    key={`${c.entry_id}-${c.quote}`}
                    type="button"
                    onClick={() => openEntryModal(c.entry_id,c.quote)}
                    className="px-4 py-3 rounded-xl text-left border cursor-pointer hover:underline"
                    style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--accent)" }}
                  >
                    <span className="block text-xs font-semibold mb-1">{fmtDate(c.entry_date, lang, { day: "numeric", month: "short", year: "numeric" })}</span>
                    {c.quote && <span className="block text-sm leading-relaxed" style={{ color: "var(--ink)" }}>“{c.quote}”</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
