/***************************************************************************

    file                 : simu.cpp
    created              : Sun Mar 19 00:07:53 CET 2000
    copyright            : (C) 2000-2017 by Eric Espie, Bernhard Wymann
    email                : torcs@free.fr
    version              : $Id$

 ***************************************************************************/

/***************************************************************************
 *                                                                         *
 *   This program is free software; you can redistribute it and/or modify  *
 *   it under the terms of the GNU General Public License as published by  *
 *   the Free Software Foundation; either version 2 of the License, or     *
 *   (at your option) any later version.                                   *
 *                                                                         *
 ***************************************************************************/

/* Ported to JavaScript from TORCS simuv2 (commit ff5c1aa). */
/* Left out: SimReConfig (set-up changes and refuelling at a pit stop), SimAdjustPitCarSetupParam,
   SimShutdown. In RemoveCar the SOLID call is left out. */

import { MIN, MAX, RAD2DEG, DIST, NORM_PI_PI } from './tgf.js';
import { Sim } from './sim.js';
import {
	RM_CAR_STATE_BROKEN, RM_CAR_STATE_ELIMINATED, RM_CAR_STATE_FINISH, RM_CAR_STATE_PULLUP,
	RM_CAR_STATE_PULLSIDE, RM_CAR_STATE_PULLDN, RM_CAR_STATE_OUT, RM_CAR_STATE_NO_SIMU,
	RM_CAR_STATE_PIT, RM_CAR_STATE_OUTOFGAS, RM_CAR_STATE_DNF, RM_RACE_PRESTART,
	TR_SIDE_LFT, TR_SIDE_RGT, TR_TOLEFT, TR_TORIGHT, TR_LPOS_SEGMENT,
	copyDynPt, copyPosd, copyTrkLocPos, newTrkLocPos
} from './interfaces.js';
import { newCar } from './carstruct.js';
import { sgMakeCoordMat4 } from './sg.js';
import { SimAtmosphereUpdate } from './atmosphere.js';
import { SimSteerUpdate } from './steer.js';
import { SimGearboxUpdate, SimTransmissionUpdate } from './transmission.js';
import { SimEngineUpdateTq, SimEngineUpdateRpm } from './engine.js';
import { SimCarConfig, SimCarUpdate, SimCarUpdate2, SimCarUpdateWheelPos } from './car.js';
import { SimBrakeSystemUpdate } from './brake.js';
import { SimAeroUpdate, SimWingUpdate } from './aero.js';
import {
	SimWheelUpdateRide, SimWheelUpdateForce, SimWheelUpdateTire, SimWheelResetWear, SimWheelUpdateRotation
} from './wheel.js';
import { SimAxleUpdate } from './axle.js';
import { SimCarCollideCars } from './collide.js';

const TR_PIT_STATE_FREE = -1;

function isNanOrInf(x) { return Number.isNaN(x) || x === Infinity || x === -Infinity; }

/*
 * Check the input control from robots
 */
