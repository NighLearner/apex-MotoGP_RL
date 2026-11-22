/***************************************************************************

    file                 : car.cpp
    created              : Sun Mar 19 00:05:43 CET 2000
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

import { G, SIGN, RAD2DEG, NORM_PI_PI } from './tgf.js';
import { Sim } from './sim.js';
import {
	FRNT_RGT, FRNT_LFT, REAR_RGT, REAR_LFT, SECT_CAR, SECT_DRIVER, SECT_BONNET,
	PRM_LEN, PRM_WIDTH, PRM_OVERALLWIDTH, PRM_HEIGHT, PRM_MASS, PRM_FRWEIGHTREP, PRM_FRLWEIGHTREP,
	PRM_RRLWEIGHTREP, PRM_GCHEIGHT, PRM_TANK, PRM_FUEL, PRM_CENTR, PRM_XPOS, PRM_YPOS, PRM_ZPOS,
	TR_LPOS_MAIN, copyT3Dd, copyPosd, copyDynPt
} from './interfaces.js';
import { GfParmGetNum } from './params.js';
import { sgNewMat4, sgMakeRotMat4, sgTransposeNegateMat4, sgXformVec3 } from './sg.js';
import { SimAxleConfig } from './axle.js';
import { SimWheelConfig } from './wheel.js';
import { SimAtmosphereConfig } from './atmosphere.js';
import { SimEngineConfig } from './engine.js';
import { SimTransmissionConfig } from './transmission.js';
import { SimSteerConfig } from './steer.js';
import { SimBrakeSystemConfig } from './brake.js';
import { SimAeroConfig, SimWingConfig } from './aero.js';
import { SimCarCollideZ, SimCarCollideXYScene } from './collide.js';

/* const tdble aMax = 1.04f; 60 degrees DOF limit */
const aMax = Math.fround(1.04);

