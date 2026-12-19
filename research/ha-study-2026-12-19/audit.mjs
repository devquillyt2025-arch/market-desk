import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const dir=new URL('./',import.meta.url);let seed=14231;
const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const audit=[];
for(const name of ['NIFTY','NATURALGAS']){
 const raw=JSON.parse(await readFile(new URL(`${name}.json`,dir)));
 const trades=JSON.parse(await readFile(new URL(`${name}-trades.json`,dir)));
 const index=new Map(raw.candles.map(c=>[Date.parse(c[0]),c]));
 trades.forEach((t,i)=>{
  assert(index.get(t.entryAt)[5]>0,'entry must have actual volume');
  assert(index.get(t.exitAt)[5]>0,'exit must have actual volume');
  assert(!i||trades[i-1].exitAt<=t.entryAt,'positions cannot overlap');
  assert.equal(index.get(t.entryAt)[0].slice(0,10),index.get(t.exitAt)[0].slice(0,10),'no overnight position');
  assert(t.side*(t.target-t.entry)>=3*t.risk/raw.instrument.lot-1e-6);
 });
 const hold=trades.filter(t=>t.day>='2026-11-30');
 const days=[...new Set(raw.candles.filter(c=>c[0].slice(0,10)>='2026-11-30').map(c=>c[0].slice(0,10)))];
 const daily=days.map(day=>hold.filter(t=>t.day===day).reduce((s,t)=>s+t.net,0));
 const boot=Array.from({length:10000},()=>daily.reduce(s=>s+daily[Math.floor(random()*daily.length)],0)/daily.length).sort((a,b)=>a-b);
 audit.push({name,checks:'chronology, real-volume fills, no overlaps, no overnight, 3R targets passed',testSessions:days.length,meanDailyNet:daily.reduce((a,b)=>a+b,0)/daily.length,bootstrap95MeanDailyNet:[boot[250],boot[9749]],testNetWithoutBestDay:daily.reduce((a,b)=>a+b,0)-Math.max(...daily),gross:hold.reduce((s,t)=>s+t.gross,0),fees:hold.reduce((s,t)=>s+t.costs,0),net:hold.reduce((s,t)=>s+t.net,0),medianRiskPerLot:hold.map(t=>t.risk).sort((a,b)=>a-b)[Math.floor(hold.length/2)],exitReasons:hold.reduce((a,t)=>(a[t.reason]=(a[t.reason]??0)+1,a),{})});
}
await writeFile(new URL('audit.json',dir),JSON.stringify(audit,null,2));console.log(JSON.stringify(audit,null,2));
