import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {indicators,simulate,stats} from './monthly-engine.mjs';
const dir=new URL('./',import.meta.url);
const raw=JSON.parse(await readFile(new URL('NATURALGAS.json',dir)));
const rows=raw.candles.map(c=>({t:Date.parse(c[0]),day:c[0].slice(0,10),minute:+c[0].slice(11,13)*60 + +c[0].slice(14,16),o:c[1],h:c[2],l:c[3],c:c[4],v:c[5]})).filter(r=>r.minute>=540&&r.minute<1435);
assert(rows.every((r,i)=>r.h>=Math.max(r.o,r.c)&&r.l<=Math.min(r.o,r.c)&&(!i||r.t>rows[i-1].t)));
const from='2026-11-19',to='2026-12-18',split='2026-12-07';
const timeframes=[1,3,5,10,15,30,60,240], stops=[.25,.5,.75,1,1.5,2],ratios=[1.5,2,3,4,5];
const cache=new Map(timeframes.map(tf=>[tf,indicators(rows,tf)]));
const results=[];
for(const tf of timeframes)for(const stopPct of stops)for(const rr of ratios){
  const config={tf,stopPct,rr};
  const training=simulate(rows,cache.get(tf),config,{from,to:'2026-12-04'});
  results.push({config,training:stats(training)});
}
// Selection uses only earlier sessions. This is retrospective: data were seen in earlier research.
const eligible=results.filter(r=>r.training.trades>=15&&r.training.days>=5&&r.training.net>0);
const selected=[...eligible].sort((a,b)=>b.training.meanR-a.training.meanR||b.training.net-a.training.net)[0]??null;
for(const row of results){
  const trades=simulate(rows,cache.get(row.config.tf),row.config,{from,to});
  row.full=stats(trades);row.later=stats(trades.filter(t=>t.day>=split));
}
const rank=[...results].sort((a,b)=>b.full.net-a.full.net);
const winner=rank[0];
const comparison=[];
for(const row of [winner,...(selected&&selected!==winner?[selected]:[])]){
  const trades=simulate(rows,cache.get(row.config.tf),row.config,{from,to});
  const stress=simulate(rows,cache.get(row.config.tf),row.config,{from,to,slippage:.2});
  const days=[...new Set(rows.filter(r=>r.day>=from&&r.day<=to).map(r=>r.day))];
  const daily=days.map(day=>({day,net:trades.filter(t=>t.day===day).reduce((s,t)=>s+t.net,0)}));
  const priceIndex=new Map(rows.map(r=>[r.t,r]));
  for(let i=0;i<trades.length;i++){
    const t=trades[i];assert(t.entryAt>=t.signalEnd&&t.exitAt>=t.entryAt);assert(priceIndex.get(t.entryAt).v>0&&priceIndex.get(t.exitAt).v>0);
    assert(priceIndex.get(t.entryAt).day===priceIndex.get(t.exitAt).day);assert(i===0||trades[i-1].exitAt<=t.entryAt);
  }
  const label=row===winner?'month-winner':'training-selected';
  await writeFile(new URL(`monthly-${label}-trades.json`,dir),JSON.stringify(trades,null,2));
  let seed=38167;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const boot=Array.from({length:10000},()=>daily.reduce(s=>s+daily[Math.floor(random()*daily.length)].net,0)/daily.length).sort((a,b)=>a-b);
  comparison.push({label,...row,doubleSlippage:stats(stress),laterDoubleSlippage:stats(stress.filter(t=>t.day>=split)),daily,bootstrap95DailyMean:[boot[250],boot[9749]],exitReasons:trades.reduce((a,t)=>(a[t.reason]=(a[t.reason]??0)+1,a),{}),netWithoutBestDay:row.full.net-Math.max(...daily.map(d=>d.net))});
}
const output={instrument:raw.instrument,from,to,split,sessions:new Set(rows.filter(r=>r.day>=from&&r.day<=to).map(r=>r.day)).size,grid:results.length,eligibleTraining:eligible.length,comparison,perTimeframe:timeframes.map(tf=>rank.find(r=>r.config.tf===tf)),topTen:rank.slice(0,10),all:results};
await writeFile(new URL('monthly-results.json',dir),JSON.stringify(output,null,2));
await writeFile(new URL('monthly-grid.csv',dir),['tf,stop_pct,rr,train_trades,train_net,later_trades,later_net,full_trades,full_net,profit_factor,max_drawdown,mean_net_r',...results.map(r=>[r.config.tf,r.config.stopPct,r.config.rr,r.training.trades,r.training.net,r.later.trades,r.later.net,r.full.trades,r.full.net,r.full.profitFactor,r.full.maxDrawdown,r.full.meanR].join(','))].join('\n'));
console.log(JSON.stringify({...output,all:undefined},null,2));