export function SimCarConfig(car) {
	const hdle = car.params;
	let k;
	let w;
	let gcfrl, gcrrl, gcfr;
	let wf0, wr0;
	let overallwidth;
	let i;
	const carElt = car.carElt;

	car.dimension.x = GfParmGetNum(hdle, SECT_CAR, PRM_LEN, null, 4.7);
	car.dimension.y = GfParmGetNum(hdle, SECT_CAR, PRM_WIDTH, null, 1.9);
	overallwidth    = GfParmGetNum(hdle, SECT_CAR, PRM_OVERALLWIDTH, null, car.dimension.y);
	car.dimension.z = GfParmGetNum(hdle, SECT_CAR, PRM_HEIGHT, null, 1.2);
	car.mass        = GfParmGetNum(hdle, SECT_CAR, PRM_MASS, null, 1500);
	car.Minv        = 1.0 / car.mass;
	gcfr            = GfParmGetNum(hdle, SECT_CAR, PRM_FRWEIGHTREP, null, .5);
	gcfrl           = GfParmGetNum(hdle, SECT_CAR, PRM_FRLWEIGHTREP, null, .5);
	gcrrl           = GfParmGetNum(hdle, SECT_CAR, PRM_RRLWEIGHTREP, null, .5);
	car.statGC.y    = -(gcfr * gcfrl + (1 - gcfr) * gcrrl) * car.dimension.y + car.dimension.y / 2.0;
	car.statGC.z    = GfParmGetNum(hdle, SECT_CAR, PRM_GCHEIGHT, null, .5);

	car.tank        = GfParmGetNum(hdle, SECT_CAR, PRM_TANK, null, 80);
	car.fuel        = GfParmGetNum(hdle, SECT_CAR, PRM_FUEL, null, 80);
	k               = GfParmGetNum(hdle, SECT_CAR, PRM_CENTR, null, 1.0);
	carElt.info.drvPos.x = GfParmGetNum(hdle, SECT_DRIVER, PRM_XPOS, null, 0.0);
	carElt.info.drvPos.y = GfParmGetNum(hdle, SECT_DRIVER, PRM_YPOS, null, 0.0);
	carElt.info.drvPos.z = GfParmGetNum(hdle, SECT_DRIVER, PRM_ZPOS, null, 0.0);
	carElt.info.bonnetPos.x = GfParmGetNum(hdle, SECT_BONNET, PRM_XPOS, null, carElt.info.drvPos.x);
	carElt.info.bonnetPos.y = GfParmGetNum(hdle, SECT_BONNET, PRM_YPOS, null, carElt.info.drvPos.y);
	carElt.info.bonnetPos.z = GfParmGetNum(hdle, SECT_BONNET, PRM_ZPOS, null, carElt.info.drvPos.z);

	if (car.fuel > car.tank) {
		car.fuel = car.tank;
	}
	k = k * k;
	car.Iinv.x = 12.0 / (car.mass * (car.dimension.y * car.dimension.y + car.dimension.z * car.dimension.z));
	car.Iinv.y = 12.0 / (car.mass * (car.dimension.x * car.dimension.x + car.dimension.z * car.dimension.z));
	car.Iinv.z = 12.0 / (car.mass * (car.dimension.y * car.dimension.y + k * car.dimension.x * car.dimension.x));

	/* configure components */
	/* The static wheel loads are rounded to float at every step, as the float arithmetic of the
	   original does: they are the default of the "operating load" parameter, and the parameter
	   values must come out identical. */
	const f = Math.fround;
	w = f(car.mass * G);

	wf0 = f(w * gcfr);
	wr0 = f(w * f(1 - gcfr));

	car.wheel[FRNT_RGT].weight0 = f(wf0 * gcfrl);
	car.wheel[FRNT_LFT].weight0 = f(wf0 * f(1 - gcfrl));
	car.wheel[REAR_RGT].weight0 = f(wr0 * gcrrl);
	car.wheel[REAR_LFT].weight0 = f(wr0 * f(1 - gcrrl));

	for (i = 0; i < 2; i++) {
		SimAxleConfig(car, i);
	}

	for (i = 0; i < 4; i++) {
		SimWheelConfig(car, i);
	}

	/* Set the origin to GC */
	car.wheelbase = car.wheeltrack = 0;
	car.statGC.x = car.wheel[FRNT_RGT].staticPos.x * gcfr + car.wheel[REAR_RGT].staticPos.x * (1 - gcfr);

	SimAtmosphereConfig(car);
	SimEngineConfig(car);
	SimTransmissionConfig(car);
	SimSteerConfig(car);
	SimBrakeSystemConfig(car);
	SimAeroConfig(car);
	for (i = 0; i < 2; i++) {
		SimWingConfig(car, i);
	}

	copyT3Dd(carElt.info.dimension, car.dimension);
	copyT3Dd(carElt.info.statGC, car.statGC);
	carElt.info.tank = car.tank;
	for (i = 0; i < 4; i++) {
		copyPosd(carElt.priv.wheel[i].relPos, car.wheel[i].relPos);
	}

	for (i = 0; i < 4; i++) {
		car.wheel[i].staticPos.x -= car.statGC.x;
		car.wheel[i].staticPos.y -= car.statGC.y;
	}
	car.wheelbase = (car.wheel[FRNT_RGT].staticPos.x
				+ car.wheel[FRNT_LFT].staticPos.x
				- car.wheel[REAR_RGT].staticPos.x
				- car.wheel[REAR_LFT].staticPos.x) / 2.0;
	car.wheeltrack = (-car.wheel[REAR_LFT].staticPos.y
				- car.wheel[FRNT_LFT].staticPos.y
				+ car.wheel[FRNT_RGT].staticPos.y
				+ car.wheel[REAR_RGT].staticPos.y) / 2.0;

	/* set corners pos */
	car.corner[FRNT_RGT].pos.x = car.dimension.x * .5 - car.statGC.x;
	car.corner[FRNT_RGT].pos.y = -overallwidth * .5 - car.statGC.y;
	car.corner[FRNT_RGT].pos.z = 0;

	car.corner[FRNT_LFT].pos.x = car.dimension.x * .5 - car.statGC.x;
	car.corner[FRNT_LFT].pos.y = overallwidth * .5 - car.statGC.y;
	car.corner[FRNT_LFT].pos.z = 0;

	car.corner[REAR_RGT].pos.x = -car.dimension.x * .5 - car.statGC.x;
	car.corner[REAR_RGT].pos.y = -overallwidth * .5 - car.statGC.y;
	car.corner[REAR_RGT].pos.z = 0;

	car.corner[REAR_LFT].pos.x = -car.dimension.x * .5 - car.statGC.x;
	car.corner[REAR_LFT].pos.y = overallwidth * .5 - car.statGC.y;
	car.corner[REAR_LFT].pos.z = 0;
}

