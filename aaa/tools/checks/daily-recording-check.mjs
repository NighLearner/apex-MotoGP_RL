// Local, isolated leaderboard. Never uses the game's data directory or a deployed endpoint.
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeBoard } from '../../server/board.mjs';
import { makeTape, dailyTape, poseAt } from '../../src/replay.js';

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
  await request('daily/recording',{...rec,time:89,cols:rec.cols.map(c=>c.slice(0,1781))},409);
  console.log('Daily recording checks passed');
} finally {
  await new Promise(resolve => server.close(resolve));
  await new Promise(resolve => setTimeout(resolve,350));
  await rm(root,{recursive:true,force:true});
}
