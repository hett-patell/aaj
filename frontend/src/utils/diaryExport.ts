import type { DiaryEntry } from "../types/aaj";
type Format = "json" | "md";
type Row = Record<string, unknown>;
export interface ExportSnapshot extends Row { entries: Row[]; weekly_letters?: Row[] }

/** Translate pending/client rows into the server export's public shape. Never copy local queue internals. */
function localRow(e: DiaryEntry): Row {
  const text = (v: string | {text:string} | undefined) => typeof v === "string" ? v : v?.text ?? "";
  return {id:e.id, date:e.entry_date, diary_date:e.entry_date, created_at:e.written_at||e.created_at,
    transcript:e.transcript, language:e.language||"", title:e.title||"", summary:e.summary||"",
    mood_label:e.mood||"mixed", mood_score:e.mood_score??0, people:e.people||[], themes:e.themes||[],
    win:text(e.wins?.[0]), intention:text(e.intentions?.[0]), is_sample:false, client_id:e.client_id||null,
    source:e.source||"text", duration_ms:e.duration_ms??null, clean_copy:e.clean_copy||"",
    clean_corrections:e.clean_corrections||[], ...(e.is_local ? {pending_sync:true} : {})};
}
export function mergePending(doc: ExportSnapshot, pending: DiaryEntry[]): ExportSnapshot {
  const items=doc.entries.filter(r=>!r.is_sample);
  const ids=new Set(items.map(r=>String(r.id)));
  const clients=new Set(items.map(r=>r.client_id).filter(Boolean));
  for(const e of pending){
    if(e.is_sample||ids.has(e.id)||(e.client_id && clients.has(e.client_id))) continue;
    items.push(localRow(e));ids.add(e.id);if(e.client_id)clients.add(e.client_id);
  }
  items.sort((a,b)=>String(a.date||"").localeCompare(String(b.date||""))||String(a.created_at||"").localeCompare(String(b.created_at||"")));
  return {...doc,entries:items};
}
function asBlob(doc:ExportSnapshot,format:Format):Blob {
  if(format==="json")return new Blob([JSON.stringify(doc,null,2)],{type:"application/json"});
  const lines=["# Aaj — diary export",""];
  if(doc.partial) lines.push("Partial export: only entries available in this tab are included.","");
  for(const e of doc.entries){
    lines.push("## "+e.date+" — "+(e.title||"Untitled"),"*"+(e.language||"")+" · "+(e.mood_label||"mixed")+(e.pending_sync?" · pending sync":"")+"*","",String(e.transcript||""),"");
    if(e.clean_copy) lines.push("**Clean copy:**", "", String(e.clean_copy), "");
    if(e.win) lines.push("**Win:** "+e.win,"");
    if(e.intention) lines.push("**Intention:** "+e.intention,"");
  }
  for(const w of doc.weekly_letters??[]) lines.push("## Weekly letter · "+w.week_start+" – "+w.week_end+" · "+w.lang,"",String(w.letter||""),"");
  return new Blob([lines.join("\n")],{type:"text/markdown"});
}
export async function prepareDiaryExport(format:Format, visible:DiaryEntry[], pending:DiaryEntry[], fetchBlob:(format:Format)=>Promise<Blob>) {
  try {
    // Pass untouched upstream exports when no local entries need merging (including future fields).
    if(!pending.length) return {blob:await fetchBlob(format),partial:false};
    const doc=JSON.parse(await (await fetchBlob("json")).text()) as ExportSnapshot;
    if(!Array.isArray(doc.entries)) throw new Error("Incomplete export");
    return {blob:asBlob(mergePending(doc,pending),format),partial:false};
  } catch {
    // No sample-only or empty "backup" in place of an unavailable full diary.
    const snapshot=mergePending({app:"Aaj",exported_at:new Date().toISOString(),partial:true,entries:[]},[...visible.filter(e=>!e.is_local),...pending]);
    if(!snapshot.entries.length) return null;
    return {blob:asBlob(snapshot,format),partial:true};
  }
}
