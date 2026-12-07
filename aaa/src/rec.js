// A recording of every race driven on this computer's own copy of the game (the address is localhost): what the player
// pressed, what the car did with it, and where every AI car was. It goes to the server the game came from
// (vite.config.js, /__rec), which appends it to tools/perf/races/<id>.ndjson, one line of JSON each. On the public site
// nothing is recorded and nothing is sent. Read a recording with tools/circuits/drive-read.mjs.
const EVERY = 8, AI_EVERY = 5; // one row for every 8 steps of 2 ms (62.5 rows a second); the AI cars on every fifth row
const COLS = ['clock', 'raceT', 'phase', 's', 'd', 'vx', 'vy', 'yaw', 'wheel', 'throttle', 'brake', 'gear', 'offWheels', 'hit', 'keys', 'stick', 'padThrottle', 'padBrake', 'air', 'crossings'];
// phase: 0 on the grid, 1 racing. yaw: the car's heading against the road's (rad). wheel: the front wheels' angle (rad).
// keys: 1 left, 2 right, 4 throttle, 8 brake, 16 Auto drive. stick and pad values: what the controller gave (null: not used).
// air: the share of the usual air drag the car has (under 1 in a slipstream).

export function makeRec() {
  let id = '', rows = [], n = 0, off = !/^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const r3 = v => Math.round(v * 1000) / 1000, r1 = v => Math.round(v * 10) / 10, ax = v => v === undefined ? null : r3(v);
  function send() {
    if (off || !id || !rows.length) return;
    const body = rows.join('\n') + '\n'; rows = [];
    fetch('/__rec?id=' + id, { method: 'POST', body }).then(r => { if (!r.ok) off = true; }).catch(() => { off = true; });
  }
  return {
    get id() { return off ? '' : id; },
    begin(head) {
      if (off) return;
      try { send(); id = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '-' + head.circuit; n = 0; rows = [JSON.stringify({ k: 'head', at: new Date().toISOString(), row: EVERY * 0.002, cols: COLS, ...head })]; send(); } catch { off = true; }
    },
    // once for every step of the race
    step(raceT, phase, car, T, tin, auto, rivals, crossings, air) {
      if (off || !id || n++ % EVERY) return;
      try {
        const k = (n - 1) / EVERY, yaw = Math.atan2(Math.sin(car.h - T.th[car.idx]), Math.cos(car.h - T.th[car.idx]));
        rows.push(JSON.stringify([r3((n - 1) * 0.002), r3(raceT), phase, r1(car.s), r3(car.d), r3(car.vx), r3(car.vy), r3(yaw), r3(car.delta), r3(car.thr), r3(car.brk), car.gear, car.grassWheels, r3(car.hit),
          (tin.left ? 1 : 0) | (tin.right ? 2 : 0) | (tin.accel ? 4 : 0) | (tin.brake ? 8 : 0) | (auto ? 16 : 0), ax(tin.steer), ax(tin.accelAxis), ax(tin.brakeAxis), r3(air), crossings]));
        if (rivals && k % AI_EVERY === 0) rows.push(JSON.stringify(['ai', r3((n - 1) * 0.002), ...rivals.map(r => [r1(r.car.s), r3(r.car.d), r3(r.car.vx), r.crossings])]));
        if (rows.length >= 150) send();
      } catch { off = true; }
    },
    mark(k, data) { if (off || !id) return; try { rows.push(JSON.stringify({ k, ...data })); send(); } catch { off = true; } }
  };
}
