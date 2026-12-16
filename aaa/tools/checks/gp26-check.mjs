import assert from 'node:assert/strict';
import fs from 'node:fs';
import {loadLibre} from '../../src/libreCar.js';
import {buildTrack,fitRunoff} from '../../src/track.js';
import {raceLine} from '../../src/raceline.js';
import {engineSetup,monzaSetup,monzaTune} from '../../src/monzaEngine.js';
import {engineAssists} from '../../src/engineAssists.js';

const preset=JSON.parse(fs.readFileSync('tools/physics/libre/presets/testers.json'))['default-car-16-dec'].numbers;
assert.deepEqual(monzaTune,preset);
const T=fitRunoff(buildTrack(JSON.parse(fs.readFileSync('public/circuits/monza.json'))));
const line=raceLine(T);
const tc=await loadLibre(T,line);
tc.tune.set(engineSetup(monzaSetup));
tc.place(0);
assert.equal(tc.tune.pending,false);
for(const [k,v] of Object.entries(preset))assert.equal(tc.tune.values[k],v);
assert.equal(tc.tune.live.brakeNm,8060);
assert.equal(tc.tune.live.grip,1.15);
const a={abs:0,tc:0,steer:0,brake:0,grass:0};
for(const on of [1,0,1]){
  for(const key of Object.keys(a))a[key]=on;
  tc.step({assists:a,right:true});
  assert.equal(tc.tune.live.abs,5*on);
  assert.equal(tc.tune.live.tc,5*on);
  assert.equal(tc.raw.gamepadAssistEnabled,!!on);
}
tc.tune.set(engineSetup([11,7,65,9,7,57,95]));
tc.place(100);
const chassis=tc.raw.getChassisSetup();
assert.equal(chassis.frontWingClicks,-14);
assert.equal(chassis.rearWingClicks,-18);
assert.equal(chassis.diffPreloadNm,30);
assert.equal(chassis.arbFrontPct,-5);
assert.equal(chassis.arbRearPct,-15);
assert.equal(tc.tune.live.bias,.57);
assert.equal(tc.tune.live.brakeNm,7688);
const assists=engineAssists({ds:2});
let ground;
const testSim={vehicle:{ground:{query(x,z,y,out){out.surface=x;out.grip=.48;return true;}},setGround(g){ground=g;}},setLiveTuner(){}};
assists.attach(testSim);
const car={vx:50,idx:0,gear:4};
const tests=[0,1,2,3].map(brake=>{
  const ctl={throttle:1,brake:0,kbSteer:1};
  const help={pace:[0,1,.9,.82][brake],line:{v:Array.from({length:30},(_,i)=>50-i*.3),kap:[]}};
  assists.controls({assists:{...a,brake,grass:brake>0},help},car,ctl,false);
  for(const kind of ['road','grass','gravel']){
    const hit={};ground.query(kind,0,0,hit);assert.equal(hit.grip,kind==='road'||!brake ? .48 : .92);
    assert.equal(hit.surface,kind);
  }
  return ctl.brake;
});
assert.equal(tests[0],0);assert(tests[0]<tests[1]&&tests[1]<tests[2]&&tests[2]===1&&tests[3]===1);
console.log('Assist levels, surface grip, electronic aids, player tune and seven setup settings verified.',tests);

// Same approach to the first chicane with the accelerator held. Assist off
// should never add brake, and each step up should brake further from the turn.
const starts=[];
for (const [brake,pace] of [0,1,.9,.82].entries()) {
  tc.tune.set(engineSetup(monzaSetup));
  tc.place(0);
  const controls={accel:true,assists:{...a,brake},help:{line,pace}};
  let onset=Infinity,peak=0;
  for (let i=0;i<11000;i++) {
    tc.step(controls);
    peak=Math.max(peak,tc.car.vx*3.6);
    if(tc.car.brk>.01){onset=tc.car.s;break;}
    if(tc.car.s>850 && tc.car.s<T.len*.5)break;
  }
  console.log('brake',brake,'onset',onset,'peak',peak);
  starts.push(onset);
}
assert.equal(starts[0],Infinity);
assert(starts[1]<850 && starts[1]>starts[2] && starts[2]>starts[3] && starts[3]>100);
