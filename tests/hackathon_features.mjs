import assert from "node:assert/strict";
import fs from "node:fs";
import {normalizeEntry} from "../frontend/src/api/client.ts";
import {diaryDate} from "../frontend/src/utils/dates.ts";
import {buildYearRecap,recapYears,verifiedEvidence,recapShareSummary,recentDiaryMetrics} from "../frontend/src/utils/yearRecap.ts";
import {memoryPool,matchesLens,EMPTY_LENS,keywordMatches,lensCorpus,resolveLensResults,resolveMeaningMode,tagKey} from "../frontend/src/utils/memoryLens.ts";
import {buildRecapCardData,drawRecapPostcard,recapCardAlt} from "../frontend/src/utils/recapCard.ts";
import en from "../frontend/src/data/i18n/en.ts";
const wire=JSON.parse(fs.readFileSync(0,"utf8")),samples=wire.entries.map(normalizeEntry);
assert.ok(samples.length&&samples.every(e=>e.is_sample));
const sy=recapYears(samples,wire.today)[0],sr=buildYearRecap(samples,sy,wire.today);
assert.ok(sr.sample&&sr.entryCount>0&&sr.wins.length>0);
for(const win of sr.wins){assert.ok(samples.find(e=>e.id===win.proof.entryId).transcript.includes(win.proof.quote));}
const start=new Date(Date.parse(wire.today)-29*86400000).toISOString().slice(0,10);
assert.ok(recentDiaryMetrics(samples,start,wire.today).entryCount>0);
const own=(id,date,extra={})=>normalizeEntry({id,date,created_at:date+"T08:00:00Z",transcript:"બા સાથે ચા પીધી. Finished a walk.",language:"gu-IN",mood_label:"calm",people:[{name:"બા",quote:"બા સાથે"},{name:"Amma",quote:"false proof"}],themes:[{name:"family",quote:"બા સાથે ચા પીધી"}],win:"Finished a walk.",duration_ms:120000,...extra});
const a=own("a","2026-12-31"),b=own("b","2026-12-31",{language:"en-IN",transcript:"No tea today.",win:"invented",people:[],themes:[]}),c=own("c","2027-01-01");
const all=[...samples,a,b,c];
assert.deepEqual(memoryPool(all),[a,b,c]);assert.deepEqual(recapYears(all,"2026-12-31"),["2026"]);assert.deepEqual(recapYears(all,"2027-01-01"),["2027","2026"]);
const year=buildYearRecap(all,"2026","2027-01-01");assert.equal(year.sample,false);assert.equal(year.entryCount,2);assert.equal(year.dayCount,1);assert.ok(year.shortRange);assert.equal(year.wins.length,1);assert.equal(year.people.find(p=>p.name==="Amma"),undefined);
assert.equal(verifiedEvidence(a,"finished a walk."),undefined);assert.equal(buildYearRecap([],"2026","2026-12-31").entryCount,0);
const RealDate=Date;
for(const [utc,expected] of [["2026-12-31T22:29:59Z","2026-12-31"],["2026-12-31T22:30:00Z","2027-01-01"]]){globalThis.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[utc]));}};assert.equal(diaryDate(0),expected);}
globalThis.Date=RealDate;
const filters={...EMPTY_LENS,mood:"calm",language:"gu",person:tagKey("બા"),theme:"family"};
assert.ok(matchesLens(a,filters));assert.ok(!matchesLens(b,filters));assert.ok(!matchesLens(a,{...filters,person:"baa"}));assert.ok(keywordMatches(a,"ચા"));
assert.equal(resolveMeaningMode("keyword"),"fallback");assert.equal(resolveMeaningMode("semantic"),"semantic");
const pool=[a,b],run={mode:"semantic",corpus:lensCorpus(pool),ids:[b.id,a.id,samples[0].id]};assert.deepEqual(resolveLensResults(pool,"walk",run).entries.map(e=>e.id),["b","a"]);assert.equal(resolveLensResults([b],"walk",run).mode,"fallback");assert.deepEqual(resolveLensResults([b],"walk",run).entries,[]);
const many=own("many","2026-12-31",{people:Array.from({length:12},(_,i)=>({name:"Person "+i}))});
assert.deepEqual(recentDiaryMetrics([...samples,many,c],"2026-12-31","2026-12-31"),{entryCount:1,peopleCount:12,minutes:2});
const t=(k,vars)=>Object.entries(vars||{}).reduce((s,[key,v])=>s.replace("{"+key+"}",String(v)),en[k]||k),card=buildRecapCardData(year,"en",t),sampleCard=buildRecapCardData(sr,"en",t),preview=recapShareSummary(year,"31 Dec 2026",t,String);
for(const sensitive of ["Amma","બા","family","Finished a walk.","No tea today."]){assert.ok(!JSON.stringify(card).includes(sensitive));assert.ok(!preview.includes(sensitive));assert.ok(!recapCardAlt(card).includes(sensitive));}
assert.equal(card.metrics.length,4);assert.equal(sampleCard.sampleLabel,en.recapSample);assert.equal(card.sampleLabel,null);
const spoof=buildRecapCardData({...year,languages:[{code:"private-person-name",count:2}]},"en",t);assert.ok(!JSON.stringify(spoof).includes("private-person-name"));
const painted=[],fake={font:"",measureText:text=>({width:text.length*17}),fillText:text=>painted.push(text),createRadialGradient:()=>({addColorStop(){}})};
for(const fn of ["fillRect","beginPath","roundRect","rect","fill","stroke","save","restore","translate","rotate","arc"])fake[fn]=()=>{};
const canvas={width:0,height:0,getContext:()=>fake};
assert.ok(drawRecapPostcard(canvas,sampleCard));assert.deepEqual([canvas.width,canvas.height],[1080,1350]);assert.ok(painted.includes(en.recapSample));assert.ok(painted.includes(sampleCard.range));for(const l of sampleCard.languages)assert.ok(painted.includes(l.label));
