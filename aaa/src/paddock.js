import './paddock.css';
import { tips } from './today.js';
import { stat } from './stats.js';

const aliases = {villeneuve:'montreal',red_bull_ring:'redbullring',madring:'madrid',americas:'cota',rodriguez:'mexico',losail:'lusail',yas_marina:'yasmarina'};
const sessions = {FirstPractice:'Practice 1',SecondPractice:'Practice 2',ThirdPractice:'Practice 3',SprintQualifying:'Sprint qualifying'};
const channels = 'https://www.formula1.com/en/information/f1-broadcast-information.45y3LNsT1D6VoK0ZmX8ciJ';
const video = 'https://www.formula1.com/en/video';
const source = '<small>Season data adapted from <a href="https://github.com/jolpica/jolpica-f1">Jolpica F1</a> · <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/">CC BY-NC-SA 4.0</a></small>';
const esc = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const date = t => new Date(t).toLocaleString(undefined,{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const raceTime = r => r.sessions.find(([name])=>name==='Race')[1];
const event = (why,circuit) => stat('paddock',{why,circuit});
const feeds = new Map();
function feed(kind) {
  const old = feeds.get(kind);
  if (old && Date.now()-old.at < 900000) return old.task;
  const task = fetch('/api/paddock/'+kind,{signal:AbortSignal.timeout(16000)}).then(async res=>{
    if (!res.ok) throw Error();
    const o = await res.json();
    if (!Array.isArray(o.items)) throw Error();
    return o;
  }).catch(()=>{feeds.delete(kind);return null;});
  feeds.set(kind,{task,at:Date.now()});
  return task;
}

export async function firstHeadline() {
  return (await feed('news'))?.items[0]?.title;
}

export function initPaddock({tracks,race,updates}) {
  const dialog = document.createElement('dialog');
  dialog.id='paddock';
  dialog.setAttribute('aria-label','Paddock');
  const tabs = {news:'News',calendar:'Race weekend',drivers:'Standings',watch:'Watch'};
  dialog.innerHTML = `<header><button data-close>‹ Menu</button><strong>PADDOCK</strong>${Object.entries(tabs).map(([k,v])=>`<button data-tab="${k}">${v}</button>`).join('')}</header><main></main>`;
  document.body.append(dialog);
  const body = dialog.querySelector('main');
  let page, timer, revision=0;
  const track = r => tracks().find(c=>c.id===(aliases[r.id]||r.id));
  const link = (url,label,why) => `<a href="${esc(url)}" data-event="${why}">${esc(label)} ↗</a>`;
  const raceButton = c => c ? `<button class="pdRace" data-race="${c.id}">Race ${esc(c.name)}</button>` : '';
  const retry = k => `<p>Couldn’t load ${k}. <button data-retry>Try again</button></p>`;
  function updateClock(){
    for (const el of body.querySelectorAll('time[data-start]')) {
      const s=Math.ceil((Number(el.dataset.start)-Date.now())/1000);
      el.textContent=s<=0?'Scheduled start has passed':Math.floor(s/86400)+'d '+Math.floor(s/3600%24)+'h '+Math.floor(s/60%60)+'m '+s%60+'s to race';
    }
  }
  function activate(){
    for (const a of body.querySelectorAll('a')) {a.target='_blank';a.rel='noopener noreferrer';}
    updateClock();
  }
  function weekend(r, showRace=true){
    const t=raceTime(r);
    return `<article><small>${r.year} · ROUND ${esc(r.round)} · YOUR TIME</small><h2>${esc(r.name)}</h2>
      ${t>Date.now()?`<time data-start="${t}"></time>`:'<small>Past weekend</small>'}
      ${r.sessions.map(([k,t])=>`<div class="pdLine"><span>${esc(sessions[k]||k)}</span><span>${date(t)}</span></div>`).join('')}
      ${showRace ? raceButton(track(r)) : ''}${link(channels,'Where to watch','broadcast')}</article>`;
  }
  function render(k) {
    page=k;
    const token=++revision;
    body.scrollTop=0;
    for(const b of dialog.querySelectorAll('[data-tab]')) b.setAttribute('aria-pressed',String(b.dataset.tab===(k==='teams'?'drivers':k)));
    function load(kind,selector,draw){
      feed(kind).then(data=>{
        if(token!==revision || !dialog.open) return;
        const slot=body.querySelector(selector);
        slot.innerHTML=data?draw(data):retry(kind);
        activate();
      });
    }
    if(k==='news'){
      body.innerHTML=`<div class="pdGrid"><div class="pdHero"></div><div class="pdFeature">Loading weekend…</div></div>
        <div class="pdStrip"><button data-updates>Browser GP updates →</button>${link(video,'Official highlights','video')}</div>
        <h2>Latest from Formula 1</h2><div class="pdStories">Loading headlines…</div>${link('https://www.formula1.com/en/latest','All F1 news','article')}`;
      function hero(c){
        if(!c) return;
        body.querySelector('.pdHero').innerHTML=`<img src="/tracks/${c.id}.hero.webp" alt=""><div><small>TRACK GUIDE</small><h2>${esc(c.name)}</h2><p>${esc(tips[c.id]||c.fullName)}</p>${raceButton(c)}</div>`;
      }
      hero(track({id:'monza'}));
      load('calendar','.pdFeature',({items})=>{
        const upcoming=items.find(r=>raceTime(r)>Date.now()), r=upcoming||items.at(-1);
        if(!r) return '<p>Schedule pending</p>';
        const c=track(r);
        if(c) hero(c);
        return (upcoming?'':'<small>Latest weekend · Next date pending</small>')+weekend(r,false)+source;
      });
      load('news','.pdStories',({items})=>items.map(s=>link(s.url,s.title,'article')).join(''));
    } else if(k==='calendar'){
      body.innerHTML='<h2>Race calendar</h2>'+source+'<div class="pdSchedule">Loading schedule…</div>';
      load(k,'.pdSchedule',({items})=>{
        const start=items.findIndex(r=>raceTime(r)>Date.now());
        const order=start<0?[...items].reverse():items.slice(start).concat(items.slice(0,start).reverse());
        return order.map(r=>weekend(r)).join('') || 'Schedule pending';
      });
    } else if(k==='watch'){
      body.innerHTML=`<div class="pdWatch"><small>OFFICIAL F1 LINKS</small><h2>Watch Formula 1</h2>${link(video,'Highlights and interviews','video')}${link(channels,'Find a live broadcaster','broadcast')}<p>Opens in a new tab. Availability depends on your region.</p></div>`;
    } else {
      body.innerHTML=`<div class="pdStrip"><button data-tab="drivers" aria-pressed="${k==='drivers'}">Drivers</button><button data-tab="teams" aria-pressed="${k==='teams'}">Constructors</button></div><div class="pdStand">Loading standings…</div>${source}`;
      load(k,'.pdStand',({items,year})=>items.length?`<h2>${year} · Round ${esc(items[0].round)}</h2><table><thead><tr><th>Pos</th><th>${k==='teams'?'Constructor':'Driver'}</th><th>Wins</th><th>Points</th></tr></thead><tbody>${items.map(s=>`<tr><td>${esc(s.position)}</td><td>${esc(s.name)}</td><td>${esc(s.wins)}</td><td>${esc(s.points)}</td></tr>`).join('')}</tbody></table>`:'Standings pending');
    }
    activate();
  }
  dialog.addEventListener('click',e=>{
    const b=e.target.closest('button,a'); if(!b)return;
    const d=b.dataset;
    if(d.event)event(d.event);
    if(d.tab){event(d.tab);render(d.tab);}
    if(b.hasAttribute('data-close')) dialog.close();
    if(b.hasAttribute('data-retry')) render(page);
    if(b.hasAttribute('data-updates')){event('updates');dialog.close();updates();}
    if(d.race){event('race',d.race);dialog.close();race(d.race);}
  });
  dialog.addEventListener('close',()=>{clearInterval(timer);revision++;});
  dialog.addEventListener('keydown',e=>{
    e.stopPropagation();
    if (e.key==='Escape') { e.preventDefault(); dialog.close(); }
  });
  return {dialog,open(){
    if(dialog.open)return;
    dialog.showModal();event('news');render('news');timer=setInterval(updateClock,1000);
  }};
}
