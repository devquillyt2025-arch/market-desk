export const MINUTE = 60000;
export const LOT = 1250;
export const TICK = .1;
export function fees(buy,sell){
  const turnover=(buy+sell)*LOT, brokerage=60, exchange=turnover*.000022;
  return brokerage+exchange+.18*(brokerage+exchange)+sell*LOT*.0001+buy*LOT*.00002;
}
const round=(x,up)=>Math[up?'ceil':'floor']((x+(up?-1:1)*1e-8)/TICK)*TICK;
export function indicators(rows,tf){
  const map=new Map();
  for(const r of rows){
    const t=r.t-((r.minute-540)%tf)*MINUTE;
    let b=map.get(t);
    if(!b){b={...r,t,end:t+tf*MINUTE,count:0};map.set(t,b);}
    b.h=Math.max(b.h,r.h);b.l=Math.min(b.l,r.l);b.c=r.c;b.count++;
  }
  const bars=[...map.values()].filter(b=>b.count===tf);
  let ho,hc,atr;
  const signals=new Map();
  bars.forEach((b,i)=>{
    const tr=Math.max(b.h-b.l,i?Math.abs(b.h-bars[i-1].c):0,i?Math.abs(b.l-bars[i-1].c):0);
    atr=i?atr+(tr-atr)/14:tr;
    ho=i?(ho+hc)/2:(b.o+b.c)/2;hc=(b.o+b.h+b.l+b.c)/4;
    b.side=hc>=ho?1:-1;b.atr=atr;
    if(i>=50)signals.set(b.end,{...b,flip:bars[i-1].side!==b.side,two:bars[i-1].side===b.side});
  });
  return signals;
}
export function barrier(position,row){
  const p=position;
  if(p.side===1?row.l<=p.stop:row.h>=p.stop)return {price:p.side===1?Math.min(row.o,p.stop):Math.max(row.o,p.stop),reason:'stop'};
  if(p.side===1?row.h>=p.target:row.l<=p.target)return {price:p.target,reason:'target'};
  return null;
}
export function simulate(rows,signals,config,{from='2026-11-19',to='2026-12-18',slippage=.1}={}){
  const trades=[];let pos=null,day='',count=0,losses=0,pending=null,opposing=false;
  let recentVolume=0;
  function exit(price,row,reason){
    const fill=price-pos.side*slippage;
    const cost=fees(pos.side===1?pos.entry:fill,pos.side===1?fill:pos.entry);
    const gross=pos.side*(fill-pos.entry)*LOT;
    const trade={...pos,exit:fill,exitAt:row.t,reason,cost,gross,net:gross-cost};
    trades.push(trade);if(trade.net<0)losses++;pos=null;opposing=false;
  }
  for(let k=0;k<rows.length;k++){
    const r=rows[k];
    if(k)recentVolume+=Number(rows[k-1].v>0);
    if(k>60)recentVolume-=Number(rows[k-61].v>0);
    if(r.day<from||r.day>to)continue;
    if(day!==r.day){
      if(pos)throw new Error('Unclosed position at session boundary');
      day=r.day;count=0;losses=0;pending=null;opposing=false;
    }
    const s=signals.get(r.t);
    if(s&&pos)opposing=s.two&&s.side===-pos.side;
    if(pos&&r.v>0){
      // Existing protective stop takes precedence over a colour exit on an opening gap.
      if(pos.side===1?r.o<=pos.stop:r.o>=pos.stop)exit(r.o,r,'gap-stop');
      else if(r.minute>=1350||opposing)exit(r.o,r,r.minute>=1350?'session-close':'two-opposite');
    }
    if(s?.flip&&s.day===r.day)pending=s;
    if(pending&&r.t-pending.end>=MINUTE)pending=null; // execute only in first minute after signal
    if(!pos&&pending&&r.minute>=960&&r.minute<=1290&&count<3&&losses<2&&r.v>0){
      const signal=pending;pending=null;
      if(recentVolume>=54&&Math.abs(r.o-signal.c)<=.25*signal.atr){
        const side=signal.side,entry=round(r.o+side*slippage,side===1);
        const stop=round(entry*(1-side*config.stopPct/100),side===-1);
        const distance=Math.abs(entry-stop),target=round(entry+side*distance*config.rr,side===1);
        pos={day,side,entry,entryAt:r.t,signalEnd:signal.end,stop,target,risk:distance*LOT};count++;
      }
    }
    if(pos&&r.v>0){const hit=barrier(pos,r);if(hit)exit(hit.price,r,hit.reason);}
  }
  if(pos)throw new Error('Unclosed terminal position');
  return trades;
}
export function stats(trades){
  let net=0,peak=0,dd=0,winning=0,losing=0;
  for(const t of trades){net+=t.net;peak=Math.max(peak,net);dd=Math.max(dd,peak-net);if(t.net>0)winning+=t.net;else losing-=t.net;}
  return {trades:trades.length,days:new Set(trades.map(t=>t.day)).size,net,winPct:trades.length?100*trades.filter(t=>t.net>0).length/trades.length:0,profitFactor:losing?winning/losing:null,maxDrawdown:dd,meanR:trades.length?trades.reduce((s,t)=>s+t.net/t.risk,0)/trades.length:0};
}
