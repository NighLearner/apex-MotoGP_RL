import { season2026 } from './season2026.js';

// Only fixed public sources. Cache by feed, never by a player's query string.
export function headlines(xml) {
  return xml.split('<item>').slice(1, 9).flatMap(item => {
    const field = key => (item.split('</item>')[0].match(new RegExp('<'+key+'>([\\s\\S]*?)</'+key+'>'))?.[1] || '').trim().replace(/^<!\[CDATA\[|\]\]>$/g,'');
    const url = field('link'), title = field('title').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'");
    return title && /^https:\/\/www\.formula1\.com\/en\/latest\//.test(url) ? [{title:title.slice(0,220), url}] : [];
  });
}

async function read(url) {
  const res = await fetch(url,{headers:{'User-Agent':'BrowserGP/1.0 (+https://browsergp.com)',Accept:url.endsWith('.xml')?'application/rss+xml, application/xml':'application/json'},signal:AbortSignal.timeout(6500),redirect:'manual'});
  if (!res.ok) throw Error('Feed unavailable');
  return res;
}

export async function paddockFeed(request,ctx) {
  const url = new URL(request.url), kind = url.pathname.split('/').pop();
  if (request.method !== 'GET' || !['news','calendar','drivers','teams'].includes(kind)) return new Response(null,{status:404});
  const year = new Date().getUTCFullYear();
  const key = new Request(url.origin+'/api/paddock/'+kind+'?season='+year);
  const cached = await caches.default.match(key);
  if (cached) return cached;
  const season = async (y,path='') => (await (await read('https://api.jolpi.ca/ergast/f1/'+y+'/'+path)).json()).MRData;
  try {
    let items;
    if (kind === 'news') items = headlines(await (await read('https://www.formula1.com/en/latest/all.xml')).text());
    else if (kind === 'calendar') {
      const races = async y => (await season(y)).RaceTable.Races.map(r=>({
        name:r.raceName,id:r.Circuit.circuitId,year:y,round:r.round,
        sessions:['FirstPractice','SecondPractice','ThirdPractice','SprintQualifying','Sprint','Qualifying','Race'].flatMap(k=>{
          const s = k === 'Race' ? r : r[k];
          return s?.time ? [[k,Date.parse(s.date+'T'+s.time)]] : [];
        }).filter(s=>Number.isFinite(s[1])).sort((a,b)=>a[1]-b[1])
      })).filter(r=>r.sessions.some(s=>s[0]==='Race'));
      items = await races(year);
      if (new Date().getUTCMonth() >= 9) items.push(...await races(year+1).catch(()=>[]));
    } else {
      const drivers = kind === 'drivers';
      const table = (await season(year,drivers?'driverstandings/':'constructorstandings/')).StandingsTable;
      const list = table.StandingsLists[0];
      items = (list?.[drivers?'DriverStandings':'ConstructorStandings'] || []).map(s=>({
        position:s.position,name:drivers?s.Driver.givenName+' '+s.Driver.familyName:s.Constructor.name, points:s.points, wins:s.wins,round:table.round
      }));
    }
    if (!items.length && (kind==='news' || year===2026)) throw Error('No headlines');
    const res = Response.json({year,items},{headers:{'Cache-Control':'public, max-age='+(kind==='news'?900:3600)}});
    ctx.waitUntil(caches.default.put(key,res.clone()));
    return res;
  } catch {
    // Never pass a previous season off as the current one or cache a failed feed for an hour.
    if (year===2026 && season2026[kind]) {
      const saved = Response.json({...season2026[kind],snapshot:'2026-12-14'},{
        headers:{'Cache-Control':'public, max-age=180','X-Paddock-Source':'2026-round-23'}
      });
      ctx.waitUntil(caches.default.put(key,saved.clone()));
      return saved;
    }
    return Response.json({error:'Unavailable'},{status:503,headers:{'Cache-Control':'no-store'}});
  }
}
