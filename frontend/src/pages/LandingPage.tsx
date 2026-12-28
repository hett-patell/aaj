import React, { useEffect, useState } from "react";
import { Check, Copy, Menu, Mic, Moon, Pause, Play, Sun, X } from "lucide-react";
import { useTheme } from "../hooks/useTheme";
import { detectScriptLang, LANG_INFO } from "../data/languages";
import { BlurText } from "../components/bits/BlurText";
import { Magnet } from "../components/bits/Magnet";
import { SpotlightCard } from "../components/bits/SpotlightCard";

type SampleKey = "gu" | "hi" | "hinglish";

interface DemoDay {
  label: string;
  date: string;
  title: string;
  mood: string;
  langAttr: string;
  duration: string;
  transcript: string;
  chips: Array<{ label: string; quote: string }>;
  win: string;
  intent: string;
}

const DEMO_DAYS: Record<SampleKey, DemoDay> = {
  gu: {
    label: "Gujarati",
    date: "Saturday, 19 Dec",
    title: "બા નો ફોન, ગરમ દૂધ",
    mood: "Mixed",
    langAttr: "gu",
    duration: "0:52",
    transcript:
      "આજે સવારે બા નો ફોન આવ્યો, ઠંડી માં ગરમ દૂધ પીવાનું કીધું. ઓફિસ માં થોડું કામ હતું પણ સાંજે વોક પર ગયો. ઘર યાદ આવ્યું.",
    chips: [
      { label: "Baa", quote: "બા નો ફોન આવ્યો" },
      { label: "Home", quote: "ઘર યાદ આવ્યું" },
      { label: "Work", quote: "ઓફિસ માં થોડું કામ હતું" },
      { label: "Walk", quote: "સાંજે વોક પર ગયો" },
    ],
    win: "સાંજે વોક પર ગયો",
    intent: "રવિવારે બા ને વીડિયો કૉલ કરીશ",
  },
  hi: {
    label: "Hindi",
    date: "Sunday, 20 Dec",
    title: "सुबह की धूप और पापा से बात",
    mood: "Calm",
    langAttr: "hi",
    duration: "0:46",
    transcript:
      "आज सुबह छत पर बैठकर चाय पी। पापा ने नई किताब के बारे में पूछा। दोपहर थोड़ी थकान थी पर शाम तक मन हल्का हो गया।",
    chips: [
      { label: "Papa", quote: "पापा ने नई किताब के बारे में पूछा" },
      { label: "Chai", quote: "छत पर बैठकर चाय पी" },
      { label: "Rest", quote: "शाम तक मन हल्का हो गया" },
    ],
    win: "सुबह छत पर शांत समय बिताया",
    intent: "कल रात दस बजे तक फोन दूर रखना है",
  },
  hinglish: {
    label: "Hinglish",
    date: "Monday, 21 Dec",
    title: "Cutting chai with Rohan",
    mood: "Good",
    langAttr: "en",
    duration: "0:58",
    transcript:
      "Subah thoda heavy lag raha tha, headache bhi tha. Shaam ko Rohan ke saath cutting chai pi aur 20 minute bina phone ke baitha. Kal subah jaldi uthke walk jaana hai.",
    chips: [
      { label: "Rohan", quote: "Rohan ke saath cutting chai pi" },
      { label: "Off phone", quote: "20 minute bina phone ke baitha" },
      { label: "Tomorrow", quote: "Kal subah jaldi uthke walk jaana hai" },
    ],
    win: "20 minutes off phone",
    intent: "Morning walk tomorrow",
  },
};

const LETTERS: Record<"en" | "gu" | "hi", string> = {
  en: "This week had weight in the middle, yet you kept coming back to small anchors—a morning call with Baa, half an hour offline when the headache hit, and finishing what lingered before your walk.",
  gu: "આ અઠવાડિયાની વચ્ચે થોડો ભાર હતો, છતાં તમે નાની વાતોમાં શાંતિ શોધી લીધી — સવારે બા નો ફોન, માથું દુખતું હતું ત્યારે ફોનથી દૂર અડધો કલાક, અને વોક પહેલાં અધૂરું કામ પૂરું કર્યું.",
  hi: "इस हफ़्ते के बीच थोड़ा दबाव रहा, फिर भी आपने छोटे सहारों को थामे रखा — सुबह बा का फ़ोन, सिरदर्द में फ़ोन से दूर आधा घंटा, और शाम की सैर से पहले अटका काम पूरा करना।",
};

