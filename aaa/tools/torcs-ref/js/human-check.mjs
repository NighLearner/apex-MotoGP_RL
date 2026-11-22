/* Throwaway check of src/torcs/human.js with a fake car. Run: node tools/torcs-ref/js/human-check.mjs */
import assert from 'node:assert/strict';
import { createHuman } from '../../../src/torcs/human.js';

const DT = 0.004;
const R = 0.33;

function fakeCar(vx = 0)
{
	const wheel = () => ({ spinVel: vx / R });
	return {
		info: { wheel: [0, 1, 2, 3].map(() => ({ wheelRadius: R })) },
		pub: {
			DynGC: { pos: { az: 0 }, vel: { x: vx, y: 0 } },
			DynGCg: { vel: { x: vx, y: 0 } },
			speed: Math.abs(vx),
			trkPos: { seg: { type: 3, angle: [0, 0, 0, 0, 0, 0, 0] }, toStart: 0 }
		},
		race: { laps: 0 },
		priv: {
			wheel: [wheel(), wheel(), wheel(), wheel()],
			gear: 1,
			gearOffset: 1,
			gearNb: 7,
			gearRatio: [-9.0, 0, 11.2, 8.4, 6.6, 5.4, 4.6, 4.0, 0, 0],
			enginerpmRedLine: 1800,
			enginerpm: 1000,
			brakeRepartitionCmd: 0,
			repCmdMaxClicks: 5
		},
		ctrl: {}
	};
}

function run(h, car, input, steps, t0 = 2.0)
{
	const out = [];
	for (let i = 0; i < steps; i++) {
		h.drive(car, input, DT, t0 + (i + 1) * DT);
		out.push({ ...car.ctrl });
	}
	return out;
}

const fmt = (x) => x.toFixed(4);

{
	console.log('-- steering ramp, left key held, 0 m/s and 60 m/s');
	for (const v of [0, 60]) {
		const h = createHuman();
		const car = fakeCar(v);
		h.newRace(car);
		const o = run(h, car, { left: true }, 250);
		console.log(`v=${v}: steer after 0.1 s ${fmt(o[24].steer)}, 0.4 s ${fmt(o[99].steer)}, 1.0 s ${fmt(o[249].steer)}`);
		assert.ok(o[24].steer > 0 && o[99].steer > o[24].steer);
		if (v === 0) {
			assert.ok(Math.abs(o[99].steer - 1.25 * 0.4) < 1e-9);
			assert.equal(o[249].steer, 1);
		}
		const r = run(h, car, {}, 1);
		assert.equal(r[0].steer, 0);
		const rr = run(h, car, { right: true }, 25);
		assert.ok(rr[24].steer < 0);
		console.log(`       released: ${r[0].steer}; right key 0.1 s: ${fmt(rr[24].steer)}`);
	}
}

{
	console.log('-- throttle key ramp (10 per second after t > 1 s, none before)');
	const h = createHuman({ 'ASR on': 'no' });
	const car = fakeCar(20);
	h.newRace(car);
	const early = run(h, car, { accel: true }, 1, 0.0);
	const h2 = createHuman({ 'ASR on': 'no' });
	h2.newRace(car);
	const late = run(h2, car, { accel: true }, 30);
	console.log(`t<1: first call accel ${early[0].accelCmd}; t>1: ${late.slice(0, 4).map((c) => fmt(c.accelCmd)).join(' ')} ... ${fmt(late[29].accelCmd)}`);
	assert.equal(early[0].accelCmd, 1);
	assert.ok(Math.abs(late[0].accelCmd - 0.04) < 1e-12);
	assert.equal(late[29].accelCmd, 1);
}

{
	console.log('-- ABS: front wheels locked at 40 m/s');
	const h = createHuman();
	const car = fakeCar(40);
	h.newRace(car);
	const free = run(h, car, { brake: true }, 50)[49].brakeCmd;
	car.priv.wheel[0].spinVel = 0;
	car.priv.wheel[1].spinVel = 0;
	const locked = run(h, car, { brake: true }, 1)[0].brakeCmd;
	const hOff = createHuman({ 'ABS on': 'no' });
	hOff.newRace(car);
	const off = run(hOff, car, { brake: true }, 50)[49].brakeCmd;
	console.log(`brake: wheels rolling ${fmt(free)}, fronts locked ${fmt(locked)}, ABS off ${fmt(off)}`);
	assert.equal(free, 1);
	assert.ok(Math.abs(locked - 0.2) < 1e-12);
	assert.equal(off, 1);
}

{
	console.log('-- ASR: rear wheels 7 m/s faster than the car at 20 m/s');
	const h = createHuman();
	const car = fakeCar(20);
	h.newRace(car);
	const grip = run(h, car, { accel: true }, 50)[49].accelCmd;
	car.priv.wheel[2].spinVel = 27 / R;
	car.priv.wheel[3].spinVel = 27 / R;
	const spin = run(h, car, { accel: true }, 1)[0].accelCmd;
	const hOff = createHuman({ 'ASR on': 'no' });
	hOff.newRace(car);
	const off = run(hOff, car, { accel: true }, 50)[49].accelCmd;
	console.log(`accel: grip ${fmt(grip)}, rears spinning ${fmt(spin)}, ASR off ${fmt(off)}`);
	assert.equal(grip, 1);
	assert.ok(Math.abs(spin - 0.5) < 1e-9);
	assert.equal(off, 1);
}

