import test from 'node:test';
import assert from 'node:assert/strict';
import {barrier,indicators,simulate,MINUTE} from './monthly-engine.mjs';
test('a minute touching both stop and target takes the stop for either direction',()=>{
 assert.deepEqual(barrier({side:1,stop:99,target:103},{o:100,h:104,l:98}),{price:99,reason:'stop'});
 assert.deepEqual(barrier({side:-1,stop:101,target:97},{o:100,h:102,l:96}),{price:101,reason:'stop'});
});
test('a stop gap receives the worse real open',()=>{
 assert.equal(barrier({side:1,stop:99,target:103},{o:97,h:98,l:96}).price,97);
 assert.equal(barrier({side:-1,stop:101,target:97},{o:104,h:105,l:103}).price,104);
});
function fixture(){
 const start=Date.parse('2026-11-19T15:00:00+05:30');
 const rows=Array.from({length:451},(_,i)=>({t:start+i*MINUTE,day:'2026-11-19',minute:900+i,o:100,h:100.2,l:99.9,c:100,v:10}));
 return {rows,start};
}
test('fills use real next-minute prices and two net losses disable further entries',()=>{
 const {rows,start}=fixture(),signals=new Map();
 for(const offset of [60,62,64]){
  signals.set(start+offset*MINUTE,{day:'2026-11-19',end:start+offset*MINUTE,side:1,flip:true,two:false,c:100,atr:1});
  rows[offset].l=98;
 }
 const trades=simulate(rows,signals,{stopPct:1,rr:3});
 assert.equal(trades.length,2);assert.equal(trades[0].entry,100.10000000000001);
 assert(trades.every(t=>t.net<0&&t.entryAt>=t.signalEnd));
});
test('an entry gap greater than a quarter ATR skips the signal',()=>{
 const {rows,start}=fixture(),end=start+60*MINUTE;
 const signals=new Map([[end,{day:'2026-11-19',end,side:1,flip:true,c:99,atr:1}]]);
 assert.equal(simulate(rows,signals,{stopPct:1,rr:3}).length,0);
});
test('future candles cannot change previously completed HA signals',()=>{
 const {rows}=fixture();
 const past=indicators(rows.slice(0,300),5),future=rows.map((r,i)=>i>=300?{...r,o:200,h:210,l:190,c:205}:r);
 const full=indicators(future,5);
 for(const [time,signal] of past)assert.deepEqual(full.get(time),signal);
});
