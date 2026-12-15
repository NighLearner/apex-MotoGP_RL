// node tools/physics/eight-check.mjs from aaa. Use isolated module state for each car.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const variant = process.argv[2];
if (!variant) {
  for (const name of ['stock', 'eight']) execFileSync(process.execPath, [fileURLToPath(import.meta.url), name], { stdio: 'inherit' });
  process.exit(0);
}
globalThis.location = { search: '?phys=' + variant };
const { loadTorcs } = await import('../../src/torcsCar.js');
const { buildTrack, fitRunoff } = await import('../../src/track.js');
const { raceLine } = await import('../../src/raceline.js');
const { awdXml, EIGHT, TRIAL, CAR_FILE, keep } = await import('../../src/phys.js');
assert.equal(EIGHT, variant === 'eight');
assert.equal(TRIAL, EIGHT);
assert.equal(keep('apex.laps.monza'), EIGHT ? 'apex.eight.laps.monza' : 'apex.laps.monza');
const base = readFileSync('public' + CAR_FILE, 'utf8');
const xml = EIGHT ? base : awdXml(base);
const straight = buildTrack({width:16, pts:[[0,-2000,0],[0,0,0],[0,2000,0],[0,4000,0],[0,6000,0],
  [0,8000,0],[1000,8000,0],[1000,4000,0],[1000,0,0],[1000,-2000,0]]});
const tc = await loadTorcs(straight, 11, xml);
tc.place(2500,0);
const c = tc.car, gears = [], times = {}, stops = {};
let peak = 0;
for (let i=0; i<25000; i++) {
  const brake = i >= 20000;
  tc.step({accel:!brake, brake, wheel:Math.max(-.15,Math.min(.15,-.024*c.d-.6*c.h))});
  const speed = c.vx*3.6;
  if (!brake) {
    if (c.gear>gears.length) gears.push(Math.round(speed));
    for (const n of [100,200,300,340]) if (speed>=n) times[n] ??= i*tc.H;
    peak = Math.max(peak,speed);
  } else {
    for (const n of [300,250]) if (peak>=n && speed<n) stops[n] ??= c.s;
    if (speed<100) { for (const n in stops) stops[n] = +(c.s-stops[n]).toFixed(1); break; }
  }
}
console.log(variant,{gears,times,peak,brakingMetresTo100:stops});
assert.equal(gears.length,EIGHT?8:5);
if (EIGHT) {
  // LC26 tuned reference ranges, checked 2026-12-15 against
  // https://github.com/librecorsa/librecorsa/blob/9c0b43225c488ff9047a04390b4c9bdc36437697/scripts/verify/verify-lc26-tuned.ts
  // Different protocols: here the driver reaches 300 and immediately uses
  // the game's ABS. LC26 uses warm discs and threshold braking.
  assert.ok(times[100]>=2.7 && times[100]<=3.3);
  assert.ok(times[200]>=5 && times[200]<=5.8);
  tc.place(2500,0);
  let mark, peakG=0;
  for (let step=0; step<10000; step++) {
    if(c.vx*3.6>=300) mark ??= c.s;
    tc.step({accel:!mark, brake:!!mark, wheel:Math.max(-.15,Math.min(.15,-.024*c.d-.6*c.h))});
    if(mark) peakG=Math.max(peakG,-c.ax/9.81);
    if(mark && c.vx*3.6<=100) break;
  }
  const distance=c.s-mark;
  console.log('Braking from 300 to 100:',distance.toFixed(1),'m, peak',peakG.toFixed(2),'g');
  assert.ok(distance>=80 && distance<=92);
  assert.ok(peakG>=4.5 && peakG<=5);
  assert.ok(times[340]<20);
  [95,135,170,205,240,275,310].forEach((v,i)=>assert.ok(Math.abs(gears[i+1]-v)<3));
}
const T=fitRunoff(buildTrack(JSON.parse(readFileSync('public/circuits/monza.json'))));
const line=raceLine(T), driver=await loadTorcs(T,11,xml), car=driver.car, input={};
driver.place(T.len-26,0);
let lap=0, start=0, top=0, off=0;
for(let i=0;i<175000 && lap<4;i++){
  driver.step(driver.autoInput(line.v,input,1,line));
  if(car.s<850) top=Math.max(top,car.vx*3.6);
  if(car.grassWheels===4) off++;
  if(car.prevS>T.len*.75 && car.s<T.len*.25 && car.vx>0){
    if(lap) console.log(variant,lap,'lap seconds',(i-start)*driver.H,'main straight km/h',top.toFixed(1),'off steps',off);
    if(lap>=2 && EIGHT) assert.ok(top>=340 && top<=350);
    assert.equal(off,0);
    lap++;start=i;top=off=0;
  }
}
assert.equal(lap,4);

// Keep the wheel on the racing line but hold the accelerator down. Only the
// player's braking assist can reduce throttle or apply the brake here.
if (EIGHT) for (const pace of [0.82,0.9,1]) {
  const pilot=await loadTorcs(T,11,xml), c=pilot.car;
  const help={line,brake:true,steer:1,pace}, steering={};
  pilot.place(T.len-26,0);
  let turns=0, off=0, peak=0;
  for (let i=0;i<120000;i++){
    const wheel=pilot.autoInput(line.v,steering,1,line).wheel;
    pilot.step({help,wheel,accel:true});
    if(c.grassWheels===4)off++;
    if(c.s<850)peak=Math.max(peak,c.vx*3.6);
    if(c.prevS>T.len*.75 && c.s<T.len*.25 && c.vx>0 && ++turns===3)break;
  }
  console.log('assist',pace,'crossings',turns,'km/h',peak.toFixed(1),'off steps',off);
  assert.equal(turns,3);
  assert.equal(off,0);
  assert.ok(peak>=340);
}
