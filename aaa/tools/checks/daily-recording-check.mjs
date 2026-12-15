// Local, isolated leaderboard. Never uses the game's data directory or a deployed endpoint.
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeBoard } from '../../server/board.mjs';
import { makeTape, dailyTape, poseAt } from '../../src/replay.js';
import { TAPE_TOP } from '../../server/daily.mjs';

const root = await mkdtemp(join(tmpdir(), 'daily-lap-'));
const server = http.createServer(makeBoard(join(root, 'board.json')));
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
let client = 1;
async function request(path, body, expected = 200) {
  const r = await fetch('http://127.0.0.1:' + server.address().port + '/' + path, {
    method:body ? 'POST' : 'GET', headers:{'cf-connecting-ip':'127.0.0.' + client},
    body:body && JSON.stringify(body)
  });
  assert.equal(r.status,expected,path);
  return r.json();
}
try {
  const { day,circuit } = await request('daily');
  const { handle,key } = await request('claim',{handle:'LapTest'});
  const lap = { handle,key,circuit,team:'ferrari',time:90 };
  const tape = makeTape({ cars:[{}] });
  for (let i=0;i<=1800;i++) tape.add([{x:i/2, v:10, gear:3, rpm:7200}]);
  const rec = { ...lap,day,shape:'abc.42',cols:tape.cols[0].map(c => Array.from(c.subarray(0,tape.n))) };
  const path = 'daily/recording?day=' + day + '&handle=' + handle + '&time=90';
  await request('daily/recording',rec,409);
  await request('daily/lap',lap);
  await request('daily/recording',{...rec,key:'incorrect'},403);
  await request('daily/recording',{...rec,cols:[]},409);
  await request('daily/recording',{...rec,time:89},409);
  await request('daily/recording',rec);
  const result = await request(path);
  assert.deepEqual(Object.keys(result).sort(),['cols','shape']);
  assert.ok((await request('daily')).laps[0].replay);
  const playback = dailyTape(result,{cars:[{me:true}]});
  assert.ok(Math.abs(poseAt(playback,0,12.125,{}).x - 121.25) < 0.01);
  await request('daily/lap',{...lap,time:89});
  await request(path,null,404);
  assert.ok(!(await request('daily')).laps[0].replay);
  for(let i=0;i<10;i++) {
    client++;
    const user = await request('claim',{handle:'Other'+i});
    await request('daily/lap',{...lap,handle:user.handle,key:user.key,time:75+i});
  }
  await request('daily/recording',{...rec,time:89,cols:rec.cols.map(c=>c.slice(0,1781))}); // place 11: kept, but not for players
  await request('daily/recording?day=' + day + '&handle=' + handle + '&time=89',null,404);
  await request('daily/recording',{...rec,time:88,cols:rec.cols.map(c=>c.slice(0,1761))},409); // not the player's best
  // Top 1,000 (TAPE_TOP): places 11 and 12 are kept but not shown to players (REPLAY_TOP), and yesterday's set stays.
  const users = [];
  for (const t of [91, 92]) {
    client++;
    const user = await request('claim',{handle:'Deep'+t});
    await request('daily/lap',{...lap,handle:user.handle,key:user.key,time:t});
    users.push({ ...user, t });
  }
  const long = makeTape({ cars:[{}] });
  for (let i=0;i<=2000;i++) long.add([{x:i/2, v:10, gear:3, rpm:7200}]);
  const tapeOf = t => ({ ...rec, time:t, cols:long.cols[0].map(c => Array.from(c.subarray(0, t * 20 + 1))) });
  for (const user of users) await request('daily/recording',{...tapeOf(user.t),handle:user.handle,key:user.key});
  const board = await request('daily');
  const row = h => board.laps.find(l => l.handle === h);
  assert.equal(board.laps.findIndex(l => l.handle === 'Deep92'), 12);
  assert.equal(row('Deep91').replay, false, 'place 11 is not offered to players');
  assert.equal(row('Deep92').replay, false, 'place 12 is not offered to players');
  await request('daily/recording?day=' + day + '&handle=deep91&time=91',null,404);
  await new Promise(resolve => setTimeout(resolve,400));
  const stored = () => JSON.parse(readFileSync(join(root,'board.json'),'utf8')).tapes;
  assert.deepEqual(Object.keys(stored()[day]).sort(),['deep91','deep92','laptest']);
  assert.equal(stored()[day].deep91.time,91);
  // the day turns: yesterday's laps are still kept; two days on they are gone
  const realNow = Date.now;
  try {
    Date.now = () => realNow() + 864e5;
    const next = await request('daily');
    assert.equal(next.day, day + 1);
    client++;
    const late = await request('claim',{handle:'Late1'});
    await request('daily/lap',{...lap,circuit:next.circuit,handle:late.handle,key:late.key,time:80});
    await request('daily/recording',{...tapeOf(80),day:day + 1,handle:late.handle,key:late.key});
    await new Promise(resolve => setTimeout(resolve,400));
    assert.ok(stored()[day]?.deep91, 'yesterday is kept');
    assert.ok(stored()[day + 1]?.late1, 'today is kept');
    Date.now = () => realNow() + 2 * 864e5;
    const third = await request('daily');
    client++;
    const later = await request('claim',{handle:'Late2'});
    await request('daily/lap',{...lap,circuit:third.circuit,handle:later.handle,key:later.key,time:80});
    await request('daily/recording',{...tapeOf(80),day:day + 2,handle:later.handle,key:later.key});
    await new Promise(resolve => setTimeout(resolve,400));
    assert.ok(!stored()[day], 'two days back is deleted');
    assert.ok(stored()[day + 1]?.late1 && stored()[day + 2]?.late2);
  } finally { Date.now = realNow; }
  // a lap below the top 1,000 is refused (TAPE_TOP drivers faster on a separate board)
  await capCheck();
  console.log('Daily recording checks passed');
} finally {
  await new Promise(resolve => server.close(resolve));
  await new Promise(resolve => setTimeout(resolve,350));
  await rm(root,{recursive:true,force:true});
}

