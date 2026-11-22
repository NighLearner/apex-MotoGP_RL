/***************************************************************************
 *                                                                         *
 *   This program is free software; you can redistribute it and/or modify  *
 *   it under the terms of the GNU General Public License as published by  *
 *   the Free Software Foundation; either version 2 of the License, or     *
 *   (at your option) any later version.                                   *
 *                                                                         *
 ***************************************************************************/

/* JavaScript port of the TORCS simuv2 car physics (commit ff5c1aa): one car on a ground object.

   const sim = createSim(carXmlText, ground, { x: 0, y: 0, yaw: 0 });
   sim.car.ctrl.accelCmd = 1; sim.car.ctrl.gear = 1;     // or sim.step({ accelCmd: 1, gear: 1 })
   sim.step();                                            // one step of 0.002 s
   sim.car.pub.DynGCg.pos.x                               // state, in the car.h layout

   sim.car  is the tCarElt of interfaces/car.h (info, pub, race, priv, ctrl, pitcmd).
   sim.simu is the internal tCar of simuv2/carstruct.h (wheel[i], engine, transmission, ...).

   Axes and units are TORCS's: X forward at yaw 0, Y left, Z up, SI units, angles in radians.
   Wheel order: FRNT_RGT, FRNT_LFT, REAR_RGT, REAR_LFT.

   The ground object stands for the track. The physics calls only these functions on it, each
   shaped after the robottools function of the same name (libs/robottools/rttrack.cpp):

   RtTrackGlobal2LocalD(seg, X, Y, p, type)
   RtTrackGlobal2Local(seg, X, Y, p, type)
       Fill the local position p = { seg, type, toStart, toRight, toMiddle, toLeft } for the world
       point (X, Y). seg is a hint: the main segment the car was on last. type is TR_LPOS_MAIN
       (p.seg = the main road segment), TR_LPOS_SEGMENT (p.seg = the segment the point really is
       on, side or border included, toRight/toLeft relative to it) or TR_LPOS_TRACK. The two
       functions differ only by float/double arguments in C; they may be the same function.
       p.seg must have: surface { kFriction, kRollRes, kRoughness, kRoughWaveLen, kDammage,
       kRebound }, width (only read for a broken or eliminated car) and, for RemoveCar, side[].
   RtTrackHeightL(p)                 ground height at a local position
   RtTrackHeightG(seg, X, Y)         ground height at a world point
   RtTrackSurfaceNormalL(p, norm)    write the unit ground normal into norm { x, y, z }
   RtTrackSideTgAngleL(p)            track direction (angle of the tangent) at p
   RtTrackGetSideNeighbourSeg(main, current, side)
       The segment next to current on that side (TR_SIDE_LFT / TR_SIDE_RGT), or null. Only called
       for a wheel closer than half a tyre width to the edge of its segment (p.toLeft or
       p.toRight below tirewidth / 2); friction and rolling resistance are then blended.
   RtTrackLocal2Global(p, out, flag) optional; write out.x, out.y. Only used to park a car that
       is out of the race. */

import {
	RCM_MAX_DT_SIMU, RM_RACE_RUNNING, TR_LPOS_MAIN, newCarElt, newSituation
} from './interfaces.js';
import { NORM0_2PI } from './tgf.js';
import { Sim } from './sim.js';
import { GfParmReadBuf } from './params.js';
import { SimInit, SimConfig, SimUpdate } from './simu.js';

export * from './interfaces.js';
export { GfParmReadBuf, GfParmGetNum, GfParmGetStr, GfParmGetEltNb, GfParmGetNumBoundaries, GfParmUnit2SI, GfParmSI2Unit } from './params.js';
export { SimInit, SimConfig, SimUpdate } from './simu.js';
export { Sim } from './sim.js';

/* Create the simulation of one car.

   carXml   text of a TORCS car file (or a handle from GfParmReadBuf)
   ground   see above
   options  x, y, yaw      start position and heading in the world (default 0, 0, 0)
            heightInit     start height of the car's centre of gravity above the ground; the
                           car then settles on its springs (default 0.2, the "initial height" of
                           the TORCS race files)
            speed          start speed along the car's x axis (default 0)
            skillLevel     0 rookie .. 3 pro (default 3). Below 3 the tyres get extra grip while
                           sliding (simSkidFactor) and damage counts less.
            fuelFactor, damageFactor, tireFactor
                           the race rules handed to SimInit (default 1, 1, 0; tireFactor above 0
                           turns the tyre temperature and wear model on, for skill level 3 only)
            maxDammage     damage above this ends the car's race, 0 = never (default 10000)
            raceState      tSituation raceInfo.state (default RM_RACE_RUNNING)
            fuel           start fuel in litres (default: the car file's "initial fuel")
            resolveEntity  for car files that include other files, see GfParmReadBuf
            paramLog       an array: receives every parameter read while configuring the car */