function SimCarUpdateForces(car) {
	const F = { F: { x: 0, y: 0, z: 0 }, M: { x: 0, y: 0, z: 0 } };
	let i;
	let m, w, minv;
	let v, R, Rv, Rm, Rx, Ry, Rz;

	copyDynPt(car.preDynGC, car.DynGCg);

	/* total mass */
	m = car.mass + car.fuel;
	minv = 1.0 / m;
	w = -m * G;

	/* Weight */
	const dst = sgNewMat4();
	sgMakeRotMat4(dst, RAD2DEG(car.DynGC.pos.az), RAD2DEG(car.DynGC.pos.ax), RAD2DEG(car.DynGC.pos.ay));
	const dstInv = sgNewMat4();
	sgTransposeNegateMat4(dstInv, dst);
	const weight = [0.0, 0.0, w];
	sgXformVec3(weight, weight, dstInv);
	F.F.x = weight[0];
	F.F.y = weight[1];
	F.F.z = weight[2];

	F.M.x = F.M.y = F.M.z = 0;

	/* Wheels */
	for (i = 0; i < 4; i++) {
		const wheel = car.wheel[i];

		/* forces */
		F.F.x += wheel.forces.x;
		F.F.y += wheel.forces.y;
		F.F.z += wheel.forces.z;

		/* moments */
		F.M.x += wheel.forces.z * wheel.staticPos.y +
			wheel.forces.y * wheel.rollCenter;
		F.M.y -= wheel.forces.z * wheel.staticPos.x +
			wheel.forces.x * (car.statGC.z + wheel.rideHeight);
		F.M.z += -wheel.forces.x * wheel.staticPos.y +
			wheel.forces.y * wheel.staticPos.x;
	}

	/* Aero Drag */
	F.F.x += car.aero.drag;

	/* Wings & Aero Downforce */
	for (i = 0; i < 2; i++) {
		/* forces */
		F.F.z += car.wing[i].forces.z + car.aero.lift[i];
		F.F.x += car.wing[i].forces.x;
		/* moments */
		F.M.y -= car.wing[i].forces.z * car.wing[i].staticPos.x + car.wing[i].forces.x * car.wing[i].staticPos.z;
		F.M.y -= car.aero.lift[i] * (car.axle[i].xpos - car.statGC.x);
	}

	/* Rolling Resistance */
	v = car.speed;
	R = 0.0;
	for (i = 0; i < 4; i++) {
		R += car.wheel[i].rollRes;
	}
	if (v > 0.00001) {
		Rv = R / v;
		if ((Rv * minv * Sim.SimDeltaTime) > v) {
			Rv = v * m / Sim.SimDeltaTime;
		}
	} else {
		Rv = 0.0;
	}
	Rx = Rv * car.DynGC.vel.x;
	Ry = Rv * car.DynGC.vel.y;
	Rz = Rv * car.DynGC.vel.z;

	if ((R * car.wheelbase / 2.0 * car.Iinv.z) > Math.abs(car.DynGCg.vel.az)) {
		Rm = car.DynGCg.vel.az / car.Iinv.z;
	} else {
		Rm = SIGN(car.DynGCg.vel.az) * R * car.wheelbase / 2.0;
	}

	/* compute accelerations */
	car.DynGC.acc.x = (F.F.x - Rx) * minv;
	car.DynGC.acc.y = (F.F.y - Ry) * minv;
	car.DynGC.acc.z = (F.F.z - Rz) * minv;

	const accel = [car.DynGC.acc.x, car.DynGC.acc.y, car.DynGC.acc.z];
	sgXformVec3(accel, accel, dst);

	car.DynGCg.acc.x = accel[0];
	car.DynGCg.acc.y = accel[1];
	car.DynGCg.acc.z = accel[2];

	car.DynGCg.acc.ax = car.DynGC.acc.ax = F.M.x * car.Iinv.x;
	car.DynGCg.acc.ay = car.DynGC.acc.ay = F.M.y * car.Iinv.y;
	car.DynGCg.acc.az = car.DynGC.acc.az = (F.M.z - Rm) * car.Iinv.z;
}

