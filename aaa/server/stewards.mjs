// Contact reports contain only the reporting car's motion. A room must see
// both sides of the same impact before assigning a penalty.
export const newReview = () => ({ reports:{}, last:{}, struck:{}, seconds:{} });
export const penalty = (room,id) => room.review?.seconds[id] || 0;
export const adjusted = (room,id,time) => +(+time + penalty(room,id)).toFixed(3);
const valid = a => Array.isArray(a) && a.length===10 && a.every(Number.isFinite) &&
  Math.abs(a[3])<=120 && Math.abs(a[4])<=20 && a[5]>=0 && a[5]<=1 &&
  a[6]>=0 && a[6]<100 && a[7]>=0 && a[7]<=1 && Math.abs(a[8])<=10 && Math.abs(a[9])<=10;

// [world X, world Z, heading, forward speed, lateral track offset, brakes,
//  impulse / mass, off track, heading relative to track, yaw rate]
export function judge(a,b) {
  const [p,q]=[a[2],b[2]], h=Math.atan2(Math.sin(p[2])+Math.sin(q[2]),Math.cos(p[2])+Math.cos(q[2])), dx=q[0]-p[0], dz=q[1]-p[1];
  const ahead=dx*Math.sin(h)+dz*Math.cos(h);
  const across=Math.abs(dx*Math.cos(h)-dz*Math.sin(h));
  const force=Math.min(p[6],q[6]);
  if(force<.65 || Math.hypot(dx,dz)>6.6 || Math.abs(ahead)<.3 && across<.5 ||
     Math.cos(p[2]-q[2])<.87) return null;
  // An unsafe return is only clear if one car crossed back after running
  // outside, the other held its line and neither was already pushed.
  for(const [x,y,i] of [[a,b,0],[b,a,1]]) {
    if(x[0][7] && !x[2][7] && y.every(s=>!s[7]) &&
       Math.abs(x[0][4])-Math.abs(x[2][4])>1.2 &&
       Math.abs(y[0][4]-y[2][4])<.55)
      return {index:i,reason:'Unsafe rejoin',seconds:5};
  }
  if([...a,...b].some(s=>s[7] || Math.abs(s[8])>.34 || Math.abs(s[9])>1.6 || s[3]<6)) return null;
  if(Math.abs(ahead)>3.65 && across<1.55){
    const [rear,front,index]=ahead>0?[a,b,0]:[b,a,1];
    // A cut-in or abrupt braking away from an established braking zone
    // leaves too little evidence for a rear-end ruling.
    if(Math.abs(front[0][4]-front[2][4])>.85 ||
       Math.abs(front[0][4]-rear[0][4])>1.85 ||
       (front[0][5]<.15 && front[2][5]>.7) ||
       rear[2][3]-front[2][3]<3 || rear[1][3]-front[1][3]<1.5) return null;
    return {index,reason:'Rear-end contact',seconds:force>=1.8?5:0};
  }
  // Alongside for the entire approach. Penalise only a one-sided squeeze.
  if(Math.abs(ahead)<3.1 && across>1.15 && across<2.5) {
    const gap=a[0][4]-b[0][4], sign=Math.sign(gap);
    if(Math.abs(gap)<2.45 || Math.hypot(a[0][0]-b[0][0],a[0][1]-b[0][1])>6) return null;
    const moveA=(a[0][4]-p[4])*sign, moveB=(q[4]-b[0][4])*sign;
    if(Math.max(moveA,moveB)>1 && Math.abs(Math.min(moveA,moveB))<.35)
      return {index:moveA>moveB?0:1,reason:'Squeezing a car',seconds:force>=1.35?5:0};
  }
  return null;
}

export function reviewContact(R, sender, m, now=Date.now()) {
  const {car,other,at,trace}=m, seats=R.players;
  if(R.state!=='race'||R.warm||R.over||R.contact==='off'||m.start!==R.last?.at||
     !Number.isFinite(at)||at< R.last.at || Math.abs(now-at)>550 ||
     !Number.isInteger(car)||!Number.isInteger(other)||car===other||
     !(car===sender || (sender===R.host && car>100)))return;
  const active=id=>{
    if(id>100)return id<=100+R.bots && !(R.botDone instanceof Set?R.botDone.has(id):R.botDone.includes(id));
    const p=seats instanceof Map?seats.get(id):seats[id];
    return p&&!p.done&&!p.out;
  };
  if(R.contact==='lap1' && !(Number.isInteger(m.lap)&&m.lap>=2))return;
  if(!active(car)||!active(other)||!Array.isArray(trace)||trace.length!==3||!trace.every(valid))return;
  for(let i=1;i<3;i++)if(Math.hypot(trace[i][0]-trace[i-1][0],trace[i][1]-trace[i-1][1])>28)return;
  const r=R.review??=newReview(), key=Math.min(car,other)+'/'+Math.max(car,other);
  if(now-(r.last[key]??-Infinity)<2500)return;
  const prev=r.reports[key];
  if(!prev||prev.car!==other||Math.abs(prev.at-at)>120){
    r.reports[key]={car,at,trace};return;
  }
  delete r.reports[key];r.last[key]=now;
  // Use a common impact time. Project only short delays; never extrapolate
  // through a dropped packet or a reset back onto the circuit.
  const dt=(at-prev.at)/1000;
  if(Math.abs(dt)>.08)return;
  const project=(samples,t)=>samples.map(s=>[s[0]+s[3]*t*Math.sin(s[2]),s[1]+s[3]*t*Math.cos(s[2]),...s.slice(2)]);
  const decision=judge(project(prev.trace,Math.max(0,dt)),project(trace,Math.max(0,-dt)));
  if(!decision) {
    r.struck[car]=r.struck[other]=now;
    return {t:'ruling',start:m.start,drivers:[other,car],seconds:0,reason:'Racing incident'};
  }
  const [fault,victim]=decision.index===0?[other,car]:[car,other];
  r.struck[victim]=now;
  if(now-(r.struck[fault]??-Infinity)<2000)return;
  const total=r.seconds[fault]=(r.seconds[fault]||0)+decision.seconds;
  return {t:'ruling',start:m.start,drivers:[other,car],fault,victim,total,reason:decision.reason,seconds:decision.seconds};
}