export function createSim(carXml, ground, options) {
	options = options || {};

	const carHandle = (typeof carXml === 'string') ? GfParmReadBuf(carXml, { resolveEntity: options.resolveEntity }) : carXml;

	const s = newSituation();
	const carElt = newCarElt();
	s.raceInfo.ncars = 1;
	s.cars = [carElt];
	s.raceInfo.maxDammage = (options.maxDammage !== undefined) ? options.maxDammage : 10000;
	s.raceInfo.state = (options.raceState !== undefined) ? options.raceState : RM_RACE_RUNNING;
	s.deltaTime = RCM_MAX_DT_SIMU;

	carElt.index = 0;
	carElt.info.skillLevel = (options.skillLevel !== undefined) ? options.skillLevel : 3;
	carElt.priv.carHandle = carHandle;

	const rules = {
		fuelFactor: (options.fuelFactor !== undefined) ? options.fuelFactor : 1.0,
		damageFactor: (options.damageFactor !== undefined) ? options.damageFactor : 1.0,
		tireFactor: (options.tireFactor !== undefined) ? options.tireFactor : 0.0
	};
	SimInit(1, ground, rules.fuelFactor, rules.damageFactor, rules.tireFactor);
	const carTable = Sim.SimCarTable;

	/* The part of initStartingGrid (raceengineclient/raceinit.cpp) that reaches the physics. */
	const x = options.x || 0;
	const y = options.y || 0;
	carElt.pub.DynGC.vel.x = options.speed || 0;
	ground.RtTrackGlobal2LocalD(null, x, y, carElt.pub.trkPos, TR_LPOS_MAIN);
	carElt.pub.DynGC.pos.x = x;
	carElt.pub.DynGC.pos.y = y;
	carElt.pub.DynGC.pos.az = NORM0_2PI(options.yaw || 0);
	carElt.pub.DynGC.pos.z = ground.RtTrackHeightL(carElt.pub.trkPos) + ((options.heightInit !== undefined) ? options.heightInit : 0.2);

	if (options.paramLog) carHandle.log = options.paramLog;
	SimConfig(carElt, null);
	carHandle.log = null;

	const car = carTable[0];
	if (options.fuel !== undefined) {
		car.fuel = options.fuel;
		if (car.fuel > car.tank) car.fuel = car.tank;
	}
	carElt.priv.fuel = car.fuel;

	/* The simuv2 globals are module-wide; point them at this simulation before each step so
	   that more than one simulation can exist. */
	function activate() {
		Sim.SimCarTable = carTable;
		Sim.SimNbCars = 1;
		Sim.ground = ground;
		Sim.rulesFuelFactor = Math.fround(rules.fuelFactor);
		Sim.rulesDamageFactor = Math.fround(rules.damageFactor);
		Sim.rulesTireFactor = Math.fround(rules.tireFactor);
	}

	return {
		car: carElt,
		simu: car,
		s: s,
		ground: ground,
		carHandle: carHandle,
		dt: RCM_MAX_DT_SIMU,
		steps: 0,

		/* Advance by one step of 0.002 s. ctrl, when given, is copied into car.ctrl first
		   (steer, accelCmd, brakeCmd, clutchCmd, gear, brakeRepartitionCmd). Note that the
		   physics itself may lower car.ctrl.accelCmd during a gear change, as in TORCS. */
		step(ctrl) {
			if (ctrl) {
				const c = carElt.ctrl;
				if (ctrl.steer !== undefined) c.steer = ctrl.steer;
				if (ctrl.accelCmd !== undefined) c.accelCmd = ctrl.accelCmd;
				if (ctrl.brakeCmd !== undefined) c.brakeCmd = ctrl.brakeCmd;
				if (ctrl.clutchCmd !== undefined) c.clutchCmd = ctrl.clutchCmd;
				if (ctrl.gear !== undefined) c.gear = ctrl.gear;
				if (ctrl.brakeRepartitionCmd !== undefined) c.brakeRepartitionCmd = ctrl.brakeRepartitionCmd;
			}
			activate();
			s.currentTime += RCM_MAX_DT_SIMU;
			SimUpdate(s, RCM_MAX_DT_SIMU, -1);
			this.steps++;
		},

		/* A flat copy of the values most callers want. */
		state() {
			return {
				t: this.steps * RCM_MAX_DT_SIMU,
				X: car.DynGCg.pos.x, Y: car.DynGCg.pos.y, Z: car.DynGCg.pos.z,
				roll: car.DynGCg.pos.ax, pitch: car.DynGCg.pos.ay, yaw: car.DynGCg.pos.az,
				vx: car.DynGC.vel.x, vy: car.DynGC.vel.y, vz: car.DynGC.vel.z,
				yawRate: car.DynGC.vel.az,
				speed: car.speed,
				rads: car.engine.rads,
				gear: car.transmission.gearbox.gear,
				fuel: car.fuel,
				dammage: car.dammage,
				spinVel: [car.wheel[0].spinVel, car.wheel[1].spinVel, car.wheel[2].spinVel, car.wheel[3].spinVel],
				fz: [car.wheel[0].forces.z, car.wheel[1].forces.z, car.wheel[2].forces.z, car.wheel[3].forces.z]
			};
		}
	};
}
