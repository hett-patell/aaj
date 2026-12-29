import type { DiaryEntry } from "../types/aaj";
import { normTags } from "./entries";
import { memoryPool, memoryLanguage, tagKey } from "./memoryLens";

export type RecapEvidence = {quote:string;entryId:string;date:string};
export type RecapTag = {name:string;count:number;proof?:RecapEvidence};
export type RecapWin = {text:string;proof:RecapEvidence};
export function verifiedEvidence(entry:DiaryEntry,quote?:string):RecapEvidence|undefined {
  return typeof quote==="string"&&quote.trim()&&entry.transcript?.includes(quote)?{quote,entryId:entry.id,date:entry.entry_date}:undefined;
}
function realDate(iso:string):boolean {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(iso))return false;
  const date=new Date(iso+"T00:00:00Z");
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===iso;
}
export function recapYears(entries:DiaryEntry[],today:string){
  return [...new Set(memoryPool(entries).filter(e=>realDate(e.entry_date)&&e.entry_date<=today).map(e=>e.entry_date.slice(0,4)))].sort().reverse();
}
export function buildYearRecap(entries:DiaryEntry[],year:string,today:string){
  const pool=memoryPool(entries);
  const selected=pool.filter(e=>realDate(e.entry_date)&&e.entry_date.slice(0,4)===year&&e.entry_date<=today)
    .sort((a,b)=>b.entry_date.localeCompare(a.entry_date)||b.created_at.localeCompare(a.created_at));
  const days=new Set(selected.map(e=>e.entry_date));
  const first=selected.at(-1)?.entry_date,last=selected[0]?.entry_date;
  const languages=new Map<string,number>(), people=new Map<string,RecapTag>(), themes=new Map<string,RecapTag>();
  const wins:RecapWin[]=[];
  for(const entry of selected){
    const code=memoryLanguage(entry);languages.set(code,(languages.get(code)||0)+1);
    for(const [field,list] of [["people",people],["themes",themes]] as const){
      const seen=new Set<string>();
      for(const tag of normTags(entry[field])){
        // Exact proof is necessary before a person/theme contributes to the recap.
        const proof=verifiedEvidence(entry,tag.quote || tag.name);
        if(!proof)continue;
        const key=tagKey(tag.name), item=list.get(key)||{name:tag.name,count:0,proof};
        if(!seen.has(key))item.count++;
        seen.add(key);list.set(key,item);
      }
    }
    const seenWins=new Set<string>();
    for(const tag of normTags(entry.wins)){
      const proof=verifiedEvidence(entry,tag.quote||tag.name);
      if(proof&&!seenWins.has(tagKey(tag.name))){wins.push({text:tag.name,proof});seenWins.add(tagKey(tag.name));}
    }
  }
  const ranked=(list:Map<string,RecapTag>)=>Array.from(list.values()).sort((a,b)=>b.count-a.count);
  return {sample:pool.length>0&&pool.every(e=>e.is_sample),year,first,last,entryCount:selected.length,dayCount:days.size,
    shortRange:days.size<30||!first||!last||(Date.parse(last)-Date.parse(first))/86400000+1<90,
    languages:Array.from(languages,([code,count])=>({code,count})).sort((a,b)=>b.count-a.count),people:ranked(people),themes:ranked(themes),wins};
}
export type Recap=ReturnType<typeof buildYearRecap>;
export function recapShareSummary(recap:Recap,range:string,t:(key:string,vars?:Record<string,string|number>)=>string,num:(n:number)=>string){
  return ["Aaj · "+t(recap.shortRange?"recapSoFar":"recapTitle")+" · "+recap.year,recap.sample?t("recapSample"):"",range,
    t("recapEntryCount",{n:num(recap.entryCount)}),t("recapDayCount",{n:num(recap.dayCount)}),
    t("recapLanguageCount",{n:num(recap.languages.filter(l=>l.code!=="unknown").length)}),t("recapWinCount",{n:num(recap.wins.length)})].filter(Boolean).join("\n");
}
export function recentDiaryMetrics(entries:DiaryEntry[],start:string,end:string){
  const pool=memoryPool(entries).filter(e=>realDate(e.entry_date)&&e.entry_date>=start&&e.entry_date<=end);
  return {entryCount:pool.length,peopleCount:new Set(pool.flatMap(e=>normTags(e.people).map(t=>tagKey(t.name)))).size,
    minutes:pool.reduce((sum,e)=>sum+(typeof e.duration_ms==="number"&&Number.isFinite(e.duration_ms)&&e.duration_ms>0?e.duration_ms:0),0)/60000};
}
