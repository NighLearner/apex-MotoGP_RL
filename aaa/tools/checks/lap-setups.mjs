// Run from aaa with node tools/checks/lap-setups.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { balanced, fields, presets, setupXml, encodeSetup, decodeSetup } from '../../src/setups.js';
import { cleanLapInfo } from '../../server/open.mjs';
import { loadTorcs } from '../../src/torcsCar.js';
import { buildTrack } from '../../src/track.js';
import { awdXml } from '../../src/phys.js';
import { boardHtml } from '../../src/boardview.js';

const base=readFileSync('public/torcs/apex-f1.xml','utf8');
const sample=[11,7,65,9,7,56,95];
assert.deepEqual(decodeSetup(encodeSetup(sample)),sample);
assert.equal(decodeSetup('BGP1-11-7-65-9-7-56-900'),null);
for(const setup of [null, [], 'max', [...sample,1], ...fields.flatMap(([,lo,hi],i)=>[lo-1,hi+1,lo+.1,'1'].map(x=>sample.with(i,x)))]){
  assert.equal(cleanLapInfo({setup},85),null);
  assert.equal(setupXml(base,setup),base);
}
const info=cleanLapInfo({setup:[...sample],s:[27,28,30]},85);
assert.deepEqual(info,{setup:sample,s:[27,28,30]});
const rows=[{handle:'Driver',time:85,info},{handle:'Legacy',time:87}];
const table=boardHtml({rows,teams:[],setups:true});
assert.equal(table.match(/data-lap-setup/g).length,1);
assert(!boardHtml({rows,teams:[]}).includes('data-lap-setup'));
const straight = buildTrack({ width: 16, pts: [[0, -2000, 0], [0, 0, 0], [0, 2000, 0], [0, 4000, 0], [0, 6000, 0], [0, 8000, 0], [1000, 8000, 0], [1000, 4000, 0], [1000, 0, 0], [1000, -2000, 0]] });
const keepStraight = (c, d0) => Math.max(-0.15,Math.min(0.15,-0.024 * (c.d - d0) - 0.6 * c.h));
for(const xml of [base,awdXml(base)]){
  assert.equal(setupXml(xml,balanced),xml);
  for(const i of fields.keys())assert.notEqual(setupXml(xml,balanced.with(i,sample[i])),xml);
  const tc=await loadTorcs(straight,11,xml);
  const speeds=[];
  for(const v of [balanced,presets['Max Downforce'],presets['Max Top Speed'],sample,fields.map(f=>f[1]),fields.map(f=>f[2]),balanced]){
    tc.setSetup(v);tc.place(2500);
    const c=tc.car;
    for(let i=0;i<6500;i++)tc.step({accel:true,wheel:keepStraight(c,0)});
    const speed=c.vx*3.6;
    speeds.push(speed);
    assert(speed>150 && speed<400);
    for(let i=0;i<1300;i++)tc.step({brake:true,wheel:keepStraight(c,0)});
    assert(Number.isFinite(c.vx) && c.vx*3.6<speed-50);
  }
  assert.equal(speeds[0],speeds.at(-1));
  assert(speeds[1]<speeds[0] && speeds[0]<speeds[2]);
  console.log(xml===base?'RWD':'AWD','after 13s (km/h)',speeds.map(s=>s.toFixed(1)));
}

import {fitRunoff} from '../../src/track.js';
import {raceLine} from '../../src/raceline.js';
const track=fitRunoff(buildTrack(JSON.parse(readFileSync('public/circuits/monza.json','utf8'))));
const line=raceLine(track);
for(const [name,v] of Object.entries({...presets,Custom:sample})){
  const tc=await loadTorcs(track,11,awdXml(base)), c=tc.car, input={};
  tc.setSetup(v);
  tc.place(track.len-26);
  let crossings=0,start=0,peak=0,off=0;
  for(let i=0;i<90000;i++){
    tc.step(tc.autoInput(line.v,input,1,line));
    peak=Math.max(peak,c.vx*3.6);
    if(c.off) off++;
    if(c.prevS>track.len*.75 && c.s<track.len*.25 && c.vx>0){
      if(++crossings===2){
        console.log('Monza AWD',name,(i-start)*tc.H,'s',peak.toFixed(1),'km/h peak',off,'off-road ticks');
        break;
      }
      start=i;
    }
  }
  assert.equal(crossings,2,name);
}