const INSTALL_CMD = `git clone https://github.com/hett-patell/aaj.git
cd aaj && pip install -r server/requirements.txt
cd frontend && npm install && npm run build && cd ..
uvicorn server.app:app --reload`;

function renderHighlighted(text: string, quote: string | null) {
  if (!quote) return text;
  const idx = text.indexOf(quote);
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="quote-highlight">{text.slice(idx, idx + quote.length)}</mark>
      {text.slice(idx + quote.length)}
    </>
  );
}

export const LandingPage: React.FC = () => {
  const { resolvedTheme, cycleTheme } = useTheme();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if ((e.key === "t" || e.key === "T") && !e.metaKey && !e.ctrlKey && !e.altKey) cycleTheme();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cycleTheme]);
  const [menuOpen, setMenuOpen] = useState(false);

  // Hero interactive diary sheet state
  const [heroKey, setHeroKey] = useState<SampleKey>("gu");
  const [activeQuote, setActiveQuote] = useState<string | null>(DEMO_DAYS.gu.chips[0].quote);
  const [simPlaying, setSimPlaying] = useState(false);
  const [simTick, setSimTick] = useState(0);

  // Spread 1: Ask toggle
  const [askMode, setAskMode] = useState<"hit" | "miss">("hit");

  // Spread 3: Letter toggle + simulated read-aloud
  const [letterLang, setLetterLang] = useState<"en" | "gu" | "hi">("en");
  const [letterPlaying, setLetterPlaying] = useState(false);
  const [letterProg, setLetterProg] = useState(0);

  // Playground
  const [sbPreset, setSbPreset] = useState<SampleKey>("gu");
  const [sbText, setSbText] = useState(DEMO_DAYS.gu.transcript);

  // Copy terminal command
  const [copiedCmd, setCopiedCmd] = useState(false);

  const heroDay = DEMO_DAYS[heroKey];

  useEffect(() => {
    setActiveQuote(DEMO_DAYS[heroKey].chips[0].quote);
    setSimPlaying(false);
  }, [heroKey]);

  useEffect(() => {
    if (!simPlaying) return;
    const id = window.setInterval(() => setSimTick((n) => n + 1), 160);
    const stop = window.setTimeout(() => setSimPlaying(false), 5000);
    return () => {
      window.clearInterval(id);
      window.clearTimeout(stop);
    };
  }, [simPlaying]);

  useEffect(() => {
    if (!letterPlaying) return;
    const id = window.setInterval(() => {
      setLetterProg((p) => {
        if (p >= 100) {
          setLetterPlaying(false);
          return 0;
        }
        return p + 3;
      });
    }, 180);
    return () => window.clearInterval(id);
  }, [letterPlaying]);

  const wordCount = sbText.trim() ? sbText.trim().split(/\s+/).length : 0;
  const detected = detectScriptLang(sbText);
  const detectedScript =
    detected === "en-IN"
      ? "English / Hinglish"
      : detected === "hi-IN"
      ? "Hindi / Marathi"
      : LANG_INFO[detected.split("-")[0]]?.name || detected;

  const handleCopyCmd = async () => {
    try {
      await navigator.clipboard.writeText(INSTALL_CMD);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="min-h-dvh flex flex-col">
      {/* Header */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          backgroundColor: "color-mix(in srgb, var(--bg) 90%, transparent)",
          borderColor: "var(--border)",
        }}
      >
        <div className="max-w-5xl mx-auto px-5 h-16 flex items-center justify-between gap-4">
          <a href="#top" className="inline-flex items-center gap-2">
            <span
              className="inline-flex items-center justify-center rounded-xl px-2 py-1 border"
              style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
            >
              <img src="/logo-nav.png" alt="Aaj" className="brand-logo h-7 w-auto" width={72} height={35} />
            </span>
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium" style={{ color: "var(--ink-soft)" }}>
            <a href="#how-it-works" className="hover:underline">How it works</a>
            <a href="#try" className="hover:underline">Try it</a>
            <a href="#privacy" className="hover:underline">Privacy</a>
            <a href="https://github.com/hett-patell/aaj" target="_blank" rel="noopener noreferrer" className="hover:underline">
              GitHub
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={cycleTheme}
              aria-label="Switch theme"
              className="w-9 h-9 rounded-lg border inline-flex items-center justify-center cursor-pointer"
              style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink-soft)" }}
            >
              {resolvedTheme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <a
              href="/#/today"
              className="px-4 py-2 rounded-full text-sm font-semibold"
              style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
            >
              Open Aaj
            </a>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Menu"
              aria-expanded={menuOpen}
              aria-controls="landingMenu"
              className="md:hidden w-9 h-9 rounded-lg border inline-flex items-center justify-center cursor-pointer"
              style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
            >
              {menuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <div id="landingMenu" className="md:hidden border-t px-5 py-4 flex flex-col gap-3 text-sm" style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}>
            <a href="#how-it-works" onClick={() => setMenuOpen(false)}>How it works</a>
            <a href="#try" onClick={() => setMenuOpen(false)}>Try it</a>
            <a href="#privacy" onClick={() => setMenuOpen(false)}>Privacy</a>
            <a href="https://github.com/hett-patell/aaj" target="_blank" rel="noopener noreferrer">GitHub</a>
          </div>
        )}
      </header>

      <main id="top" className="flex-1">
        {/* Hero + Living Diary Sheet */}
        <section className="hero-sunlight-wash">
        <div className="max-w-5xl mx-auto px-5 py-14 sm:py-20">
          <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-5">
              <p className="font-serif-editorial text-lg" style={{ color: "var(--accent)" }} lang="gu">
                બોલો. <span lang="hi">जियो.</span> <span lang="en">Remember.</span>
              </p>
              <h1 className="font-serif-editorial text-4xl sm:text-5xl font-normal leading-[1.12] tracking-tight" style={{ color: "var(--ink)" }}>
                <BlurText text="Speak your day, in every language you use." delay={55} />
              </h1>
              <p className="text-base sm:text-[1.06rem] leading-relaxed max-w-[54ch]" style={{ color: "var(--ink-soft)" }}>
                You think in Gujarati, work in English, joke in Hinglish, and call home in Hindi.
                Aaj gives you one record button instead of a blank page and a language picker.
                Talk for a minute and get your day back organised, with your exact words kept intact.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Magnet padding={40} magnetStrength={5}>
                  <a
                    href="/#/today"
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-full text-sm font-semibold"
                    style={{ background: "var(--orb-grad)", boxShadow: "var(--orb-shadow)", color: "#FFFFFF" }}
                  >
                    <Mic className="w-4 h-4" />
                    Open Aaj
                  </a>
                </Magnet>
                <a
                  href="#try"
                  className="px-5 py-3 rounded-full text-sm font-medium border surface-sheet"
                  style={{ color: "var(--ink)" }}
                >
                  Try a sample
                </a>
                <a
                  href="https://x.com/hett_pxtell/status/2136402963300290611"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm font-medium underline underline-offset-4 px-2"
                  style={{ color: "var(--ink-soft)" }}
                >
                  Watch demo
                </a>
              </div>

              <p className="text-xs leading-relaxed" style={{ color: "var(--ink-faint)" }}>
                Works in 10 Indian languages and English. No account needed. Days roll over at 4 am for late-night reflections.
              </p>
            </div>

            {/* Centerpiece: Interactive living diary page */}
            <SpotlightCard
              className="lg:col-span-6 rounded-3xl border surface-sheet p-5 sm:p-7"
              style={{ boxShadow: "var(--card-rim), var(--shadow-float)" }}
            >
            <article aria-label="Interactive diary entry sample" className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: "var(--border)" }}>
                <div className="flex items-center gap-1.5" role="tablist" aria-label="Sample language">
                  {(["gu", "hi", "hinglish"] as const).map((k) => {
                    const active = heroKey === k;
                    return (
                      <button
                        key={k}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setHeroKey(k)}
                        className="px-3 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors"
                        style={{
                          backgroundColor: active ? "var(--accent)" : "var(--bg)",
                          color: active ? "var(--accent-ink)" : "var(--ink-soft)",
                        }}
                      >
                        {DEMO_DAYS[k].label}
                      </button>
                    );
                  })}
                </div>
                <span className="text-xs" style={{ color: "var(--ink-faint)" }}>
                  {heroDay.date}
                </span>
              </div>

              {/* Voice playback strip */}
              <div
                className="rounded-2xl px-3.5 py-2.5 flex items-center gap-3 border"
                style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
              >
                <button
                  type="button"
                  onClick={() => setSimPlaying((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer shrink-0"
                  style={{ color: "var(--danger)" }}
                >
                  {simPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {simPlaying ? "Playing" : "Simulate voice note"}
                </button>
                <div className="flex-1 flex items-center justify-center gap-1 h-5" aria-hidden="true">
                  {Array.from({ length: 16 }).map((_, idx) => {
                    const h = simPlaying
                      ? 5 + ((Math.sin(simTick * 0.7 + idx * 0.9) + 1) * 7)
                      : 4 + (idx % 4) * 2.5;
                    return (
                      <span
                        key={idx}
                        className="w-1 rounded-full transition-[height] duration-150"
                        style={{
                          height: `${Math.round(h)}px`,
                          backgroundColor: simPlaying ? "var(--record)" : "var(--border-strong)",
                        }}
                      />
                    );
                  })}
                </div>
                <span className="text-xs tabular-nums" style={{ color: "var(--ink-faint)" }}>
                  {heroDay.duration}
                </span>
              </div>

              {/* Diary content */}
              <div className="space-y-3.5">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="font-serif-editorial text-2xl font-medium" style={{ color: "var(--ink)" }} lang={heroDay.langAttr}>
                    {heroDay.title}
                  </h2>
                  <span
                    className="px-2.5 py-0.5 rounded-full text-xs font-medium shrink-0"
                    style={{ backgroundColor: "var(--surface-2)", color: "var(--ink-soft)" }}
                  >
                    {heroDay.mood}
                  </span>
                </div>

                <p className="text-[0.96rem] leading-[1.72]" style={{ color: "var(--ink)" }} lang={heroDay.langAttr}>
                  {renderHighlighted(heroDay.transcript, activeQuote)}
                </p>

                <div className="space-y-1.5 pt-1">
                  <p className="text-xs" style={{ color: "var(--ink-faint)" }}>
                    Select a person or topic to highlight your exact words:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {heroDay.chips.map((ch) => {
                      const selected = activeQuote === ch.quote;
                      return (
                        <button
                          key={ch.label}
                          type="button"
                          onClick={() => setActiveQuote(selected ? null : ch.quote)}
                          className="px-3 py-1 rounded-full text-xs font-medium border cursor-pointer transition-colors"
                          style={{
                            backgroundColor: selected ? "var(--warm-soft)" : "var(--accent-soft)",
                            borderColor: selected ? "var(--warm)" : "transparent",
                            color: selected ? "var(--ink)" : "var(--accent)",
                          }}
                        >
                          {ch.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3 pt-2">
                  <div className="rounded-xl p-3 border" style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}>
                    <span className="block text-xs font-semibold mb-1" style={{ color: "var(--sage)" }}>
                      Small win
                    </span>
                    <p className="text-sm" style={{ color: "var(--ink)" }} lang={heroDay.langAttr}>
                      {heroDay.win}
                    </p>
                  </div>
                  <div className="rounded-xl p-3 border" style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}>
                    <span className="block text-xs font-semibold mb-1" style={{ color: "var(--accent)" }}>
                      For tomorrow
                    </span>
                    <p className="text-sm" style={{ color: "var(--ink)" }} lang={heroDay.langAttr}>
                      {heroDay.intent}
                    </p>
                  </div>
                </div>
              </div>
            </article>
            </SpotlightCard>
          </div>
        </div>
        </section>

        {/* Three quiet spreads */}
        <section id="how-it-works" className="border-t py-16 sm:py-20" style={{ borderColor: "var(--border)" }}>
          <div className="max-w-5xl mx-auto px-5 space-y-16 sm:space-y-24">
            {/* Spread 1: Ask */}
            <div className="grid lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-5 space-y-3">
                <h2 className="font-serif-editorial text-3xl font-normal" style={{ color: "var(--ink)" }}>
                  Ask your own memory, with receipts.
                </h2>
                <p className="text-sm sm:text-base leading-relaxed" style={{ color: "var(--ink-soft)" }}>
                  Search across scripts by meaning, or ask a question in plain English about a week you spoke in Gujarati.
                  Every answer cites the exact diary entry it came from. If nothing matches, Aaj tells you honestly instead of guessing.
                </p>
              </div>
              <div className="lg:col-span-7 rounded-2xl border p-5 sm:p-6 space-y-4" style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: "var(--border)" }}>
                  <span className="text-sm font-medium" style={{ color: "var(--ink)" }}>
                    Ask your diary
                  </span>
                  <div className="inline-flex rounded-full p-0.5 border" style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}>
                    {(["hit", "miss"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setAskMode(m)}
                        className="px-3 py-1 rounded-full text-xs font-medium cursor-pointer"
                        style={{
                          backgroundColor: askMode === m ? "var(--accent)" : "transparent",
                          color: askMode === m ? "var(--accent-ink)" : "var(--ink-soft)",
                        }}
                      >
                        {m === "hit" ? "Found in diary" : "Not in diary"}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="font-serif-editorial text-lg" style={{ color: "var(--ink)" }}>
                  {askMode === "hit"
                    ? "When did I last talk to Baa, and how was I feeling?"
                    : "Did I write anything about buying a bicycle last month?"}
                </p>
                <p className="text-sm leading-relaxed" style={{ color: "var(--ink-soft)" }}>
                  {askMode === "hit"
                    ? "You spoke with Baa on the morning of 19 December. She reminded you to drink warm milk in the cold, which made you miss home even though work was busy. You finished your pending task and went for an evening walk."
                    : "Nothing in your saved entries mentions buying a bicycle. Aaj won’t invent an answer when it isn’t in your diary."}
                </p>
                {askMode === "hit" && (
                  <p className="text-xs font-medium" style={{ color: "var(--accent)" }}>
                    From Saturday, 19 Dec — <span lang="gu">બા નો ફોન, ગરમ દૂધ</span>
                  </p>
                )}
              </div>
            </div>

            {/* Spread 2: Handwritten pages */}
            <div className="grid lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-7 lg:order-1 order-2 grid sm:grid-cols-2 gap-4">
                <div className="rounded-2xl border p-5 space-y-2" style={{ backgroundColor: "var(--surface-2)", borderColor: "var(--border)" }}>
                  <span className="text-xs font-medium" style={{ color: "var(--ink-faint)" }}>Notebook page</span>
                  <div className="font-serif-editorial italic text-base leading-8 space-y-1 pt-1" lang="gu" style={{ color: "var(--ink)" }}>
                    <p className="border-b pb-0.5" style={{ borderColor: "var(--border-strong)" }}>૨૨ ડિસેમ્બર —</p>
                    <p className="border-b pb-0.5" style={{ borderColor: "var(--border-strong)" }}>સવારની ચા બાલ્કનીમાં પીધી.</p>
                    <p className="border-b pb-0.5" style={{ borderColor: "var(--border-strong)" }}>પપ્પાએ નવી બુક મોકલી,</p>
                    <p>સાંજે શાંતિથી વાંચીશ.</p>
                  </div>
                </div>
                <div className="rounded-2xl border p-5 space-y-3" style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}>
                  <span className="text-xs font-medium" style={{ color: "var(--accent)" }}>Editable text</span>
                  <p className="text-sm leading-relaxed" lang="gu" style={{ color: "var(--ink)" }}>
                    ૨૨ ડિસેમ્બર — સવારની ચા બાલ્કનીમાં પીધી. પપ્પાએ નવી બુક મોકલી, સાંજે શાંતિથી વાંચીશ.
                  </p>
                  <p className="text-xs" style={{ color: "var(--ink-faint)" }}>
                    Ready to review before saving. Photo discarded.
                  </p>
                </div>
              </div>
              <div className="lg:col-span-5 lg:order-2 order-1 space-y-3">
                <h2 className="font-serif-editorial text-3xl font-normal" style={{ color: "var(--ink)" }}>
                  Paper notebooks belong here too.
                </h2>
                <p className="text-sm sm:text-base leading-relaxed" style={{ color: "var(--ink-soft)" }}>
                  Some days are better written with a pen. Snap a photo of a handwritten page in any of 10 Indian languages or English, review and edit the text before it saves, and keep your whole year in one place. The photo itself is never stored.
                </p>
              </div>
            </div>

            {/* Spread 3: Weekly letter */}
            <div className="grid lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-5 space-y-3">
                <h2 className="font-serif-editorial text-3xl font-normal" style={{ color: "var(--ink)" }}>
                  A quiet letter at the end of the week.
                </h2>
                <p className="text-sm sm:text-base leading-relaxed" style={{ color: "var(--ink-soft)" }}>
                  Every Sunday, Aaj gathers your week into a short, grounded reflection you can read in English, Gujarati, or Hindi—or listen to read aloud while you make tea.
                </p>
              </div>
              <div className="lg:col-span-7 rounded-2xl border p-5 sm:p-6 space-y-4" style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: "var(--border)" }}>
                  <span className="text-sm font-medium" style={{ color: "var(--ink)" }}>Week of 15 to 21 Dec</span>
                  <div className="inline-flex rounded-full p-0.5 border" style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}>
                    {(
                      [
                        { k: "en", label: "English" },
                        { k: "gu", label: "ગુજરાતી" },
                        { k: "hi", label: "हिन्दी" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.k}
                        type="button"
                        onClick={() => setLetterLang(opt.k)}
                        className="px-3 py-1 rounded-full text-xs font-medium cursor-pointer"
                        style={{
                          backgroundColor: letterLang === opt.k ? "var(--accent)" : "transparent",
                          color: letterLang === opt.k ? "var(--accent-ink)" : "var(--ink-soft)",
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="font-serif-editorial text-base sm:text-lg leading-[1.75]" style={{ color: "var(--ink)" }}>
                  {LETTERS[letterLang]}
                </p>
                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setLetterPlaying((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold border cursor-pointer"
                    style={{ borderColor: "var(--border)", color: "var(--ink)" }}
                  >
                    {letterPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    {letterPlaying ? "Pause" : "Play read-aloud"}
                  </button>
                  <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: "var(--surface-2)" }}>
                    <div className="h-full transition-all" style={{ width: `${letterProg}%`, backgroundColor: "var(--accent)" }} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Live local playground */}
        <section id="try" className="border-t py-16 sm:py-20" style={{ borderColor: "var(--border)", backgroundColor: "var(--surface-tint)" }}>
          <div className="max-w-5xl mx-auto px-5 space-y-6">
            <div className="max-w-xl space-y-2">
              <h2 className="font-serif-editorial text-3xl font-normal" style={{ color: "var(--ink)" }}>
                Try a messy, real sentence.
              </h2>
              <p className="text-sm sm:text-base" style={{ color: "var(--ink-soft)" }}>
                Pick a sample day or type your own mix of languages. Everything here runs locally in your browser.
              </p>
            </div>

            <div className="grid lg:grid-cols-12 gap-6">
              <div className="lg:col-span-6 rounded-2xl border p-5 space-y-3" style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}>
                <div className="flex gap-1.5">
                  {(["gu", "hi", "hinglish"] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => {
                        setSbPreset(k);
                        setSbText(DEMO_DAYS[k].transcript);
                      }}
                      className="px-3 py-1 rounded-full text-xs font-medium cursor-pointer"
                      style={{
                        backgroundColor: sbPreset === k ? "var(--accent)" : "var(--bg)",
                        color: sbPreset === k ? "var(--accent-ink)" : "var(--ink-soft)",
                      }}
                    >
                      {DEMO_DAYS[k].label}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={5}
                  maxLength={1000}
                  value={sbText}
                  onChange={(e) => setSbText(e.target.value)}
                  className="w-full rounded-xl border p-3.5 text-sm leading-relaxed"
                  style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)", color: "var(--ink)" }}
                />
                <div className="flex justify-between text-xs" style={{ color: "var(--ink-faint)" }}>
                  <span>Detected: {detectedScript}</span>
                  <span>{wordCount} words</span>
                </div>
              </div>

              <div className="lg:col-span-6 rounded-2xl border p-5 space-y-4 flex flex-col justify-between" style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}>
                <div className="space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="font-serif-editorial text-xl font-medium" style={{ color: "var(--ink)" }}>
                      {sbText.trim() === DEMO_DAYS[sbPreset].transcript
                        ? DEMO_DAYS[sbPreset].title
                        : sbText.trim().slice(0, 42) || "Untitled moment"}
                    </h3>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-medium" style={{ backgroundColor: "var(--surface-2)", color: "var(--ink-soft)" }}>
                      {DEMO_DAYS[sbPreset].mood}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed" style={{ color: "var(--ink-soft)" }}>
                    {sbText.trim() || "Start typing on the left to preview how Aaj keeps your words intact."}
                  </p>
                </div>

                <div className="pt-3 border-t" style={{ borderColor: "var(--border)" }}>
                  <a
                    href="/#/today"
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-semibold"
                    style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
                  >
                    Open Aaj to record yours
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Privacy & Self-hosting */}
        <section id="privacy" className="border-t py-16 sm:py-20" style={{ borderColor: "var(--border)" }}>
          <div className="max-w-5xl mx-auto px-5 grid lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-6 space-y-4">
              <h2 className="font-serif-editorial text-3xl font-normal" style={{ color: "var(--ink)" }}>
                Private by default, and easy to leave.
              </h2>
              <p className="text-sm sm:text-base leading-relaxed" style={{ color: "var(--ink-soft)" }}>
                A diary only works if you trust it. Aaj asks for no email, phone number, or account.
                Your voice recordings and notebook photos are processed for text and never kept as media files.
                Export everything as JSON, Markdown, or a printable PDF whenever you like, or erase the whole diary in one tap.
              </p>
              <ul className="space-y-2.5 text-sm" style={{ color: "var(--ink-soft)" }}>
                <li><strong style={{ color: "var(--ink)" }}>No sign-up.</strong> Your diary stays tied to this browser unless you choose to export it.</li>
                <li><strong style={{ color: "var(--ink)" }}>Verbatim grounding.</strong> People and topics are only kept when they match your exact words.</li>
                <li><strong style={{ color: "var(--ink)" }}>Powered by Sarvam.</strong> Built for Indian speech, handwriting, translation, and read-aloud across 10 Indian languages plus English.</li>
              </ul>
            </div>

            <div className="lg:col-span-6 rounded-2xl border p-5 sm:p-6 space-y-4" style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}>
              <div>
                <h3 className="font-serif-editorial text-xl font-medium" style={{ color: "var(--ink)" }}>
                  Run it on your own machine
                </h3>
                <p className="text-sm mt-1" style={{ color: "var(--ink-soft)" }}>
                  Open source and self-hostable with Python 3.11+, Node.js 20+ and ffmpeg.
                </p>
              </div>
              <div className="rounded-xl border overflow-hidden" style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}>
                <div className="px-3.5 py-2 border-b flex items-center justify-between text-xs" style={{ borderColor: "var(--border)", color: "var(--ink-faint)" }}>
                  <span>Terminal</span>
                  <button
                    type="button"
                    onClick={handleCopyCmd}
                    className="inline-flex items-center gap-1 font-medium cursor-pointer"
                    style={{ color: "var(--accent)" }}
                  >
                    {copiedCmd ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedCmd ? "Copied" : "Copy command"}
                  </button>
                </div>
                <pre className="p-3.5 text-xs font-mono-code overflow-x-auto leading-relaxed" style={{ color: "var(--ink)" }}>
                  {INSTALL_CMD}
                </pre>
              </div>
              <div className="flex flex-wrap gap-2.5">
                <a
                  href="/#/today"
                  className="px-5 py-2.5 rounded-full text-sm font-semibold"
                  style={{ backgroundColor: "var(--record)", color: "#FFFFFF" }}
                >
                  Open Aaj
                </a>
                <a
                  href="https://github.com/hett-patell/aaj"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-5 py-2.5 rounded-full text-sm font-medium border"
                  style={{ borderColor: "var(--border)", color: "var(--ink)" }}
                >
                  View source on GitHub
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t py-6 px-5 text-xs" style={{ borderColor: "var(--border)", color: "var(--ink-faint)" }}>
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="font-serif-editorial text-sm font-semibold mr-2" style={{ color: "var(--ink)" }}>Aaj</span>
            <span>Speak your day, in your language.</span>
          </div>
          <nav className="flex items-center gap-4">
            <a href="/#/today" className="hover:underline">Open Aaj</a>
            <a href="https://github.com/hett-patell/aaj" target="_blank" rel="noopener noreferrer" className="hover:underline">GitHub</a>
            <a href="https://x.com/hett_pxtell/status/2136402963300290611" target="_blank" rel="noopener noreferrer" className="hover:underline">Demo</a>
          </nav>
        </div>
      </footer>
    </div>
  );
};
