import {reviewContact} from '../server/stewards.mjs';

// Short histories only for cars simulated on this device. No new pose stream.
function sample(c,T,force=0){
  const angle=c.h-T.th[c.idx];
  return [c.x,c.z,c.h,c.vx,c.d,c.brk,force,+(c.grassWheels===4),Math.atan2(Math.sin(angle),Math.cos(angle)),c.r];
}
export function control(S,room,notify){
  const ids=new Map([[S.tc,room?.id??1]]), drivers=new Map(), costs=new Map();
  const practice={state:'race',last:{at:0},players:new Map(),host:1,bots:0,botDone:new Set()};
  for(const [i,r] of (S.rivals?.list||[]).entries()) ids.set(r.tc,r.bot||101+i);
  for(const [tc,id] of ids){
    drivers.set(id,{tc,history:[]});
    if(id>100)practice.bots++;else practice.players.set(id,{});
  }
  const mine=ids.get(S.tc), sent=new Map();
  let time=0,next=0,impact=null,noticeUntil=0;
  function tick(t){
    time=t;
    if(t<next)return;
    next=t+.039;
    for(const {tc,history} of drivers.values()){
      history.push(sample(tc.car,S.T));
      if(history.length>11)history.shift();
    }
  }
  function ruling(d){
    if(room && d.start!==room.startAt)return;
    if(d.fault) costs.set(d.fault,d.total);
    if(!d.drivers.includes(mine))return;
    const other=d.drivers.find(id=>id!==mine);
    const r=S.rivals?.list.find(x=>ids.get(x.tc)===other)||room?.remotes.get(other);
    const name=(r?.name||r?.team?.driver||'another car').slice(0,18);
    if(impact?.other===other)impact.fault=d.fault===mine;
    if(d.fault===mine){
      if(d.seconds)notify('pen','+5s time penalty',d.reason+' · '+name,'Five seconds added. Keep it clean.');
      else notify('warn','Warning','Contact with '+name,'Careful. Leave more room.');
    }else if(time>=noticeUntil){
      notify('clear','No penalty for you',d.fault?'Contact with '+name:'Racing incident','You’re clear. Keep pushing.');
    }
    if(d.fault===mine)noticeUntil=time+5;
  }
  function hit(a,b,fa,fb){
    const i=ids.get(a)??a.remoteId,j=ids.get(b)??b.remoteId;
    if(i==null||j==null||i===j||Math.min(fa,fb)<.45)return;
    const key=Math.min(i,j)+'/'+Math.max(i,j);
    if((time-(sent.get(key)??-10))<2.5)return;
    sent.set(key,time);
    if(i===mine||j===mine){
      const c=S.car;
      // An impact cannot excuse an excursion which started before contact.
      if(c.grassWheels!==4)impact={time,other:i===mine?j:i,d:c.d,force:i===mine?fa:fb};
    }
    function report(car,other,force){
      const d=drivers.get(car);
      if(!d||d.history.length<11)return;
      const msg={t:'contact',car,other,lap:d.tc.contactLap,at:room?Math.round(Date.now()+room.offset):Math.round(time*1000),
        start:room?room.startAt:0,trace:[d.history[0],d.history[5],sample(d.tc.car,S.T,force)]};
      if(room){
        if(room.ws.readyState===1 && room.ws.bufferedAmount<8192)room.ws.send(JSON.stringify(msg));
      }else{
        const result=reviewContact(practice,1,msg,msg.at);
        if(result)ruling(result);
      }
    }
    report(i,j,fa); report(j,i,fb);
  }
  return {ids,mine,costs,tick,hit,ruling,impact:()=>impact};
}

export function forcedExit(impact,exit){
  if(!impact||impact.fault||impact.time>exit.time||exit.time-impact.time>1.5)return false;
  return impact.force>=.65 && (exit.d*impact.d<=0 || Math.abs(exit.d)>=Math.abs(impact.d)) &&
    (exit.time-impact.time<=.45 || Math.abs(exit.d-impact.d)>.6);
}

// Interpolate the times at which cars crossed the same 10 m mark.
export function makeGaps(){
  const logs=new Map();
  return (cars,t)=>{
    const player=cars.find(c=>c.me);
    for(const e of cars){
      let log=logs.get(e.id);
      if(!log)logs.set(e.id,log={dist:e.dist,time:t,marks:new Map()});
      const delta=e.dist-log.dist;
      if(delta>0 && delta<=100 && t>log.time){
        for(let i=Math.floor(log.dist/10)+1;i<=Math.floor(e.dist/10);i++){
          log.marks.set(i,log.time+(t-log.time)*(10*i-log.dist)/delta);
          if(log.marks.size>500)log.marks.delete(log.marks.keys().next().value);
        }
      }
      log.dist=e.dist;log.time=t;
    }
    const ref=player||cars[0];
    for(const e of cars){
      const m=Math.floor(Math.min(ref.dist,e.dist)/10);
      const v=logs.get(e.id).marks.get(m)-logs.get(ref.id).marks.get(m);
      e.interval=Number.isFinite(v)?(v<0?'−':'+')+Math.abs(v).toFixed(3):'—';
    }
  };
}

export function applyLimits(race,car,dt,raceT,resolveExit){
  if(car.grassWheels===4 && race.offArmed && car.vx>15){
    race.offArmed=false;race.onT=0;
    race.exit={time:raceT,d:car.d,impact:race.control?.impact()};
  }
  if(car.grassWheels===0){race.onT+=dt;if(race.onT>1)race.offArmed=true;}
  else race.onT=0;
  if(race.exit && raceT-race.exit.time>=.5)resolveExit();
}
