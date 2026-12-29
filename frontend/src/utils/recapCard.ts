import type { UiLang } from "../data/i18n";
import { LANG_INFO } from "../data/languages";
import { fmtDate } from "./dates";
import type { Recap } from "./yearRecap";
export const POSTCARD_WIDTH=1080,POSTCARD_HEIGHT=1350;
type T=(key:string,vars?:Record<string,string|number>)=>string;
export function buildRecapCardData(recap:Recap,lang:UiLang,t:T){
  const num=(n:number)=>n.toLocaleString(LANG_INFO[lang]?.locale||"en-IN"),date=(iso:string)=>fmtDate(iso,lang,{day:"numeric",month:"short",year:"numeric"});
  const counts=new Map<string,number>();
  for(const item of recap.languages){const code=Object.hasOwn(LANG_INFO,item.code)?item.code:"unknown";if(Number.isFinite(item.count)&&item.count>0)counts.set(code,(counts.get(code)||0)+item.count);}
  return {year:/^\d{4}$/.test(recap.year)?recap.year:"",series:t("recapTitle"),title:t(recap.shortRange?"recapSoFar":"recapTitle"),
    range:recap.first&&recap.last?recap.first===recap.last?date(recap.first):date(recap.first)+" – "+date(recap.last):"",
    sampleLabel:recap.sample?t("recapSample"):null,metrics:[{label:t("recapEntries"),value:num(recap.entryCount)},{label:t("recapDays"),value:num(recap.dayCount)},{label:t("recapLanguages"),value:num([...counts.keys()].filter(c=>c!=="unknown").length)},{label:t("recapWins"),value:num(recap.wins.length)}],
    languageTitle:t("recapLanguageBreakdown"),languages:[...counts].map(([code,count])=>({label:code==="unknown"?t("recapUnknownLanguage"):LANG_INFO[code].name,count,value:num(count)})).sort((a,b)=>b.count-a.count),footer:t("shareCardFooter")};
}
export type RecapCardData=ReturnType<typeof buildRecapCardData>;
export function recapCardAlt(data:RecapCardData){return ["Aaj",data.title,data.year,data.sampleLabel,data.range,...data.metrics.map(x=>x.label+": "+x.value),data.languageTitle,...data.languages.map(x=>x.label+": "+x.value)].filter(Boolean).join(" · ");}
const INDIC='"Noto Serif Gujarati","Noto Serif Devanagari","Hind Vadodara","Noto Sans Devanagari","Noto Sans Bengali","Noto Sans Tamil","Noto Sans Telugu","Noto Sans Kannada","Noto Sans Malayalam","Noto Sans Gurmukhi","Noto Sans Oriya"';
const SERIF='"Newsreader",'+INDIC+',Georgia,serif',SANS='"Plus Jakarta Sans",'+INDIC+',sans-serif';
export async function prepareRecapCardFonts(data:RecapCardData){if(!document.fonts)return;let timer=0;await Promise.race([Promise.allSettled([document.fonts.load("500 58px "+SERIF,data.title),document.fonts.load("600 28px "+SANS,recapCardAlt(data))]),new Promise<void>(resolve=>{timer=window.setTimeout(resolve,1500);})]);if(timer)window.clearTimeout(timer);}
export function drawRecapPostcard(canvas:HTMLCanvasElement,data:RecapCardData):boolean{
  canvas.width=POSTCARD_WIDTH;canvas.height=POSTCARD_HEIGHT;const ctx=canvas.getContext("2d");if(!ctx)return false;
  const c=ctx,bg="#101719",paper="#172225",rule="#344649",ink="#F5F3E9",muted="#BACAC8",accent="#86DACB",warm="#E8C182",tile="#202F31";
  const colors=["#85DACB","#E8C182","#61BBAF","#B6E2D7","#9FBD91","#BEADDB","#5C9D99","#D49C77","#D2E9C3","#B8CEDB","#E6D0A3","#879EA8"];
  const box=(x:number,y:number,w:number,h:number,r:number,fill:string,stroke?:string)=>{c.beginPath();if(typeof c.roundRect==="function")c.roundRect(x,y,w,h,r);else c.rect(x,y,w,h);c.fillStyle=fill;c.fill();if(stroke){c.strokeStyle=stroke;c.lineWidth=2;c.stroke();}};
  const txt=(value:string,x:number,y:number,w:number,size:number,family:string,color:string,align:CanvasTextAlign="left")=>{let n=size;c.font="500 "+n+"px "+family;while(c.measureText(value).width>w&&n>14)c.font="500 "+(--n)+"px "+family;c.textAlign=align;c.fillStyle=color;c.fillText(value,x,y,w);c.textAlign="left";};
  c.textBaseline="alphabetic";c.fillStyle=bg;c.fillRect(0,0,1080,1350);
  const halo=c.createRadialGradient(965,80,0,965,80,620);halo.addColorStop(0,"#244344");halo.addColorStop(1,bg);c.fillStyle=halo;c.fillRect(0,0,1080,540);
  box(42,42,996,1266,28,paper,rule);
  const left=94,right=986,width=892;
  txt("Aaj",left,126,104,54,SERIF,accent);if(data.title!==data.series)txt(data.series,left+118,120,410,25,SANS,muted);
  if(data.sampleLabel){box(right-284,80,284,57,27,"#293634",warm);txt(data.sampleLabel,right-142,116,246,25,SANS,warm,"center");}
  c.fillStyle=rule;c.fillRect(left,156,width,2);
  c.save();c.translate(right-150,285);for(const [angle,dx] of [[-.16,-45],[.07,0],[.24,45]]){c.save();c.translate(dx,-32);c.rotate(angle);box(-47,-76,94,152,10,tile,"#537473");c.fillStyle="#537473";[-43,-24,-5,14].forEach(y=>c.fillRect(-30,y,60,2));c.restore();}c.restore();
  txt(data.year,left,309,655,142,SERIF,accent);txt(data.title,left,392,width,62,SERIF,ink);txt(data.range,left,438,width,28,SANS,muted);
  const tileWidth=(width-20)/2;
  data.metrics.slice(0,4).forEach((item,i)=>{const x=left+i%2*(tileWidth+20),y=476+Math.floor(i/2)*142;box(x,y,tileWidth,124,18,tile,rule);c.fillStyle=i===3?warm:accent;c.fillRect(x+22,y+18,4,26);txt(item.value,x+40,y+67,tileWidth-74,62,SERIF,ink);txt(item.label,x+40,y+101,tileWidth-74,26,SANS,muted);});
  txt(data.languageTitle,left,801,width,34,SERIF,ink);box(left,822,width,15,7,rule);const total=data.languages.reduce((n,x)=>n+x.count,0);
  if(total){let cursor=left;data.languages.forEach((item,i)=>{const w=width*item.count/total;c.fillStyle=colors[i%colors.length];c.fillRect(cursor,822,w,15);cursor+=w;});}
  data.languages.slice(0,12).forEach((item,i)=>{const x=left+i%2*(tileWidth+20),y=878+Math.floor(i/2)*47;c.fillStyle=colors[i%colors.length];c.beginPath();c.arc(x+8,y-8,7,0,2*Math.PI);c.fill();txt(item.label,x+25,y,tileWidth-116,25,SANS,ink);txt(item.value,x+tileWidth-8,y,76,25,SANS,accent,"right");});
  c.fillStyle=rule;c.fillRect(left,1201,width,2);txt("Aaj",left,1260,88,40,SERIF,accent);txt(data.footer,left+92,1257,width-96,23,SANS,muted);return true;
}
