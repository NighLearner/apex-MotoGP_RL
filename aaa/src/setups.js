import { LIBRE } from './phys.js';
import { monzaSetup } from './monzaEngine.js';
// Wire format v1. Never send player-supplied setup names or raw car parameters.
export const fields = [
  ['Front wing',0,50,'More angle gives the front tyres more grip when turning.'],
  ['Rear wing',0,50,'More angle keeps the rear stable but reduces top speed.'],
  ['Differential on throttle',10,100,'Higher locking keeps the driven wheels closer in speed under power.','%'],
  ['Front anti-roll bar',0,LIBRE?20:21,'Stiffen the front to reduce roll and calm turn-in.'],
  ['Rear anti-roll bar',0,LIBRE?20:21,'Stiffen the rear to help the car rotate in corners.'],
  ['Brake balance',45,65,'Move braking forward for stability at the risk of front lock-ups.','% front'],
  ['Brake pressure',70,100,'More pressure increases stopping force and the risk of lock-ups.','%']
];
export const sections = [['Aerodynamics',0,1],['Transmission',2],['Suspension',3,4],['Brakes',5,6]];
export const balanced = Object.freeze(LIBRE?[25,25,50,10,10,56,100]:[25,25,50,0,0,47,100]);
export const presets = LIBRE ? {Verstappen:monzaSetup,'Max Downforce':[45,47,55,3,2,50,100],Balanced:balanced} : {'Max Downforce':[45,47,55,3,2,50,100],Balanced:balanced,'Max Top Speed':[6,3,65,9,7,56,95]};
export function validSetup(v) {
  return Array.isArray(v) && v.length === fields.length && fields.every(([,lo,hi],i)=>Number.isInteger(v[i]) && v[i]>=lo && v[i]<=hi);
}
export const same = (a,b)=>a?.join(',')===b.join(',');
export const preset = v=>Object.keys(presets).find(k=>same(v,presets[k])) || 'Custom';
export const encodeSetup = v=>'BGP1-'+v.join('-');
export function decodeSetup(s) {
  if (!/^BGP1-\d{1,3}(-\d{1,3}){6}$/.test(s)) return null;
  const v=s.slice(5).split('-').map(Number);
  return validSetup(v)?v:null;
}
// Use stock at Balanced. The wing sliders are indices, not degrees.
// Edit only the player's car, after conversion to AWD, leaving coast locking untouched.
export function setupXml(base,v) {
  if (!validSetup(v) || same(v,balanced)) return base;
  const values=[13+(v[0]-25)*.10,10+(v[1]-25)*.08,250000/v[2],v[3]*150,v[4]*150,v[5]/100,v[6]*240];
  const attrs=[['Front Wing','angle'],['Rear Wing','angle'],['Rear Differential','locking input torque'],['Front Anti-Roll Bar','spring'],['Rear Anti-Roll Bar','spring'],['Brake System','front-rear brake repartition'],['Brake System','max pressure']];
  return attrs.reduce((xml,[section,key],i)=>{
    if (v[i]===balanced[i]) return xml;
    const start=xml.indexOf('<section name="'+section+'">'), end=xml.indexOf('</section>',start);
    if(start<0 || end<0) throw Error('Missing car section '+section);
    const part=xml.slice(start,end), re=new RegExp('(<attnum name="'+key+'"[^>]*val=")[^"]+');
    if(!re.test(part)) throw Error('Missing car parameter '+key);
    return xml.slice(0,start)+part.replace(re,(_,prefix)=>prefix+Number(values[i].toFixed(4)))+xml.slice(end);
  },base);
}
