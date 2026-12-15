// Local physics and room checks. Set BASE to exercise a running local room too.
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {control,forcedExit,applyLimits} from '../../src/raceControl.js';
import {collideCars} from '../../src/contact.js';
import {judge,reviewContact,adjusted} from '../../server/stewards.mjs';

function car(z,vx){
  const simu={Minv:.001,Iinv:{z:.0005},blocked:0,DynGCg:{pos:{x:z,y:0},vel:{x:vx,y:0,az:0}},
    corner:[[2.5,-1],[2.5,1],[-2.5,-1],[-2.5,1]].map(([x,y])=>({pos:{ax:z+x,ay:y}}))};
  return {sim:{simu},car:{x:0,z,h:0,d:0,vx,brk:0,grassWheels:0,idx:0,r:0,hit:0}};
}
for(const victim of [true,false]){
  const pair=[car(0,40),car(4.95,30)];
  if(victim)pair.reverse();
  const [tc,other]=pair,notes=[];
  const c=control({T:{th:[0]},tc,car:tc.car,rivals:{list:[{tc:other}]}},null,k=>notes.push(k));
  for(let k=0;k<=10;k++){
    for(const t of pair)t.car.z=t.sim.simu.DynGCg.pos.x+(k-10)*.04*t.car.vx;
    c.tick(4+k*.04);
  }
  assert.equal(collideCars(pair,c.hit),1);
  assert.deepEqual([...c.costs],[[victim?101:1,5]]);
  assert.deepEqual(notes,[victim?'clear':'pen']);
  const race={control:c,offArmed:true,warn:3},outside={grassWheels:4,vx:35,d:8};
  const resolve=()=>{if(!forcedExit(race.exit.impact,race.exit))race.warn++;race.exit=null};
  applyLimits(race,outside,.01,4.6,resolve);
  assert.equal(race.warn,3);
  applyLimits(race,outside,.01,5.2,resolve);
  assert.equal(race.warn,victim?3:4);
  assert.equal(forcedExit(c.impact(),{time:4,d:8}),false);
  assert.equal(forcedExit(c.impact(),{time:7,d:8}),false);
}
const trace=(z,v,start=0,end=0)=>[0,.5,1].map(t=>{
  const x=start+(end-start)*t;
  return [x,z+v*.4*(t-1),0,v,x,0,3,+(Math.abs(x)>7),0,0];
});
const rear=trace(0,40),front=trace(4.95,30);
for(const [a,b,why] of [[rear,front,'Rear-end contact'],[trace(0,30,8,5.4),trace(0,30,3.5,3.5),'Unsafe rejoin'],
  [trace(0,30,3.5,1.9),trace(0,30),'Squeezing a car']]){
  assert.deepEqual(judge(a,b),{index:0,seconds:5,reason:why});
  assert.deepEqual(judge(b,a),{index:1,seconds:5,reason:why});
}
assert.equal(judge(trace(0,30,2,1),trace(0,30,-2,-1)),null);
const braking=structuredClone(front);braking[2][5]=1;
assert.equal(judge(rear,braking),null);
const msg=(car,other,trace,at=1000,start=0)=>({t:'contact',car,other,trace,at,start,lap:1});
for(const reverse of [false,true]){
  const R={state:'race',players:{1:{},2:{},3:{}},last:{at:0}};
  const [a,b]=reverse?[2,1]:[1,2];
  const send=(id,m)=>reviewContact(R,id,m,1000);
  assert.equal(send(b,msg(a,b,rear)),undefined);
  assert.equal(send(a,msg(a,b,rear,100)),undefined);
  assert.equal(send(a,msg(a,b,rear)),undefined);
  assert.equal(adjusted(R,a,90),90);
  assert.equal(send(b,msg(b,a,front)).fault,a);
  assert.equal(send(b,msg(b,a,front)),undefined);
  send(b,msg(b,3,rear));send(3,msg(3,b,front));
  assert.deepEqual([adjusted(R,a,90),adjusted(R,b,90),adjusted(R,3,90)],[95,90,90]);
}
// Separate packet delay from differences between the reported impact times.
// The driver ahead must never get a penalty, even when a report arrives late.
for(const delay of [0,200,420,549,700]){
  for(const skew of [-150,-60,0,60,150]){
    for(const reverse of [true,false]){
      const room={state:'race',players:new Map([[1,{}],[2,{}]]),last:{at:0}};
      const messages=[msg(1,2,rear),msg(2,1,trace(4.95+skew*.03,30),1000+skew)];
      if(reverse)messages.reverse();
      for(const [i,m] of messages.entries())reviewContact(room,m.car,m,1150+i*delay);
      assert.equal(adjusted(room,2,90),90);
      const stale=1150+delay-messages[1].at>550;
      assert.equal(adjusted(room,1,90),stale||Math.abs(skew)>80?90:95);
    }
  }
}
console.log('50 delayed, reversed and stale report pairs passed');
console.log('Physics, forced exit, unsafe return, squeeze, ambiguous contact, report checks and chain passed');
if(process.env.BASE){
  const url=process.env.BASE;
  assert.match(url,/^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/);
  const sockets=[];
  async function join(room=''){
    const ws=new WebSocket(url.replace('http','ws')+'mp?team=mclaren&circuit=monza&room='+room);
    sockets.push(ws);
    const messages=[];
    ws.onmessage=e=>messages.push(JSON.parse(e.data));
    async function wait(t,id){
      for(let i=0;i<100;i++){
        const m=messages.find(x=>x.t===t&&(!id||x.id===id));
        if(m)return m;
        await sleep(50);
      }
      throw Error('Missing '+t+' after '+messages.map(m=>m.t));
    }
    return {...await wait('hello'),send:m=>ws.send(JSON.stringify(m)),wait};
  }
  try{
    const a=await join(), b=await join(a.room);
    a.send({t:'setup',contact:'on',bots:0});a.send({t:'start'});
    await b.wait('start');a.send({t:'go'});
    const {at}=await b.wait('go');await sleep(at-Date.now()+6200);
    const now=Date.now();
    b.send(msg(b.id,a.id,front,now,at));a.send(msg(a.id,b.id,rear,now,at));
    for(const p of [a,b])assert.equal((await p.wait('ruling')).fault,a.id);
    for(const p of [a,b])p.send({t:'finish',time:90});
    for(const p of [a,b]){
      assert.equal((await p.wait('finish',a.id)).time,95);
      assert.equal((await p.wait('finish',b.id)).time,90);
    }
    console.log('Both connections saw the same decision and 95s vs 90s finishes');
  }finally{for(const ws of sockets)ws.close()}
}