function SimCarUpdateSpeed(car) {
	car.DynGCg.vel.x += car.DynGCg.acc.x * Sim.SimDeltaTime;
	car.DynGCg.vel.y += car.DynGCg.acc.y * Sim.SimDeltaTime;
	car.DynGCg.vel.z += car.DynGCg.acc.z * Sim.SimDeltaTime;

	car.DynGCg.vel.ax += car.DynGCg.acc.ax * Sim.SimDeltaTime;
	car.DynGCg.vel.ay += car.DynGCg.acc.ay * Sim.SimDeltaTime;
	car.DynGCg.vel.az += car.DynGCg.acc.az * Sim.SimDeltaTime;

	/* spin limitation */
	if (Math.abs(car.DynGCg.vel.az) > 9.0) {
		car.DynGCg.vel.az = SIGN(car.DynGCg.vel.az) * 9.0;
	}

	car.DynGC.vel.ax = car.DynGCg.vel.ax;
	car.DynGC.vel.ay = car.DynGCg.vel.ay;
	car.DynGC.vel.az = car.DynGCg.vel.az;

	const dst = sgNewMat4();
	sgMakeRotMat4(dst, RAD2DEG(car.DynGC.pos.az), RAD2DEG(car.DynGC.pos.ax), RAD2DEG(car.DynGC.pos.ay));
	sgTransposeNegateMat4(dst);
	const vel = [0, 0, 0];
	sgXformVec3(vel, [car.DynGCg.vel.x, car.DynGCg.vel.y, car.DynGCg.vel.z], dst);
	car.DynGC.vel.x = vel[0];
	car.DynGC.vel.y = vel[1];
	car.DynGC.vel.z = vel[2];
}

export function SimCarUpdateWheelPos(car) {
	const dst = sgNewMat4();
	sgMakeRotMat4(dst, RAD2DEG(car.DynGC.pos.az), RAD2DEG(car.DynGC.pos.ax), RAD2DEG(car.DynGC.pos.ay));

	let i;

	/* Wheels data */
	for (i = 0; i < 4; i++) {
		const wheel = car.wheel[i];
		const dstVec = [0, 0, 0];
		sgXformVec3(dstVec, [wheel.staticPos.x, wheel.staticPos.y, wheel.staticPos.z], dst);

		wheel.worldPosX = car.worldPosX + dstVec[0];
		wheel.worldPosY = car.worldPosY + dstVec[1];
		wheel.worldPosZ = car.DynGCg.pos.z + dstVec[2];

		wheel.bodyVel.x = car.DynGC.vel.x - car.DynGC.vel.az * car.wheel[i].staticPos.y;
		wheel.bodyVel.y = car.DynGC.vel.y + car.DynGC.vel.az * car.wheel[i].staticPos.x;
	}
}