async function capCheck() {
  const dir = await mkdtemp(join(tmpdir(), 'daily-cap-'));
  const srv = http.createServer(makeBoard(join(dir, 'board.json')));
  await new Promise(resolve => srv.listen(0,'127.0.0.1',resolve));
  let ip = 0;
  const ask = async (path, body, expected = 200) => {
    const r = await fetch('http://127.0.0.1:' + srv.address().port + '/' + path, { method:body ? 'POST' : 'GET', headers:{'cf-connecting-ip':'10.0.' + (++ip)}, body:body && JSON.stringify(body) });
    assert.equal(r.status,expected,path); return r.json();
  };
  try {
    const { day,circuit } = await ask('daily');
    const tape = makeTape({ cars:[{}] });
    for (let i=0;i<=1900;i++) tape.add([{x:i/2, v:10, gear:3, rpm:7200}]);
    const tapeOf = t => ({ day, shape:'abc.42', time:t, cols:tape.cols[0].map(c => Array.from(c.subarray(0, t * 20 + 1))) });
    const edge = await ask('claim',{handle:'EdgeCase'});
    for (let i=0;i<TAPE_TOP - 1;i++) {
      const u = await ask('claim',{handle:'Fast' + i});
      await ask('daily/lap',{handle:u.handle,key:u.key,circuit,team:'ferrari',time:30 + i / 100});
    }
    await ask('daily/lap',{handle:edge.handle,key:edge.key,circuit,team:'ferrari',time:94});
    await ask('daily/recording',{...tapeOf(94),handle:edge.handle,key:edge.key});
    const u = await ask('claim',{handle:'TooSlow'});
    await ask('daily/lap',{handle:u.handle,key:u.key,circuit,team:'ferrari',time:95});
    await ask('daily/recording',{...tapeOf(95),handle:u.handle,key:u.key},409);
  } finally {
    await new Promise(resolve => srv.close(resolve));
    await new Promise(resolve => setTimeout(resolve,350));
    await rm(dir,{recursive:true,force:true});
  }
}
