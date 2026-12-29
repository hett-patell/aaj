import React, { useEffect, useState } from "react";
import { ArrowDown, ArrowRight, ArrowUpRight, BookOpen, Camera, Check, Copy, Github, Heart, LockKeyhole, Menu, Mic, Moon, Search, Sparkles, Sun, X } from "lucide-react";
import { useTheme } from "../hooks/useTheme";
import { detectScriptLang, langName } from "../data/languages";
import { SAMPLE_DAYS, findSampleEvidence, sampleLetter, type LetterLang, type SampleKey } from "../data/landingSamples";
import "../styles/landing.css";

const OPEN = "/#/today";
const REPO = "https://github.com/hett-patell/aaj";
const DEMO = "https://x.com/hett_pxtell/status/2136402963300290611";
const INSTALL_CMD = "git clone https://github.com/hett-patell/aaj.git";

function SectionHeading({ kicker, title, text }: { kicker: string; title: string; text: string }) {
  return <div className="ld-heading"><div><p className="ld-kicker">{kicker}</p><h2>{title}</h2></div><p>{text}</p></div>;
}

function SamplePicker({ value, onChange }: { value: SampleKey | null; onChange: (key: SampleKey) => void }) {
  return <div className="ld-switch" role="group" aria-label="Sample diary language">
    {SAMPLE_DAYS.map(day => <button key={day.key} type="button" lang={day.language} aria-pressed={value === day.key} onClick={() => onChange(day.key)}>{day.label}</button>)}
  </div>;
}
function DiaryDemo() {
  const [key, setKey] = useState<SampleKey>("gu");
  const [evidenceIndex, setEvidenceIndex] = useState(0);
  const day = SAMPLE_DAYS.find(d => d.key === key)!;
  const proof = day.evidence[evidenceIndex];
  const start = day.transcript.indexOf(proof.quote);
  return <article className="ld-demo" aria-label="Interactive diary example">
    <div className="ld-demo-top"><span><BookOpen size={17} /> Aaj <span className="ld-muted">/ Today</span></span><small className="ld-badge">● Sample diary</small></div>
    <div className="ld-demo-body">
      <div className="ld-demo-language"><p className="ld-kicker">Those exact words</p><SamplePicker value={key} onChange={k => { setKey(k); setEvidenceIndex(0); }} /></div>
      <div className="ld-wave-note"><Mic size={25} /><div className="ld-wave" aria-hidden="true">{Array.from({length: 29}, (_,i) => <i key={i} style={{ height: `${21 + ((i * 31 + i*i * 7) % 70)}%` }} />)}</div><small>Illustrative<br />voice capture</small></div>
      <div className="ld-transform"><span></span><Sparkles size={15} /> FROM SPEECH TO MEMORY <span></span></div>
      <div className="ld-entry">
        <div className="ld-entry-meta"><span>{day.date} · {day.label}</span><span className="ld-badge">{day.mood}</span></div>
        <h2 lang={day.language}>{day.title}</h2>
        <p lang={day.language} className="ld-transcript" aria-live="polite">{day.transcript.slice(0,start)}<mark>{proof.quote}</mark>{day.transcript.slice(start+proof.quote.length)}</p>
        <div className="ld-evidence-label"><span><Check size={14} /> EXACT SOURCE QUOTE</span><small>Tap a memory tag</small></div>
        <div className="ld-tags">{day.evidence.map((e,i) => <button key={e.name} type="button" aria-pressed={i===evidenceIndex} onClick={() => setEvidenceIndex(i)}>{e.name}</button>)}</div>
      </div>
    </div>
    <div className="ld-demo-bottom"><span><LockKeyhole size={13}/> Public sample only</span><a href="#sample-ask">Try remembering <ArrowRight size={16} /></a></div>
  </article>;
}