function SimCarUpdatePos(car) {
	let vx, vy;

	vx = car.DynGCg.vel.x;
	vy = car.DynGCg.vel.y;

	/* Preserve sub-float movement at large world coordinates while retaining
	 * corrections applied directly to DynGCg by the collision code. */
	car.worldPosX += car.DynGCg.pos.x - car.publishedPosX;
	car.worldPosY += car.DynGCg.pos.y - car.publishedPosY;
	car.worldPosX += vx * Sim.SimDeltaTime;
	car.worldPosY += vy * Sim.SimDeltaTime;
	car.DynGCg.pos.x = car.worldPosX;
	car.DynGCg.pos.y = car.worldPosY;
	car.publishedPosX = car.DynGCg.pos.x;
	car.publishedPosY = car.DynGCg.pos.y;
	car.DynGCg.pos.z += car.DynGCg.vel.z * Sim.SimDeltaTime;

	car.DynGCg.pos.ax += car.DynGCg.vel.ax * Sim.SimDeltaTime;
	car.DynGCg.pos.ay += car.DynGCg.vel.ay * Sim.SimDeltaTime;
	car.DynGCg.pos.az += car.DynGCg.vel.az * Sim.SimDeltaTime;

	car.DynGCg.pos.az = NORM_PI_PI(car.DynGCg.pos.az);

	if (car.DynGCg.pos.ax > aMax) car.DynGCg.pos.ax = aMax;
	if (car.DynGCg.pos.ax < -aMax) car.DynGCg.pos.ax = -aMax;
	if (car.DynGCg.pos.ay > aMax) car.DynGCg.pos.ay = aMax;
	if (car.DynGCg.pos.ay < -aMax) car.DynGCg.pos.ay = -aMax;

	car.DynGC.pos.x = car.DynGCg.pos.x;
	car.DynGC.pos.y = car.DynGCg.pos.y;
	car.DynGC.pos.z = car.DynGCg.pos.z;

	car.DynGC.pos.ax = car.DynGCg.pos.ax;
	car.DynGC.pos.ay = car.DynGCg.pos.ay;
	car.DynGC.pos.az = car.DynGCg.pos.az;

	Sim.ground.RtTrackGlobal2LocalD(car.trkPos.seg, car.worldPosX, car.worldPosY, car.trkPos, TR_LPOS_MAIN);
}

function SimCarUpdateCornerPos(car) {
	const dst = sgNewMat4();
	sgMakeRotMat4(dst, RAD2DEG(car.DynGC.pos.az), RAD2DEG(car.DynGC.pos.ax), RAD2DEG(car.DynGC.pos.ay));

	/* Cosz and Sinz are never written anywhere in simuv2, so both are 0. Kept as in the original. */
	const Cosz = car.Cosz;
	const Sinz = car.Sinz;
	let i;

	for (i = 0; i < 4; i++) {
		const corner = car.corner[i].pos;
		const localPos = [0, 0, 0];

		localPos[0] = corner.x + car.statGC.x;
		localPos[1] = corner.y + car.statGC.y;
		localPos[2] = corner.z - car.statGC.z;

		const dstVec = [0, 0, 0];
		sgXformVec3(dstVec, localPos, dst);

		car.corner[i].pos.ax = car.DynGCg.pos.x + dstVec[0];
		car.corner[i].pos.ay = car.DynGCg.pos.y + dstVec[1];
		car.corner[i].pos.az = car.DynGCg.pos.z + dstVec[2];

		// compute corner velocity at local frame
		car.corner[i].vel.ax = -car.DynGC.vel.az * localPos[1];
		car.corner[i].vel.ay = car.DynGC.vel.az * localPos[0];
		car.corner[i].vel.az = car.DynGC.vel.ax * localPos[1] - car.DynGC.vel.ay * localPos[0];

		// rotate to global and add global center of mass velocity
		car.corner[i].vel.x = car.DynGCg.vel.x
			+ car.corner[i].vel.ax * Cosz - car.corner[i].vel.ay * Sinz;
		car.corner[i].vel.y = car.DynGCg.vel.y
			+ car.corner[i].vel.ax * Sinz + car.corner[i].vel.ay * Cosz;
		car.corner[i].vel.z = car.DynGCg.vel.z + car.corner[i].vel.az;

		// add local center of mass velocity
		car.corner[i].vel.ax += car.DynGC.vel.x;
		car.corner[i].vel.ay += car.DynGC.vel.y;
		car.corner[i].vel.az += car.DynGC.vel.z;
	}
}

export function SimCarUpdate(car, s) {
	SimCarUpdateForces(car);
	SimCarUpdateSpeed(car);
	SimCarUpdateCornerPos(car);
	SimCarUpdatePos(car);
	SimCarCollideZ(car);
	SimCarCollideXYScene(car);
	car.speed = Math.sqrt(car.DynGC.vel.x * car.DynGC.vel.x + car.DynGC.vel.y * car.DynGC.vel.y + car.DynGC.vel.z * car.DynGC.vel.z);
}

/* Only prints telemetry in the original. */
export function SimCarUpdate2(car, s) {
}