function ctrlCheck(car) {
	const trans = car.transmission;
	const clutch = trans.clutch;

	/* sanity check */
	if (isNanOrInf(car.ctrl.accelCmd)) car.ctrl.accelCmd = 0;
	if (isNanOrInf(car.ctrl.brakeCmd)) car.ctrl.brakeCmd = 0;
	if (isNanOrInf(car.ctrl.clutchCmd)) car.ctrl.clutchCmd = 0;
	if (isNanOrInf(car.ctrl.steer)) car.ctrl.steer = 0;

	/* When the car is broken try to send it on the track side */
	if (car.carElt.pub.state & RM_CAR_STATE_BROKEN) {
		car.ctrl.accelCmd = 0.0;
		car.ctrl.brakeCmd = 0.1;
		car.ctrl.gear = 0;
		if (car.trkPos.toRight > car.trkPos.seg.width / 2.0) {
			car.ctrl.steer = 0.1;
		} else {
			car.ctrl.steer = -0.1;
		}
	} else if (car.carElt.pub.state & RM_CAR_STATE_ELIMINATED) {
		car.ctrl.accelCmd = 0.0;
		car.ctrl.brakeCmd = 0.1;
		car.ctrl.gear = 0;
		if (car.trkPos.toRight > car.trkPos.seg.width / 2.0) {
			car.ctrl.steer = 0.1;
		} else {
			car.ctrl.steer = -0.1;
		}
	} else if (car.carElt.pub.state & RM_CAR_STATE_FINISH) {
		/* when the finish line is passed, continue at "slow" pace */
		car.ctrl.accelCmd = MIN(car.ctrl.accelCmd, 0.20);
		if (car.DynGC.vel.x > 30.0) {
			car.ctrl.brakeCmd = MAX(car.ctrl.brakeCmd, 0.05);
		}
	}

	/* check boundaries */
	if (car.ctrl.accelCmd > 1.0) {
		car.ctrl.accelCmd = 1.0;
	} else if (car.ctrl.accelCmd < 0.0) {
		car.ctrl.accelCmd = 0.0;
	}
	if (car.ctrl.brakeCmd > 1.0) {
		car.ctrl.brakeCmd = 1.0;
	} else if (car.ctrl.brakeCmd < 0.0) {
		car.ctrl.brakeCmd = 0.0;
	}
	if (car.ctrl.clutchCmd > 1.0) {
		car.ctrl.clutchCmd = 1.0;
	} else if (car.ctrl.clutchCmd < 0.0) {
		car.ctrl.clutchCmd = 0.0;
	}
	if (car.ctrl.steer > 1.0) {
		car.ctrl.steer = 1.0;
	} else if (car.ctrl.steer < -1.0) {
		car.ctrl.steer = -1.0;
	}

	clutch.transferValue = 1.0 - car.ctrl.clutchCmd;
}

function updatePosMat(carElt) {
	sgMakeCoordMat4(carElt.pub.posMat, carElt.pub.DynGC.pos.x, carElt.pub.DynGC.pos.y, carElt.pub.DynGC.pos.z - carElt.info.statGC.z,
			RAD2DEG(carElt.pub.DynGC.pos.az), RAD2DEG(carElt.pub.DynGC.pos.ax), RAD2DEG(carElt.pub.DynGC.pos.ay));
}

/* Initial configuration */
export function SimConfig(carElt, info) {
	const car = newCar();
	Sim.SimCarTable[carElt.index] = car;

	car.carElt = carElt;
	copyDynPt(car.DynGC, carElt.pub.DynGC);
	copyDynPt(car.DynGCg, car.DynGC);
	car.worldPosX = car.DynGCg.pos.x;
	car.worldPosY = car.DynGCg.pos.y;
	car.publishedPosX = car.DynGCg.pos.x;
	car.publishedPosY = car.DynGCg.pos.y;
	carElt.posX = carElt.pub.DynGC.pos.x;
	carElt.posY = carElt.pub.DynGC.pos.y;
	copyTrkLocPos(car.trkPos, carElt.pub.trkPos);
	car.ctrl   = carElt.ctrl;
	car.params = carElt.priv.carHandle;

	SimCarConfig(car);

	updatePosMat(carElt);
}

const PULL_Z_OFFSET = 3.0;
const PULL_SPD = 0.5;

