import { LIBRE } from './phys.js';
import { monzaSetup } from './monzaEngine.js';
import { balanced, fields, sections, presets, preset, same, validSetup, encodeSetup, decodeSetup } from './setups.js';
import { fmtLap, topLaps } from './laps.js';
import car from './setupCar.svg';

// One setup for every circuit and every mode. Setups saved per circuit before 16 Dec 2026 are gathered into it once.
const KEY = LIBRE ? 'apex.setups.gp26' : 'apex.setups.v1';
export const defaultSetup = LIBRE ? monzaSetup : balanced;
const defaultName = LIBRE ? 'Verstappen' : 'Balanced';
function gather() {
  const saved=[];
  for(let i=0;i<localStorage.length;i++){
    const k=localStorage.key(i);
    if(!k?.startsWith(KEY+'.'))continue;
    try{for(const x of JSON.parse(localStorage.getItem(k))?.saved||[])if(validSetup(x?.v)&&!saved.some(y=>same(y.v,x.v)))saved.push(x);}catch{}
  }
  return {saved};
}
const esc = s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function read() {
  let data;
  try { data=JSON.parse(localStorage.getItem(KEY)) || gather(); } catch {}
  const saved=Array.isArray(data?.saved)?data.saved.filter(x=>validSetup(x?.v) && typeof x.name==='string' && typeof x.date==='string'):[];
  return {saved,active:validSetup(data?.active)?data.active:defaultSetup};
}
export const activeSetup = ()=>read().active;
const store=data=>localStorage.setItem(KEY,JSON.stringify(data));
function add(data,name,v) {
  const date=new Date().toLocaleDateString('en-GB',{day:'numeric',month:'short'});
  data.saved.unshift({name,date,v:[...v]});
}
const label=(i,v)=>v+(fields[i][4]||'');
const dialog=document.createElement('dialog');
dialog.id='carEditor';
document.body.append(dialog);
export const editing=()=>dialog.open;
export function editorKey(code) {
  if(code==='Escape') dialog.close();
  else if(code==='Enter') document.activeElement.click();
  else document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{code,bubbles:true}));
}
export function editSetup(c,drive,refresh) {
  const data=read(), laps=topLaps(c.id);
  let v=[...data.active], tab=0, selected=-1;
  const get=s=>dialog.querySelector(s);
  dialog.innerHTML=`<header><div><strong></strong><h1>Car setup</h1><p>Adjust your car within Browser GP’s tuning limits.</p></div><button data-back>‹ Back</button></header>
    <div class="garageCards"><div class="setupStrip"></div><button data-add>＋ Save as new</button></div><nav>${sections.map(([name],i)=>`<button data-tab="${i}">${name}</button>`).join('')}</nav>
    <main><div class="tuning"><div></div><b>✓ &nbsp; Within setup limits</b></div>
    <aside><h3>What this setup does <small>Est. vs Balanced</small></h3><img src="${car}" alt="Side view of the car"><div></div><p></p></aside></main>
    <footer><span role="status"></span><button data-code>Copy setup code</button><button data-reset>Reset to ${defaultName}</button><button data-drive>Save &amp; drive →</button></footer>`;
  get('strong').textContent='All circuits · every race';
  const status=get('[role=status]');
  const hint=()=>status.textContent=matchMedia("(pointer:coarse), (max-height:540px)").matches?"":'← → change  ·  ↑ ↓ choose  ·  Tab next section';
  hint();
  function cards() {
    const list=[...data.saved,...Object.entries(presets).map(([name,v])=>({name,v}))];
    get('.setupStrip').innerHTML=list.map(({name,date,v})=>{
      const best=laps.find(l=>validSetup(l.info?.setup)&&same(l.info.setup,v));
      return `<button data-value="${encodeSetup(v)}"><b>${esc(name)}</b><span>${date?'Saved '+esc(date):'▰ ▰ ▰'} <i>${best?fmtLap(best.t):''}</i></span><div style="--at:${100-v[0]-v[1]}%"></div><small>Downforce <i>Top speed</i></small></button>`;
    }).join('');
  }
  function sliders() {
    dialog.querySelectorAll('[data-tab]').forEach((b,i)=>b.setAttribute('aria-pressed',i===tab));
    get('.tuning div').innerHTML=sections[tab].slice(1).map(i=>{
      const [name,min,max,help]=fields[i];
      return `<label><output></output><b>${name}</b><p>${help}</p><div><input type="range" aria-label="${name}" data-i="${i}" value="${v[i]}" min="${min}" max="${max}" style="--base:${100*(balanced[i]-min)/(max-min)}%"><small>${min} – ${max}</small></div></label>`;
    }).join('');
    get('aside img').className='part'+tab;
    update();
  }
  function update() {
    const code=encodeSetup(v);
    const all=[...dialog.querySelectorAll('[data-value]')];
    if(all[selected]?.dataset.value!==code)selected=all.findIndex(b=>b.dataset.value===code);
    all.forEach((b,i)=>b.setAttribute('aria-pressed',i===selected));
    for(const input of dialog.querySelectorAll('input')){
      const i=+input.dataset.i;
      input.closest('label').querySelector('output').textContent=label(i,v[i]);
      input.style.setProperty('--pct',100*(v[i]-input.min)/(input.max-input.min)+'%');
    }
    // Directional estimates, not measured telemetry. Positive stopping distance is a loss.
    const aero=(v[0]+v[1]-50)/50, imbalance=Math.abs(v[0]-v[1])/50;
    const metrics=[['Top speed',Math.round(-10*aero),' km/h',14],['Fast corners',+(aero*.43-imbalance*.1).toFixed(1),' g',.5],
      ['Slow corners',+((v[4]-v[3])*.008+(50-v[2])*.001).toFixed(2),' g',.22],
      ['Braking',Math.round(-3*aero+(100/v[6]-1)*70+Math.abs(balanced[5]-v[5])*.15),' m',10]];
    get('aside div').innerHTML=metrics.map(([name,n,u,max],i)=>{
      const gain=i===3?-n:n;
      return `<div class="effect" style="--tone:${!n?'#adb0bd':gain>0?'#31d67b':'#ff2a6d'}"><span>${name}</span><i><b style="width:${Math.min(50,50*Math.abs(n)/max)}%;${gain<0?'right':'left'}:50%"></b></i><em>${n?(n>0?'+':'')+n+u:'±0'}</em></div>`;
    }).join('');
    get('aside p').textContent=LIBRE&&same(v,defaultSetup)?'Verstappen: the default car, tuned to his 2025 Monza pole lap.':same(v,balanced)?'Balanced: both wings in the middle, neutral settings.':aero<0?'Less drag on straights, less grip in fast corners.':aero>0?'More grip in fast corners, more drag on straights.':'Wing load is similar to Balanced. Check stability under braking and acceleration.';
  }
  dialog.oninput=e=>{v[+e.target.dataset.i]=+e.target.value;hint();update();};
  dialog.onkeydown=e=>{
    e.stopPropagation();
    if(e.code==='Escape'){e.preventDefault();dialog.close();return;}
    if(e.code==='Tab' && e.target.matches('input') && !e.shiftKey && e.target===Array.from(dialog.querySelectorAll('input')).at(-1) && tab<3){
      e.preventDefault();tab++;sliders();get('input').focus();return;
    }
    if(!e.code.startsWith('Arrow'))return;
    const horizontal=['ArrowLeft','ArrowRight'].includes(e.code);
    if(horizontal && e.target.matches('input') && e.isTrusted)return;
    e.preventDefault();
    const step=['ArrowRight','ArrowDown'].includes(e.code)?1:-1;
    if(horizontal && e.target.matches('input')){
      e.target.stepUp(step);e.target.dispatchEvent(new Event('input',{bubbles:true}));return;
    }
    const items=[...dialog.querySelectorAll('button,input')];
    items[(items.indexOf(e.target)+step+items.length)%items.length].focus();
  };
  dialog.onclick=async e=>{
    const b=e.target.closest('button');if(!b)return;
    const d=b.dataset;
    hint();
    if('back' in d)return dialog.close();
    if('tab' in d){tab=+d.tab;sliders();return;}
    if(d.value || 'reset' in d){selected=d.value?[...dialog.querySelectorAll('[data-value]')].indexOf(b):data.saved.length+1;v=d.value?decodeSetup(d.value):[...defaultSetup];sliders();return;}
    if('code' in d){
      try{await navigator.clipboard.writeText(encodeSetup(v));status.textContent='Setup code copied';}
      catch{window.prompt('Copy setup code',encodeSetup(v));}
      return;
    }
    if('add' in d){
      const name=window.prompt('Name this setup or paste a BGP1 code');
      if(!name?.trim())return;
      const code=decodeSetup(name.trim());
      if(!code && name.trim().startsWith('BGP1-')){status.textContent='Invalid setup code';return;}
      if(code)v=code;
      add(data,code?'Imported setup':name.trim().slice(0,24),v);
      try{store(data);}catch{data.saved.shift();status.textContent='Storage full. Setup not saved.';return;}
      selected=0;cards();sliders();get('[data-value]').focus();refresh();return;
    }
    if('drive' in d){
      if(!data.saved.some(x=>same(x.v,v)) && preset(v)==='Custom')add(data,'My setup',v);
      try{store({...data,active:v});}catch{status.textContent='Storage full. Setup not saved.';return;}
      dialog.close();refresh();drive();
    }
  };
  cards();sliders();dialog.showModal();
  get('.garageCards [aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
  get('input').focus({preventScroll:true});
}

export function boardCount() {
  document.getElementById('boardMine').textContent='My setups ('+read().saved.length+')';
}
export function toggleSetup(button,c) {
  const row=button.closest('tr'), body=row.parentElement, open=row.classList.contains('expanded');
  body.querySelector('.setupDetail')?.remove();
  body.querySelector('.expanded')?.classList.remove('expanded');
  body.querySelector('[aria-expanded=true]')?.setAttribute('aria-expanded','false');
  if(open)return;
  const v=decodeSetup(button.dataset.lapSetup);
  if(!v)return;
  button.setAttribute('aria-expanded','true');row.classList.add('expanded');
  const detail=document.createElement('tr');
  detail.className='setupDetail';
  detail.innerHTML=`<td colspan="8"><div>${sections.map(([title,...ids])=>`<section><b>${title}</b>${ids.map(i=>`<span>${fields[i][0]} <strong>${label(i,v[i])}</strong></span>`).join('')}</section>`).join('')}<button>Copy to my setups</button></div></td>`;
  row.after(detail);
  const copy=detail.querySelector('button');
  copy.onclick=()=>{
    const data=read();
    if(!data.saved.some(x=>same(x.v,v))){
      add(data,row.querySelector('.who').textContent+' · '+row.querySelector('.t').textContent,v);
      try{store(data);}catch{copy.textContent='Unable to save';return;}
    }
    boardCount();copy.textContent='✓ Saved';copy.disabled=true;
  };
  detail.scrollIntoView({block:'nearest'});
}
