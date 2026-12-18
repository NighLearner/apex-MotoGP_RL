// Offline checks for the four feeds, including provider failures and cache isolation.
// Run from aaa with node tools/checks/paddock-check.mjs.
import assert from 'node:assert/strict';
import { paddockFeed } from '../../worker/paddock.js';

const responses = new Map();
globalThis.caches = {default:{
  match:async k => responses.get(k.url)?.clone(),
  put:async (k,r) => responses.set(k.url,r)
}};
const year = new Date().getUTCFullYear();
const url = 'https://www.formula1.com/en/latest/article/test';
let calls = 0, offline = false;
globalThis.fetch = async (input,options) => {
  // This Worker's compatibility date only supports manual or follow.
  assert.equal(options.redirect,'manual');
  calls++;
  if (offline) return new Response(null,{status:503});
  if (input.endsWith('.xml')) return new Response(
    '<item><title>Tyres &amp; pace</title><link>'+url+'</link></item>'+
    '<item><title>External</title><link>https://example.org/</link></item>');
  if (input.includes('standings/')) {
    const driver = input.endsWith('/driverstandings/');
    const row = {position:'1',points:'10',wins:'1',Driver:{givenName:'Test',familyName:'Driver'},Constructor:{name:'Sample'}};
    return Response.json({MRData:{StandingsTable:{round:'2',StandingsLists:[{[driver?'DriverStandings':'ConstructorStandings']:[row]}]}}});
  }
  const race = {raceName:'Test GP',round:'1',Circuit:{circuitId:'monza'},date:year+'-05-12',time:'15:00:00Z',
    Qualifying:{date:year+'-05-11',time:'12:00:00Z'},FirstPractice:{date:year+'-05-10',time:'14:00:00Z'}};
  return Response.json({MRData:{RaceTable:{Races:input.endsWith('/'+year+'/')?[race]:[]}}});
};
const get = (kind,method='GET') => paddockFeed(new Request('https://test.invalid/api/paddock/'+kind,{method}),{waitUntil(){}});
assert.equal((await get('other')).status,404);
assert.equal((await get('drivers','POST')).status,404);
assert.equal(calls,0);
const items = async k => (await (await get(k)).json()).items;
assert.deepEqual(await items('news'),[{title:'Tyres & pace',url}]);
offline = true;
const down=await get('drivers');
if (year===2026) {
  assert.equal(down.status,200);
  assert.equal(down.headers.get('X-Paddock-Source'),'2026-round-23');
  assert.equal((await down.json()).items.length,25);
} else assert.equal(down.status,503);
assert.equal((await items('news?unused=true')).length,1);
assert.equal(calls,2);
responses.clear();
assert.equal((await get('news')).status,503);
offline = false;
assert.equal((await items('drivers'))[0].name,'Test Driver');
assert.equal((await items('teams'))[0].name,'Sample');
const races = await items('calendar');
assert.equal(races.length,1);
assert.deepEqual(races[0].sessions.map(s=>s[0]),['FirstPractice','Qualifying','Race']);
assert.equal(races[0].sessions.at(-1)[1],Date.parse(year+'-05-12T15:00Z'));
console.log('Paddock feeds, retry, cache isolation, standings and calendar passed');