function ReflectionDemo() {
  const [query,setQuery] = useState("When did I see Rohan?");
  const [searched,setSearched] = useState(query);
  const [lang,setLang] = useState<LetterLang>("en");
  const [days,setDays] = useState<SampleKey[]>(["gu","hi","mix"]);
  const [letter,setLetter] = useState(() => sampleLetter(days,lang));
  const results = findSampleEvidence(searched);
  return <div className="ld-reflection-grid">
    <article id="sample-ask" className="ld-feature-card">
      <p className="ld-kicker"><Search size={15}/> 01 / ASK THE DIARY</p><h3>Find the moments you forgot.</h3>
      <p className="ld-muted">Search real quotes from the three sample memories. Ask about people, tea or walks, or try something that isn't here.</p>
      <form className="ld-search" onSubmit={e=>{e.preventDefault();setSearched(query.trim());}}>
        <label htmlFor="sampleQuestion" className="sr-only">Ask the sample diary</label>
        <input id="sampleQuestion" value={query} onChange={e=>setQuery(e.target.value)} placeholder="When did I see Rohan?" maxLength={150}/>
        <button className="ld-button ld-primary" disabled={!query.trim()}>Ask <ArrowRight size={15}/></button>
      </form>
      <div className="ld-example-prompts">{["Who called Baa?","When was I off my phone?","Did I go to Paris?"].map(q=><button key={q} type="button" onClick={()=>{setQuery(q);setSearched(q);}}>{q}</button>)}</div>
      <div className="ld-result" role="status" aria-live="polite">
        <strong>{results.length ? `${results.length} matching source${results.length===1?"":"s"}` : "No matching memory. Try a different question."}</strong>
        {results.map(({day,evidence})=><blockquote key={day.key+evidence.name}><p lang={day.language}>“{evidence.quote}”</p><cite>{day.date} · {evidence.name}</cite></blockquote>)}
      </div>
      <small className="ld-muted">Local keyword lookup over public samples, not an AI answer.</small>
    </article>
    <article id="sample-letter" className="ld-feature-card">
      <p className="ld-kicker"><Heart size={16}/> 02 / THE WEEK'S LETTER</p><h3>A little kindness from your own past.</h3>
      <p className="ld-muted">Choose which sample days to keep, then compose a short reflection using the exact source words.</p>
      <div className="ld-example-prompts" role="group" aria-label="Include memories in the reflection">{SAMPLE_DAYS.map(d=><button key={d.key} type="button" aria-pressed={days.includes(d.key)} onClick={()=>setDays(prev=>prev.includes(d.key)?prev.filter(k=>k!==d.key):[...prev,d.key])}>{d.date}</button>)}</div>
      <div className="ld-letter-controls"><label>Language <select value={lang} onChange={e=>setLang(e.target.value as LetterLang)}><option value="en">English</option><option value="gu">ગુજરાતી</option><option value="hi">हिन्दी</option></select></label><button type="button" className="ld-button ld-primary" disabled={!days.length} onClick={()=>setLetter(sampleLetter(days,lang))}>Compose letter <ArrowRight size={15}/></button></div>
      <div className="ld-paper" aria-live="polite">{letter.text}</div>
      <small className="ld-muted">Local source-based template; original quotes are not translated. Live weekly letters and voice are available in the diary when Sarvam is configured.</small>
    </article>
  </div>;
}

function Playground() {
  const [text,setText] = useState<string>(SAMPLE_DAYS[0].transcript);
  const sample = SAMPLE_DAYS.find(d=>d.transcript===text);
  const script = detectScriptLang(text);
  return <div className="ld-playground">
    <div><div className="ld-playground-top"><label htmlFor="ld-playground-text">Your words</label><SamplePicker value={sample?.key??null} onChange={k=>setText(SAMPLE_DAYS.find(d=>d.key===k)!.transcript)} /></div><textarea id="ld-playground-text" maxLength={1000} rows={6} value={text} onChange={e=>setText(e.target.value)} placeholder="Say it the way you speak…" /><small>Estimated dominant script: {script==="en-IN"?"Latin / Hinglish":script==="hi-IN"?"Devanagari":langName(script)} · {text.trim()?text.trim().split(/\s+/).length:0} words</small></div>
    <div className="ld-playground-sheet"><span className="ld-kicker"><BookOpen size={15}/> VERBATIM PREVIEW</span><h3>{sample?.title || text.trim() || "Your next memory"}</h3><p>{text || "Your words will appear here, unchanged."}</p><small>{sample?"Preset sample":"Unanalysed original text"}</small></div>
  </div>;
}

const stack = [
  ["01 / CAPTURE", "From words to memories.", [["Saaras", "Speech recognition for code-mixed audio."], ["Document AI", "Editable handwritten-page recognition."], ["Dictate", "Optional clean copy alongside original."]]],
  ["02 / UNDERSTAND", "Recall the things that matter.", [["Sarvam 105B", "Diary structure, source-based Ask and letters."], ["Prism", "A second opinion on mood."], ["Token Factory", "Semantic embeddings for search."]]],
  ["03 / REFLECT", "In your own voice and language.", [["Mayura", "Optional translation."], ["Bulbul", "Read a letter aloud."], ["Content Studio", "Optional consent-based dubbing."]]],
] as const;