function RemoveCar(car, s) {
	let i;
	let carElt;
	let trkFlag;
	let travelTime;
	let dang;

	carElt = car.carElt;

	if (carElt.pub.state & RM_CAR_STATE_PULLUP) {
		carElt.pub.DynGC.pos.z += car.restPos.vel.z * Sim.SimDeltaTime;
		carElt.pub.DynGC.pos.az += car.restPos.vel.az * Sim.SimDeltaTime;
		carElt.pub.DynGC.pos.ax += car.restPos.vel.ax * Sim.SimDeltaTime;
		carElt.pub.DynGC.pos.ay += car.restPos.vel.ay * Sim.SimDeltaTime;
		updatePosMat(carElt);

		if (carElt.pub.DynGC.pos.z > (car.restPos.pos.z + PULL_Z_OFFSET)) {
			carElt.pub.state &= ~RM_CAR_STATE_PULLUP;
			carElt.pub.state |= RM_CAR_STATE_PULLSIDE;
		}
		return;
	}

	if (carElt.pub.state & RM_CAR_STATE_PULLSIDE) {
		// Recompute velocity to converge on the parking point without overshooting.
		travelTime = DIST(car.restPos.pos.x, car.restPos.pos.y, carElt.posX, carElt.posY) / PULL_SPD;
		car.restPos.vel.x = (car.restPos.pos.x - carElt.posX) / travelTime;
		car.restPos.vel.y = (car.restPos.pos.y - carElt.posY) / travelTime;

		carElt.posX += car.restPos.vel.x * Sim.SimDeltaTime;
		carElt.posY += car.restPos.vel.y * Sim.SimDeltaTime;
		carElt.pub.DynGC.pos.x = carElt.posX;
		carElt.pub.DynGC.pos.y = carElt.posY;
		updatePosMat(carElt);

		if ((Math.abs(car.restPos.pos.x - carElt.posX) < 0.5) && (Math.abs(car.restPos.pos.y - carElt.posY) < 0.5)) {
			carElt.pub.state &= ~RM_CAR_STATE_PULLSIDE;
			carElt.pub.state |= RM_CAR_STATE_PULLDN;
		}
		return;
	}

	if (carElt.pub.state & RM_CAR_STATE_PULLDN) {
		carElt.pub.DynGC.pos.z -= car.restPos.vel.z * Sim.SimDeltaTime;
		updatePosMat(carElt);

		if (carElt.pub.DynGC.pos.z < car.restPos.pos.z) {
			carElt.pub.state &= ~RM_CAR_STATE_PULLDN;
			carElt.pub.state |= RM_CAR_STATE_OUT;
		}
		return;
	}

	if (carElt.pub.state & (RM_CAR_STATE_NO_SIMU & ~RM_CAR_STATE_PIT)) {
		return;
	}

	if (carElt.pub.state & RM_CAR_STATE_PIT) {
		if ((s.raceInfo.maxDammage) && (car.dammage > s.raceInfo.maxDammage)) {
			// Broken during pit stop.
			carElt.pub.state &= ~RM_CAR_STATE_PIT;
			carElt.race.pit.pitCarIndex = TR_PIT_STATE_FREE;
		} else {
			return;
		}
	}

	if ((s.raceInfo.maxDammage) && (car.dammage > s.raceInfo.maxDammage)) {
		carElt.pub.state |= RM_CAR_STATE_BROKEN;
	} else {
		carElt.pub.state |= RM_CAR_STATE_OUTOFGAS;
	}

	carElt.priv.gear = car.transmission.gearbox.gear = 0;
	carElt.priv.enginerpm = car.engine.rads = 0;

	if (!(carElt.pub.state & RM_CAR_STATE_DNF)) {
		if (Math.abs(carElt.pub.DynGC.vel.x) > 1.0) {
			return;
		}
	}

	carElt.pub.state |= RM_CAR_STATE_PULLUP;

	carElt.priv.simcollision = carElt.priv.collision = car.collision = 0;
	for (i = 0; i < 4; i++) {
		carElt.priv.skid[i] = 0;
		carElt.priv.wheel[i].spinVel = 0;
		carElt.priv.wheel[i].brakeTemp = 0;
	}

	copyDynPt(carElt.pub.DynGC, car.DynGC);
	carElt.pub.DynGC.vel.x = 0;

	// Compute the target zone for the wrecked car.
	const trkPos = newTrkLocPos();
	copyTrkLocPos(trkPos, car.trkPos);
	if (trkPos.toRight > trkPos.seg.width / 2.0) {
		while (trkPos.seg.side && trkPos.seg.side[TR_SIDE_LFT]) {
			trkPos.seg = trkPos.seg.side[TR_SIDE_LFT];
		}
		trkPos.toLeft = -3.0;
		trkFlag = TR_TOLEFT;
	} else {
		while (trkPos.seg.side && trkPos.seg.side[TR_SIDE_RGT]) {
			trkPos.seg = trkPos.seg.side[TR_SIDE_RGT];
		}
		trkPos.toRight = -3.0;
		trkFlag = TR_TORIGHT;
	}

	trkPos.type = TR_LPOS_SEGMENT;
	/* The original calls RtTrackLocal2Global. A ground object without that function leaves the
	   rest position at the place where the car stopped. */
	if (Sim.ground.RtTrackLocal2Global) {
		Sim.ground.RtTrackLocal2Global(trkPos, car.restPos.pos, trkFlag);
	} else {
		car.restPos.pos.x = carElt.posX;
		car.restPos.pos.y = carElt.posY;
	}
	car.restPos.pos.z = Sim.ground.RtTrackHeightL(trkPos) + carElt.info.statGC.z;
	car.restPos.pos.az = Sim.ground.RtTrackSideTgAngleL(trkPos);
	car.restPos.pos.ax = 0;
	car.restPos.pos.ay = 0;

	car.restPos.vel.z = PULL_SPD;
	travelTime = (car.restPos.pos.z + PULL_Z_OFFSET - carElt.pub.DynGC.pos.z) / car.restPos.vel.z;
	dang = car.restPos.pos.az - carElt.pub.DynGC.pos.az;
	dang = NORM_PI_PI(dang);
	car.restPos.vel.az = dang / travelTime;
	dang = car.restPos.pos.ax - carElt.pub.DynGC.pos.ax;
	dang = NORM_PI_PI(dang);
	car.restPos.vel.ax = dang / travelTime;
	dang = car.restPos.pos.ay - carElt.pub.DynGC.pos.ay;
	dang = NORM_PI_PI(dang);
	car.restPos.vel.ay = dang / travelTime;
}