{
	console.log('-- automatic gear change');
	const h = createHuman();
	const car = fakeCar(0);
	h.newRace(car);
	const omega = 1800 * R * 0.95;
	const up = omega / 11.2;
	car.priv.gear = 0;
	assert.equal(run(h, car, { accel: true }, 1)[0].gear, 1);
	car.priv.gear = 1;
	car.pub.speed = car.pub.DynGC.vel.x = up + 0.1;
	assert.equal(run(h, car, { accel: true }, 1)[0].gear, 2);
	car.priv.gear = 2;
	car.pub.speed = car.pub.DynGC.vel.x = up - 3.9;
	assert.equal(run(h, car, { accel: true }, 1)[0].gear, 2);
	car.pub.speed = car.pub.DynGC.vel.x = up - 4.1;
	assert.equal(run(h, car, { accel: true }, 1)[0].gear, 1);
	console.log(`1->2 above ${fmt(up)} m/s, 2->1 below ${fmt(up - 4)} m/s`);
}

{
	console.log('-- auto clutch on a gear change, auto reverse');
	const h = createHuman();
	const car = fakeCar(0);
	h.newRace(car);
	car.priv.gear = 0;
	const o = run(h, car, { accel: true }, 3);
	console.log(`neutral -> 1: clutch ${o.map((c) => fmt(c.clutchCmd)).join(' ')}`);
	assert.ok(Math.abs(o[0].clutchCmd - 2 * (0.332 - 1 / 65 - DT)) < 1e-12);

	car.priv.gear = 1;
	const rev = run(h, car, { brake: true }, 2);
	assert.equal(rev[0].gear, -1);
	assert.equal(h.HCtx.AutoReverseEngaged, 1);
	car.priv.gear = -1;
	const back = run(h, car, { brake: true }, 40)[39];
	console.log(`brake key at standstill: gear ${rev[0].gear}; held: accel ${fmt(back.accelCmd)} brake ${fmt(back.brakeCmd)} gear ${back.gear}`);
	assert.equal(back.brakeCmd, 0);
	assert.ok(back.accelCmd > 0);
	const fwd = run(h, car, { accel: true }, 2);
	assert.equal(fwd[0].gear, 1);
	assert.equal(h.HCtx.AutoReverseEngaged, 0);
}

{
	console.log('-- manual transmission, shift edges: key acts on release, joystick button on press');
	const car = fakeCar(20);
	car.priv.gear = 2;
	const hk = createHuman({ transmission: 'manual', 'up shift': 'e', 'down shift': 'q' });
	hk.newRace(car);
	const k = [
		run(hk, car, { gearUp: true }, 2).map((c) => c.gear),
		run(hk, car, {}, 2).map((c) => c.gear)
	];
	const hb = createHuman({ transmission: 'manual' });
	hb.newRace(car);
	const b = [
		run(hb, car, { gearUp: true }, 2).map((c) => c.gear),
		run(hb, car, {}, 2).map((c) => c.gear)
	];
	console.log(`key:    held ${k[0]} released ${k[1]}`);
	console.log(`button: held ${b[0]} released ${b[1]}`);
	assert.deepEqual(k, [[2, 2], [3, 2]]);
	assert.deepEqual(b, [[3, 2], [2, 2]]);
}

{
	console.log('-- gamepad axes');
	const h = createHuman({ 'ASR on': 'no', 'ABS on': 'no' });
	const car = fakeCar(0);
	h.newRace(car);
	const c = (input) => run(h, car, input, 1)[0];
	const centre = c({ steer: 0, accelAxis: 0, brakeAxis: 0 });
	const left = c({ steer: -1, accelAxis: 0.5, brakeAxis: 0 });
	const right = c({ steer: 0.5, accelAxis: 1, brakeAxis: 0.25 });
	const dead = c({ steer: 0.03 });
	car.pub.speed = 60;
	const fast = c({ steer: -1 });
	console.log(`centre steer ${centre.steer}, full left ${fmt(left.steer)}, half right ${fmt(right.steer)}, inside dead zone ${dead.steer}, full left at 60 m/s ${fmt(fast.steer)}`);
	console.log(`accelAxis 0.5 -> ${fmt(left.accelCmd)}, 1 -> ${fmt(right.accelCmd)}, brakeAxis 0.25 -> ${fmt(right.brakeCmd)}`);
	assert.equal(Math.abs(centre.steer), 0);
	assert.equal(Math.abs(dead.steer), 0);
	assert.ok(left.steer > 0.9 && right.steer < -0.3);
	assert.ok(Math.abs(left.accelCmd - 0.5) < 1e-12 && right.accelCmd === 1 && Math.abs(right.brakeCmd - 0.25) < 1e-12);
}

console.log('ok');
