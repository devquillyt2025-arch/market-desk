// Research only. One-lot futures, real minute OHLC fills, no orders submitted.
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const dir = new URL('./', import.meta.url), MIN = 60000;
const split = '2026-11-30'; // Frozen before looking at strategy results.
const configs = ['flip','trend','pullback'].flatMap(kind => [2,3].map(rr => ({kind,rr})));
function aggregate(rows, width, start) {
  const map = new Map();
  for (const r of rows) {
    const bucket = r.t - ((r.minute-start)%width)*MIN;
    let b = map.get(bucket);
    if (!b) { b={...r,t:bucket,end:bucket+width*MIN,count:0}; map.set(bucket,b); }
    b.h=Math.max(b.h,r.h); b.l=Math.min(b.l,r.l); b.c=r.c; b.count++;
  }
  const bars=[...map.values()].filter(b=>b.count===width);
  let haOpen, haClose, atr, ema;
  bars.forEach((b,i)=>{
    const tr=Math.max(b.h-b.l,i?Math.abs(b.h-bars[i-1].c):0,i?Math.abs(b.l-bars[i-1].c):0);
    atr=i?atr+(tr-atr)/14:tr; ema=i?ema+(b.c-ema)*2/51:b.c;
    const nextOpen=i?(haOpen+haClose)/2:(b.o+b.c)/2;
    haOpen=nextOpen; haClose=(b.o+b.h+b.l+b.c)/4;
    b.color=haClose>=haOpen?1:-1;
    b.body=Math.abs(haClose-haOpen)/Math.max(1e-9,Math.max(b.h,haOpen)-Math.min(b.l,haOpen));
    b.atr=atr;b.ema=ema;
    let noise=0;for(let k=Math.max(1,i-9);k<=i;k++)noise+=Math.abs(bars[k].c-bars[k-1].c);
    b.er=i>=10&&noise?Math.abs(b.c-bars[i-10].c)/noise:0;
  });
  return bars;
}
function fee(inst, buy, sell) {
  const brokerage=60, turnover=(buy+sell)*inst.lot;
  // Conservative approximate exchange+SEBI rates, current STT/CTT and stamp duty.
  const exchange=turnover*(inst.name==='NIFTY'?0.00002:0.000022);
  return brokerage+exchange+(brokerage+exchange)*.18+sell*inst.lot*(inst.name==='NIFTY'?.0005:.0001)+buy*inst.lot*.00002;
}
function stats(trades) {
  let equity=0,peak=0,dd=0,pos=0,neg=0;
  for(const t of trades){equity+=t.net;peak=Math.max(peak,equity);dd=Math.max(dd,peak-equity);if(t.net>0)pos+=t.net;else neg-=t.net;}
  return {trades:trades.length,days:new Set(trades.map(t=>t.day)).size,winPct:trades.length?100*trades.filter(t=>t.net>0).length/trades.length:0,net:equity,profitFactor:neg?pos/neg:null,maxDrawdown:dd,meanR:trades.length?trades.reduce((s,t)=>s+t.net/t.risk,0)/trades.length:0};
}
function run(rows,inst,config,stress=1) {
  const nifty=inst.name==='NIFTY',start=nifty?555:540,flat=nifty?915:1350,last=nifty?855:1290,first=nifty?615:960;
  rows=rows.filter(r=>r.minute>=start&&r.minute<(nifty?930:1430));
  const five=aggregate(rows,5,start),thirty=aggregate(rows,30,start);
  const lookup=new Map(five.map((b,i)=>[b.end,i]));
  let hi=-1, position=null,day='',count=0,losses=0;const trades=[];
  const slippage=(nifty?1:.1)*stress;
  const round=(x,up)=>Math[up?'ceil':'floor']((x+(up?-1:1)*1e-8)/inst.tick)*inst.tick;
  const finish=(price,row,reason)=>{
    const p=position, exit=price-p.side*slippage;
    const gross=p.side*(exit-p.entry)*inst.lot;
    const costs=fee(inst,p.side===1?p.entry:exit,p.side===1?exit:p.entry);
    const t={...p,exit,exitAt:row.t,reason,gross,costs,net:gross-costs};trades.push(t);if(t.net<0)losses++;position=null;
  };
  for(let k=60;k<rows.length;k++){
    const r=rows[k];
    if(r.day!==day){if(position)finish(rows[k-1].c,rows[k-1],'data-end');day=r.day;count=0;losses=0;}
    while(hi+1<thirty.length&&thirty[hi+1].end<=r.t)hi++;
    const idx=lookup.get(r.t), b=idx===undefined?null:five[idx], prev=idx===undefined?null:five[idx-1];
    if(position&&r.v>0&&(r.minute>=flat||r.t-position.entryAt>=60*MIN||(b&&prev&&b.color===-position.side&&prev.color===-position.side)))finish(r.o,r,'time-or-color');
    if(!position&&b&&prev&&idx>=50&&r.minute>=first&&r.minute<=last&&count<3&&losses<2&&r.v>0){
      const side=b.color,flip=side!==prev.color;
      const liquid=rows.slice(k-60,k).filter(x=>x.v>0).length/60;
      let valid=flip&&b.day===r.day&&liquid>=.9&&Math.abs(r.o-b.c)<=.25*b.atr;
      if(config.kind!=='flip'){
        const h=thirty[hi],hp=thirty[hi-1];
        valid=valid&&hi>=50&&h.color===side&&hp.color===side&&(h.c-h.ema)*side>0&&(h.ema-thirty[hi-3].ema)*side>0&&b.er>=.3;
      }
      if(config.kind==='pullback'){
        let n=0;for(let j=idx-1;j>=0&&five[j].day===b.day&&five[j].color===-side;j--)n++;
        valid=valid&&n>=1&&n<=3&&b.body>=.5&&(side===1?b.c>prev.h:b.c<prev.l);
      }
      if(valid){
        const entry=round(r.o+side*slippage,side===1);
        const range=five.slice(idx-2,idx+1),structure=side===1?Math.min(...range.map(x=>x.l))-.1*b.atr:Math.max(...range.map(x=>x.h))+.1*b.atr;
        let distance=config.kind==='pullback'?Math.max(1.2*b.atr,(entry-structure)*side):1.5*b.atr;
        const stop=round(entry-side*distance,side===-1);distance=Math.abs(entry-stop);
        if(distance>0&&(config.kind==='flip'||(distance<=2.5*b.atr&&(fee(inst,entry,entry)/inst.lot+2*slippage)<=.15*distance))){
          const target=round(entry+side*distance*config.rr,side===1);
          position={day,side,entry,entryAt:r.t,signalEnd:b.end,stop,target,risk:distance*inst.lot};count++;
        }
      }
    }
    if(position&&r.v>0){
      const p=position;
      // Stop first if a minute hits both barriers; gap stops execute at worse open.
      if(p.side===1?r.l<=p.stop:r.h>=p.stop)finish(p.side===1?Math.min(r.o,p.stop):Math.max(r.o,p.stop),r,'stop');
      else if(p.side===1?r.h>=p.target:r.l<=p.target)finish(p.target,r,'target');
    }
  }
  if(position)finish(rows.at(-1).c,rows.at(-1),'data-end');
  for(const t of trades){assert(t.entryAt>=t.signalEnd);assert(t.exitAt>=t.entryAt);assert(t.risk>0);assert(Number.isFinite(t.net));}
  return trades;
}
const data={};
for(const name of ['NIFTY','NATURALGAS']){
  const raw=JSON.parse(await readFile(new URL(`${name}.json`,dir)));
  const rows=raw.candles.map(c=>({t:Date.parse(c[0]),day:c[0].slice(0,10),minute:Number(c[0].slice(11,13))*60+Number(c[0].slice(14,16)),o:c[1],h:c[2],l:c[3],c:c[4],v:c[5]}));
  assert(rows.every((r,i)=>Number.isFinite(r.t)&&r.h>=Math.max(r.o,r.c)&&r.l<=Math.min(r.o,r.c)&&(i===0||r.t>rows[i-1].t)));
  data[name]={inst:raw.instrument,rows};
}
const training=configs.map(config=>({config,markets:Object.entries(data).map(([name,{rows,inst}])=>({name,...stats(run(rows.filter(r=>r.day<split),inst,config))}))}));
// Select using training ONLY; require at least 15 trades per market; otherwise no winner.
const eligible=training.filter(x=>x.markets.every(m=>m.trades>=15));
const winner=eligible.sort((a,b)=>Math.min(...b.markets.map(m=>m.meanR))-Math.min(...a.markets.map(m=>m.meanR)))[0]??null;
// Freeze the proposed design independently of test performance if no eligible winner.
const selected=winner?.config??{kind:'pullback',rr:2};
const results={split,selected,selection: winner?'best worst-market training mean R (minimum 15 trades each)':'No eligible cross-market candidate; original pullback 2R design retained as unvalidated proposal',training,holdout:[],candidateHoldout:[]};
for(const [name,{rows,inst}] of Object.entries(data)){
 for(const config of configs){const trades=run(rows,inst,config).filter(t=>t.day>=split);results.candidateHoldout.push({name,config,...stats(trades)});}
 const trades=run(rows,inst,selected).filter(t=>t.day>=split);
 const stress=run(rows,inst,selected,2).filter(t=>t.day>=split);
 results.holdout.push({name,...stats(trades),doubleSlippage:stats(stress)});
 await writeFile(new URL(`${name}-trades.json`,dir),JSON.stringify(run(rows,inst,selected),null,2));
}
await writeFile(new URL('results.json',dir),JSON.stringify(results,null,2));
console.log(JSON.stringify(results,null,2));
