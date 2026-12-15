// Alternate the driver in front. Steering after contact makes the excursion
// repeatable without injecting a contact, warning or verdict.
import assert from 'node:assert/strict';
export async function checkContacts(A,B,both,sleep) {
  let previous={},assigned=0;
  await both(p=>p.ev(`(()=>{
    const c=__apx.race.control,hit=c.hit;
    c.hit=(...args)=>{
      hit(...args);
      if(window.pushWide && c.impact()!==window.before)__apx.key('ArrowRight',true);
    };
    __apx.race.warn=3;
    return 1;
  })()`));
  for(let i=0;i<6;i++){
    const front=i%2?B:A, rear=i%2?A:B;
    await both(p=>p.ev(`window.before=__apx.race.control.impact();window.pushWide=${p===front};
      __apx.key('ArrowUp',false);__apx.key('ArrowRight',false);
      __apx.S.tc.place(${p===front?160:120},0);1`));
    await sleep(900);
    await rear.ev(`__apx.key('ArrowUp',true);1`);
    await sleep(1450);
    await front.ev(`__apx.key('ArrowUp',true);1`);
    await sleep(3650);
    const results=await both(p=>p.ev(`(()=>{
      const {mp,race}=__apx;
      return {id:mp.id,ping:Math.round(mp.ping),hit:race.control.impact()!==window.before,
        costs:Object.fromEntries(race.control.costs),warn:race.warn,pen:race.pen,text:decision.innerText};
    })()`));
    const [v,r]=front===A?results:results.reverse();
    console.log(JSON.stringify({victim:v,rear:r}));
    assert.ok(v.hit && r.hit);
    assert.equal(v.pen,0);assert.equal(v.warn,3);
    assert.match(v.text,/forced off track/i);
    for(const client of results)assert.equal(client.costs[v.id]||0,previous[v.id]||0);
    assert.deepEqual(v.costs,r.costs);
    const delta=(v.costs[r.id]||0)-(previous[r.id]||0);
    assert.ok(delta===5||delta===0);
    if(delta)assigned++;
    previous=v.costs;
  }
  assert.ok(assigned>0);
  assert.deepEqual([...A.errors,...B.errors],[]);
  console.log('Six protected exits, rear driver penalised',assigned,'times');
}
