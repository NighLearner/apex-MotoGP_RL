/***************************************************************************

    file                 : carstruct.h
    created              : Sun Mar 19 00:06:07 CET 2000
    copyright            : (C) 2000-2013 by Eric Espie, Bernhard Wymann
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
/* tCar and its parts (carstruct.h, aero.h, axle.h, brake.h, differential.h, engine.h, steer.h,
   susp.h, transmission.h, wheel.h) as plain objects with the C member names. newCar() is the
   struct after memset(car, 0, sizeof(tCar)). */

import { MAX_GEARS, newT3Dd, newPosd, newDynPt, newTrkLocPos } from './interfaces.js';

export const DIFF_NONE = 0;
export const DIFF_SPOOL = 1;
export const DIFF_FREE = 2;
export const DIFF_LIMITED_SLIP = 3;
export const DIFF_VISCOUS_COUPLER = 4;

export const CLUTCH_APPLIED = 1;
export const CLUTCH_RELEASED = 0;
export const CLUTCH_RELEASING = 2;

export const TRANS_RWD = 0;
export const TRANS_FWD = 1;
export const TRANS_4WD = 2;

export const TRANS_FRONT_DIFF = 0;
export const TRANS_REAR_DIFF = 1;
export const TRANS_CENTRAL_DIFF = 2;

function newDamperDef() { return { C1: 0, v1: 0, C2: 0, b2: 0 }; }

export function newSuspension() {
	return {
		spring: { K: 0, F0: 0, x0: 0, xMax: 0, bellcrank: 0, packers: 0 },
		damper: { bump: newDamperDef(), rebound: newDamperDef() },
		x: 0,
		v: 0,
		force: 0,
		state: 0
	};
}

function newBrake() { return { pressure: 0, Tq: 0, coeff: 0, I: 0, radius: 0, temp: 0 }; }
function newDynAxis() { return { spinVel: 0, Tq: 0, brkTq: 0, I: 0 }; }

function newWheel() {
	return {
		susp: newSuspension(),
		brake: newBrake(),

		forces: newT3Dd(),
		rollRes: 0,
		rideHeight: 0,
		zRoad: 0,
		worldPosX: 0,
		worldPosY: 0,
		worldPosZ: 0,
		bodyVel: newT3Dd(),
		driveTq: 0,
		vt: 0,

		spinTq: 0,
		spinVel: 0,
		prespinVel: 0,
		state: 0,
		axleFz: 0,
		trkPos: newTrkLocPos(),
		surfaceNormal: newT3Dd(),
		relPos: newPosd(),
		sa: 0,
		sx: 0,
		steer: 0,

		staticPos: newPosd(),
		rollCenter: 0,

		weight0: 0,
		tireSpringRate: 0,
		radius: 0,
		mu: 0,
		I: 0,
		curI: 0,
		mfC: 0,
		mfB: 0,
		mfE: 0,
		lfMax: 0,
		lfMin: 0,
		lfK: 0,
		opLoad: 0,
		mass: 0,
		camber: 0,
		pressure: 0,
		rel_vel: 0,
		tirewidth: 0,

		in: newDynAxis(),
		feedBack: newDynAxis(),

		preFn: 0,
		preFt: 0,

		treadMass: 0,
		baseMass: 0,
		treadThinkness: 0,
		tireGasMass: 0,
		tireConvectionSurface: 0,
		initialTemperature: 0,
		hysteresisFactor: 0,
		wearFactor: 0,
		idealTemperature: 0,

		currentPressure: 0,
		currentTemperature: 0,
		currentWear: 0,
		currentGraining: 0,
		currentGripFactor: 0,

		tireSlip: 0,
		tireZForce: 0
	};
}

function newAxle() {
	return { xpos: 0, arbSuspSpringK: 0, thirdSusp: newSuspension(), wheight0: 0, force: [0, 0], I: 0 };
}

function newWing() {
	return { forces: newT3Dd(), Kx: 0, Kz: 0, angle: 0, staticPos: newT3Dd() };
}

function newDifferential() {
	return {
		type: 0,
		ratio: 0,
		I: 0,
		efficiency: 0,
		dTqMin: 0,
		dTqMax: 0,
		dSlipMax: 0,
		lockInputTq: 0,
		lockBrakeInputTq: 0,
		viscosity: 0,

		in: newDynAxis(),
		feedBack: newDynAxis(),
		inAxis: [null, null],
		outAxis: [null, null]
	};
}

export function newCar() {
	return {
		ctrl: null,
		params: null,
		carElt: null,

		preCtrl: null,

		axle: [newAxle(), newAxle()],
		wheel: [newWheel(), newWheel(), newWheel(), newWheel()],
		steer: { steerLock: 0, maxSpeed: 0, steer: 0 },
		brkSyst: { rep: 0, coeff: 0, repCmdMaxClicks: 0, repCmdClickValue: 0 },
		aero: { drag: 0, lift: [0, 0], SCx2: 0, Clift: [0, 0], Cd: 0 },
		wing: [newWing(), newWing()],
		transmission: {
			gearbox: { gear: 0, gearMin: 0, gearMax: 0 },
			clutch: { state: 0, mode: 0, timeToRelease: 0, releaseTime: 0, transferValue: 0 },
			type: 0,
			overallRatio: new Array(MAX_GEARS).fill(0),
			driveI: new Array(MAX_GEARS).fill(0),
			freeI: new Array(MAX_GEARS).fill(0),
			gearEff: new Array(MAX_GEARS).fill(0),
			curOverallRatio: 0,
			curI: 0,
			differential: [newDifferential(), newDifferential(), newDifferential()]
		},
		engine: {
			curve: { maxTq: 0, maxPw: 0, rpmMaxPw: 0, TqAtMaxPw: 0, rpmMaxTq: 0, nbPts: 0, data: null },
			revsLimiter: 0,
			revsMax: 0,
			tickover: 0,
			I: 0,
			rads: 0,
			Tq: 0,
			fuelcons: 0,
			brakeCoeff: 0,
			pressure: 0,
			exhaust_pressure: 0,
			exhaust_refract: 0
		},

		dimension: newT3Dd(),
		mass: 0,
		Minv: 0,
		tank: 0,
		statGC: newT3Dd(),
		Iinv: newT3Dd(),

		fuel: 0,
		DynGC: newDynPt(),
		DynGCg: newDynPt(),
		worldPosX: 0,
		worldPosY: 0,
		publishedPosX: 0,
		publishedPosY: 0,
		VelColl: newPosd(),
		preDynGC: newDynPt(),
		trkPos: newTrkLocPos(),
		airSpeed2: 0,

		Cosz: 0,
		Sinz: 0,
		corner: [newDynPt(), newDynPt(), newDynPt(), newDynPt()],
		collision: 0,
		normal: newT3Dd(),
		collpos: newT3Dd(),
		wheelbase: 0,
		wheeltrack: 0,
		blocked: 0,
		dammage: 0,

		restPos: newDynPt(),

		collisionAware: 0,
		speed: 0,

		localTemperature: 0,
		localPressure: 0
	};
}
