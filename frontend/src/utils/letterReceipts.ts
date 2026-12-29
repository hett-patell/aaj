// Remember the choice and fingerprint, never copies of intimate words or audio.
import type { DiaryEntry, LetterResponse } from "../types/aaj";
import { buildLocalLetter } from "./entries";
import { getDeviceId, loadJSON, saveJSON } from "./storage";

const key=(owner:string)=> "aaj_letter_receipts_v1:"+owner;
type Receipt = {day:string; week:string; choice:string; sample:boolean; digest:string};
const rows=(owner:string):Receipt[]=>{
  const s=loadJSON<{owner:string;rows:Receipt[]}|null>(key(owner),null);
  return s?.owner===owner && Array.isArray(s.rows)?s.rows.slice(0,40):[];
};
async function digest(r:LetterResponse, entries:DiaryEntry[]) {
  const sources=entries.filter(e=>Boolean(e.is_sample)===Boolean(r.sample_only)
    && e.entry_date>=(r.week_start||"") && e.entry_date<=(r.week_end||""))
    .map(e=>JSON.stringify([e.entry_date,e.transcript])).sort();
  const value=JSON.stringify([r.letter,r.language,r.week_start,r.week_end,sources]);
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}
export function clearLetterReceipts(sampleOnly=false, owner=getDeviceId()){
  try {
    if(!sampleOnly)localStorage.removeItem(key(owner));
    else {saveJSON(key(owner),{owner,rows:rows(owner).filter(x=>!x.sample)});}
  }catch{ /* No words or audio are stored in receipts. */ }
}
export async function keepLocalLetter(owner:string,day:string,choice:string,r:LetterResponse,entries:DiaryEntry[],current:()=>boolean){
  if(!r.letter || !r.week_start)return false;
  try{
    const hash=await digest(r,entries);
    if(owner!==getDeviceId() || !current())return false;
    const item={day,choice,week:r.week_start,sample:Boolean(r.sample_only),digest:hash};
    return saveJSON(key(owner),{owner,rows:[item,...rows(owner).filter(x=>!(x.choice===choice && x.week===item.week && x.sample===item.sample))].slice(0,40)});
  }catch{return false;}
}
export async function recoverLocalLetters(owner:string,choice:string,entries:DiaryEntry[],sample:boolean){
  const result:LetterResponse[]=[];
  for(const x of rows(owner)){
    if(x.choice!==choice || x.sample!==sample || !/^\d{4}-\d{2}-\d{2}$/.test(x.day))continue;
    try{
      const r=buildLocalLetter(entries,choice,{includeSample:sample,force:true,today:x.day});
      if(r.letter && Boolean(r.sample_only)===sample && x.digest===await digest(r,entries))
        result.push({...r,local_preview:true});
    }catch{ /* Invalid receipts cannot open unrelated diary content. */ }
  }
  return result;
}
