import React,{useEffect,useMemo,useRef,useState} from "react";
import { Download } from "lucide-react";
import { useAaj } from "../context/AajContext";
import { buildRecapCardData,drawRecapPostcard,POSTCARD_HEIGHT,POSTCARD_WIDTH,prepareRecapCardFonts,recapCardAlt } from "../utils/recapCard";
import type { Recap } from "../utils/yearRecap";
import { canvasToBlob } from "../utils/shareCard";
export const RecapPostcard:React.FC<{recap:Recap}>=({recap})=>{
  const {lang,t,showToast}=useAaj();const data=useMemo(()=>buildRecapCardData(recap,lang,t),[recap,lang,t]);
  const fingerprint=JSON.stringify(data),canvasRef=useRef<HTMLCanvasElement>(null);
  const [readyFor,setReadyFor]=useState<string|null>(null),[failed,setFailed]=useState(false),[saving,setSaving]=useState(false);
  const ready=readyFor===fingerprint;
  useEffect(()=>{let live=true;setFailed(false);const canvas=canvasRef.current;if(!canvas)return;void prepareRecapCardFonts(data).catch(()=>{}).then(()=>{if(!live)return;try{if(!drawRecapPostcard(canvas,data))throw Error();setReadyFor(fingerprint);}catch{setReadyFor(null);setFailed(true);}});return()=>{live=false;};},[data,fingerprint]);
  async function downloadCard(){if(!ready||!canvasRef.current||saving)return;setSaving(true);try{const blob=await canvasToBlob(canvasRef.current);if(!blob)throw Error();const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="aaj-keepsake-"+data.year+(data.sampleLabel?"-sample":"")+".png";document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);showToast(t("shareDone"));}catch{showToast(t("shareFailed"));}finally{setSaving(false);}}
  return <div className="space-y-3 min-w-0"><h4 className="font-serif-editorial text-xl" style={{color:"var(--ink)"}}>{t("recapPostcard")}</h4><div className="relative max-w-[430px] w-full mx-auto overflow-hidden rounded-xl border aspect-[4/5]" style={{backgroundColor:"#172225",borderColor:"var(--border)"}} aria-busy={!ready&&!failed}><canvas ref={canvasRef} width={POSTCARD_WIDTH} height={POSTCARD_HEIGHT} role="img" aria-label={recapCardAlt(data)} className="block w-full h-auto" style={{visibility:ready?"visible":"hidden"}}/>{!ready&&<p role="status" className="absolute inset-0 grid place-items-center text-center text-sm" style={{color:"#F5F3E9"}}>{t(failed?"shareFailed":"recapCardLoading")}</p>}</div><p className="text-xs" style={{color:"var(--ink-soft)"}}>{t("sharePreviewNote")}</p><button disabled={!ready||saving} onClick={()=>void downloadCard()} type="button" className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium cursor-pointer disabled:opacity-50" style={{backgroundColor:"var(--accent)",color:"var(--accent-ink)"}}><Download className="w-4 h-4" aria-hidden />{t("shareDownload")} · 1080 × 1350</button></div>;
};