export const LandingPage: React.FC = () => {
  const { resolvedTheme, cycleTheme } = useTheme();
  const [menu,setMenu] = useState(false);
  const [copy,setCopy] = useState<"ready"|"done"|"error">("ready");
  const logo = resolvedTheme === "dark" ? "/logo-nav-dark.svg" : "/logo-nav-light.svg";
  useEffect(()=>{ if(!menu)return; const close=(e:KeyboardEvent)=>{if(e.key==="Escape"){setMenu(false);document.getElementById("ld-menu-button")?.focus();}};window.addEventListener("keydown",close);return()=>window.removeEventListener("keydown",close);},[menu]);
  async function copyRepo(){try{await navigator.clipboard.writeText(INSTALL_CMD);setCopy("done");}catch{setCopy("error");}}
  return <div className="aaj-landing">
    <a className="ld-skip" href="#landing-main">Skip to content</a>
    <header className="ld-header"><div className="ld-wrap ld-navbar"><a href="#landing-main" aria-label="Aaj home"><img src={logo} onError={e=>{if(!e.currentTarget.src.endsWith("logo-nav.png"))e.currentTarget.src="/logo-nav.png";}} alt="Aaj" width={112} height={40}/></a><nav className="ld-nav" aria-label="Primary"><a href="#how-it-works">How it works</a><a href="#sample-ask">Try the demo</a><a href="#powered">Technology</a></nav><div className="ld-actions"><button type="button" className="ld-icon" onClick={cycleTheme} aria-label="Switch theme">{resolvedTheme==="dark"?<Sun size={19}/>:<Moon size={19}/>}</button><a className="ld-button ld-primary" href={OPEN}>Open Aaj <ArrowRight size={16}/></a><button id="ld-menu-button" type="button" className="ld-icon ld-menu-button" aria-label={menu?"Close menu":"Open menu"} aria-expanded={menu} aria-controls="ld-menu" onClick={()=>setMenu(!menu)}>{menu?<X size={20}/>:<Menu size={20}/>}</button></div></div><nav id="ld-menu" className="ld-mobile-menu" hidden={!menu} aria-label="Mobile navigation">{[["#how-it-works","How it works"],["#sample-ask","Try the demo"],["#powered","Technology"],["#privacy","Privacy"]].map(([href,label])=><a key={href} href={href} onClick={()=>setMenu(false)}>{label}</a>)}</nav></header>
    <main id="landing-main">
      <section className="ld-hero"><div className="ld-wrap ld-hero-grid"><div><p className="ld-kicker"><i className="ld-dot"/> THE DIARY THAT LISTENS · MADE FOR INDIA</p><h1>Your life,<br/>in your <em>own words.</em></h1><p className="ld-hero-lede">Say what's on your mind in whatever language feels like home. Aaj turns a minute of speech into a diary you can search, revisit and reflect on.</p><div className="ld-actions ld-hero-actions"><a href={OPEN} className="ld-button ld-primary">Record your day <ArrowRight size={19}/></a><a href="#sample-ask" className="ld-button ld-outline">Try a sample <ArrowDown size={18}/></a></div><p className="ld-note"><a href={DEMO} target="_blank" rel="noopener noreferrer">Watch the walkthrough <ArrowUpRight size={13}/></a> · No sign-up</p><div className="ld-languages"><div aria-hidden="true"><span>अ</span><span>અ</span><span>அ</span><span>Aa</span></div><p><strong>10 Indian languages + English.</strong><br/>Switch mid-sentence. Aaj follows you.</p></div></div><DiaryDemo/></div></section>
      <section className="ld-proof" aria-label="Product highlights"><div className="ld-wrap"><div><strong>11</strong><span>Languages, one diary.</span></div><div><strong>1 min</strong><span>A small daily ritual.</span></div><div><strong>0</strong><span>Accounts to create.</span></div><div><b><Sparkles size={18}/> Powered by Sarvam AI</b><span>Built for India.</span></div></div></section>
      <section className="ld-section ld-wrap" id="how-it-works"><SectionHeading kicker="THE DAILY RITUAL" title="Make a minute matter." text="Talk today. Find it tomorrow. See the shape of the year as it unfolds, one small memory at a time."/><div className="ld-journey">{[
        [Mic,"01 / CAPTURE","Speak, don't type.","Record a thought, type it, or scan a handwritten page. Original words remain yours."],
        [Search,"02 / REMEMBER","Ask yesterday.","Explore people, themes and moments with source quotes, rather than guessing what happened."],
        [Heart,"03 / REFLECT","Meet your past.","Read a weekly reflection or revisit small wins and the people who coloured your days."]
      ].map(([Icon,kicker,title,body])=>{const Glyph=Icon as typeof Mic;return <article className="ld-journey-card" key={String(kicker)}><p className="ld-kicker">{String(kicker)}</p><div className="ld-journey-art"><Glyph size={38} strokeWidth={1.3}/><span aria-hidden="true">· · ·</span></div><h3>{String(title)}</h3><p>{String(body)}</p></article>;})}</div></section>
      <section className="ld-section ld-tint"><div className="ld-wrap"><SectionHeading kicker="INTERACTIVE SAMPLE DIARY · NO API CREDITS" title="Try remembering." text="These are public, constructed sample entries. Search and compile an actual reflection locally; nothing here is sent to an AI service."/><ReflectionDemo/></div></section>
      <section className="ld-section ld-wrap" id="try"><SectionHeading kicker="THE LANGUAGE PLAYGROUND" title="Write like you talk." text="Type a thought or pick a sample. The preview keeps your words unchanged and runs entirely in your browser."/><Playground/><div className="ld-after"><span><LockKeyhole size={15}/> Local preview only, no transcription or AI analysis.</span><a href={OPEN} className="ld-button ld-primary">Open the real diary <ArrowRight size={15}/></a></div></section>
      <section className="ld-section ld-tint" id="powered"><div className="ld-wrap"><SectionHeading kicker="BUILT WITH SARVAM AI" title="Made for how India speaks." text="Nine products, each chosen for a real moment in your diary rather than an API checklist."/><div className="ld-stack">{stack.map(([label,title,products])=><article key={label}><p className="ld-kicker">{label}</p><h3>{title}</h3><ul>{products.map(([name,desc])=><li key={name}><div><strong>{name}</strong><span>{desc}</span></div><Check size={17}/></li>)}</ul></article>)}</div><p className="ld-muted ld-tech-note">Live features require Sarvam configuration and quota. Optional dubbing asks for explicit consent; Voice Agents groundwork is disabled by default and is not counted among the nine live integrations.</p></div></section>
      <section className="ld-section ld-wrap" id="privacy"><SectionHeading kicker="A DIARY IS PERSONAL" title="Yours, by design." text="Know where your words go, and what you can do with them."/><div className="ld-privacy"><article><LockKeyhole/><h3>No account required.</h3><p>Diary text is stored on the server under a random browser device ID. Keep its recovery code private; whoever has it may access the diary. Export and delete entries in Settings.</p></article><article><Camera/><h3>Your original words.</h3><p>Submitted text, sound and photos are processed by Sarvam when you use live AI. Aaj does not store page photos or successful recording audio. Failed recordings may stay on-device pending retry or deletion. Document AI content has an up-to-eight-day retention window.</p></article><article><Github/><h3>Public source.</h3><p>Read the code, review its privacy model or self-host Aaj yourself.</p><a href={REPO} target="_blank" rel="noopener noreferrer">Repository <ArrowUpRight size={15}/></a><button type="button" className="ld-copy" onClick={copyRepo}><Copy size={15}/> {copy==="done"?"Copied":copy==="error"?"Copy failed": "Copy clone command"}</button><code>{INSTALL_CMD}</code></article></div></section>
      <section className="ld-final"><div className="ld-wrap"><p className="ld-kicker">THERE'S NO RIGHT WAY TO JOURNAL.</p><h2>Just start with today.</h2><p>One thought. One minute. A memory that stays.</p><a href={OPEN} className="ld-button ld-primary">Open Aaj <ArrowRight size={18}/></a></div></section>
    </main>
    <footer className="ld-footer"><div className="ld-wrap"><div><img src={logo} onError={e=>{if(!e.currentTarget.src.endsWith("logo-nav.png"))e.currentTarget.src="/logo-nav.png";}} width={112} height={40} alt="Aaj"/><span>Team ShardListeners · Sarvam Year-End Hackathon</span></div><nav aria-label="Footer"><a href="#privacy">Privacy</a><a href={REPO} target="_blank" rel="noopener noreferrer">GitHub</a><a href={DEMO} target="_blank" rel="noopener noreferrer">Demo</a></nav></div></footer>
  </div>;
};