export function SimUpdate(s, deltaTime, telemetry) {
	let i;
	let ncar;
	let carElt;
	let car;

	/* tdble SimDeltaTime: the step is kept as a float, 0.002f, as in the original. */
	Sim.SimDeltaTime = Math.fround(deltaTime);
	Sim.SimTelemetry = telemetry;
	for (ncar = 0; ncar < s.raceInfo.ncars; ncar++) {
		Sim.SimCarTable[ncar].collision = 0;
		Sim.SimCarTable[ncar].blocked = 0;
	}

	for (ncar = 0; ncar < s.raceInfo.ncars; ncar++) {
		car = Sim.SimCarTable[ncar];
		carElt = car.carElt;

		if (carElt.pub.state & RM_CAR_STATE_NO_SIMU) {
			RemoveCar(car, s);
			continue;
		} else if (((s.raceInfo.maxDammage) && (car.dammage > s.raceInfo.maxDammage)) ||
			(car.fuel === 0) ||
			(car.carElt.pub.state & RM_CAR_STATE_ELIMINATED)) {
			RemoveCar(car, s);
			if (carElt.pub.state & RM_CAR_STATE_NO_SIMU) {
				continue;
			}
		}

		if (s.raceInfo.state & RM_RACE_PRESTART) {
			car.ctrl.gear = 0;
		}

		SimAtmosphereUpdate(car, s);
		ctrlCheck(car);
		SimSteerUpdate(car);
		SimGearboxUpdate(car);
		SimEngineUpdateTq(car);

		if (!(s.raceInfo.state & RM_RACE_PRESTART)) {

			SimCarUpdateWheelPos(car);
			SimBrakeSystemUpdate(car);
			SimAeroUpdate(car, s);
			for (i = 0; i < 2; i++) {
				SimWingUpdate(car, i, s);
			}
			for (i = 0; i < 4; i++) {
				SimWheelUpdateRide(car, i);
			}
			for (i = 0; i < 2; i++) {
				SimAxleUpdate(car, i);
			}
			for (i = 0; i < 4; i++) {
				SimWheelUpdateForce(car, i);
				SimWheelUpdateTire(car, i);

				// Reset tire damage in pre simulation state (when the model is thrown in the world)
				if (s.raceInfo.state === 0) {
					SimWheelResetWear(car, i);
				}
			}
			SimTransmissionUpdate(car);
			SimWheelUpdateRotation(car);
			SimCarUpdate(car, s);
		} else {
			SimEngineUpdateRpm(car, 0.0);
		}
	}

	SimCarCollideCars(s);

	for (ncar = 0; ncar < s.raceInfo.ncars; ncar++) {
		car = Sim.SimCarTable[ncar];
		carElt = car.carElt;

		if (carElt.pub.state & RM_CAR_STATE_NO_SIMU) {
			continue;
		}

		SimCarUpdate2(car, s); /* telemetry */

		/* copy back the data to carElt */
		car.worldPosX += car.DynGCg.pos.x - car.publishedPosX;
		car.worldPosY += car.DynGCg.pos.y - car.publishedPosY;
		car.publishedPosX = car.DynGCg.pos.x;
		car.publishedPosY = car.DynGCg.pos.y;
		copyDynPt(carElt.pub.DynGC, car.DynGC);
		copyDynPt(carElt.pub.DynGCg, car.DynGCg);
		carElt.posX = car.worldPosX + carElt.pub.DynGC.pos.x - car.DynGCg.pos.x;
		carElt.posY = car.worldPosY + carElt.pub.DynGC.pos.y - car.DynGCg.pos.y;
		carElt.pub.speed = car.speed;
		updatePosMat(carElt);
		copyTrkLocPos(carElt.pub.trkPos, car.trkPos);

		for (i = 0; i < 4; i++) {
			const wheelState = carElt.priv.wheel[i];
			const wheel = car.wheel[i];

			copyPosd(wheelState.relPos, wheel.relPos);
			wheelState.seg = wheel.trkPos.seg;
			wheelState.brakeTemp = wheel.brake.temp;
			wheelState.currentGraining = wheel.currentGraining;
			wheelState.currentPressure = wheel.currentPressure;
			wheelState.currentTemperature = wheel.currentTemperature;
			wheelState.currentWear = wheel.currentWear;

			copyPosd(carElt.pub.corner[i], car.corner[i].pos);
		}

		carElt.priv.gear = car.transmission.gearbox.gear;
		carElt.priv.enginerpm = car.engine.rads;
		carElt.priv.fuel = car.fuel;
		carElt.priv.collision |= car.collision;
		carElt.priv.simcollision = car.collision;
		carElt.priv.dammage = car.dammage;
		carElt.priv.localPressure = car.localPressure;
		carElt.priv.repCmdMaxClicks = car.brkSyst.repCmdMaxClicks;
		carElt.priv.brakeRepartitionCmd = car.ctrl.brakeRepartitionCmd;
	}
}

/* The track argument of the original only feeds the SOLID wall set-up; the ground object takes
   its place (see index.js). */
export function SimInit(nbcars, ground, fuelFactor, damageFactor, tireFactor) {
	Sim.rulesFuelFactor = Math.fround(fuelFactor);
	Sim.rulesDamageFactor = Math.fround(damageFactor);
	Sim.rulesTireFactor = Math.fround(tireFactor);
	Sim.SimNbCars = nbcars;
	Sim.SimCarTable = new Array(nbcars).fill(null);
	Sim.ground = ground;
}
