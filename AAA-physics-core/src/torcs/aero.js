/***************************************************************************

    file                 : aero.cpp
    created              : Sun Mar 19 00:04:50 CET 2000
    copyright            : (C) 2000-2026 by Eric Espie, Bernhard Wymann
    email                : berniw@bluewin.ch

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

import { SIGN, DIST, NORM_PI_PI } from './tgf.js';
import { Sim } from './sim.js';
import {
	SECT_AERODYNAMICS, SECT_FRNTWING, SECT_REARWING,
	PRM_CX, PRM_FRNTAREA, PRM_FCL, PRM_RCL, PRM_WINGAREA, PRM_WINGANGLE, PRM_XPOS, PRM_ZPOS
} from './interfaces.js';
import { GfParmGetNum } from './params.js';

export function SimAeroConfig(car) {
	const hdle = car.params;
	let Cx, FrntArea;

	Cx       = GfParmGetNum(hdle, SECT_AERODYNAMICS, PRM_CX, null, 0.4);
	FrntArea = GfParmGetNum(hdle, SECT_AERODYNAMICS, PRM_FRNTAREA, null, 2.5);
	car.aero.Clift[0] = GfParmGetNum(hdle, SECT_AERODYNAMICS, PRM_FCL, null, 0.0);
	car.aero.Clift[1] = GfParmGetNum(hdle, SECT_AERODYNAMICS, PRM_RCL, null, 0.0);
	car.aero.SCx2 = 0.645 * Cx * FrntArea;
	car.aero.Cd += car.aero.SCx2;
}

export const TOW_FROM = 110 / 3.6, TOW_FULL = 170 / 3.6; // m/s: where the slipstream begins and where it is whole
export function SimAeroUpdate(car, s) {
	let hm;
	let i;
	let x, y;
	let yaw, otherYaw, airSpeed, tmpas, spdang, tmpsdpang, dyaw;
	let dragK = 1.0;
	let towK = 1.0; // (port) the part of dragK that comes from sitting behind another car, for the game to show

	x = car.DynGCg.pos.x;
	y = car.DynGCg.pos.y;
	yaw = car.DynGCg.pos.az;
	airSpeed = car.DynGC.vel.x;
	spdang = Math.atan2(car.DynGCg.vel.y, car.DynGCg.vel.x);

	if (airSpeed > 10.0) {
		// (port) TORCS's loop body, unchanged, as a function: TORCS runs it over the cars of its one simulation; the game
		// gives each car its own simulation, and names the other cars in car.wake (main.js, linkWake).
		const wake = otherCar => {
			otherYaw = otherCar.DynGCg.pos.az;
			tmpsdpang = spdang - Math.atan2(y - otherCar.DynGCg.pos.y, x - otherCar.DynGCg.pos.x);
			tmpsdpang = NORM_PI_PI(tmpsdpang);
			dyaw = yaw - otherYaw;
			dyaw = NORM_PI_PI(dyaw);

			if ((otherCar.DynGC.vel.x > 10.0) && (Math.abs(dyaw) < 0.1396)) {
				if (Math.abs(tmpsdpang) > 2.9671) {	    /* 10 degrees */
					// behind another car
					tmpas = 1.0 - Math.exp(-2.0 * DIST(x, y, otherCar.DynGCg.pos.x, otherCar.DynGCg.pos.y) /
									  (otherCar.aero.Cd * otherCar.DynGC.vel.x));
					if (tmpas < dragK) {
						dragK = tmpas;
					}
					if (tmpas < towK) towK = tmpas; // (port)
				} else if (Math.abs(tmpsdpang) < 0.1396) {	    /* 8 degrees */
					// before another car, lower drag by maximum 15% (this is just another guess)
					tmpas = 1.0 - 0.15 * Math.exp(-8.0 * DIST(x, y, otherCar.DynGCg.pos.x, otherCar.DynGCg.pos.y) / (car.aero.Cd * car.DynGC.vel.x));
					if (tmpas < dragK) {
						dragK = tmpas;
					}
				}
			}
		};
		for (i = 0; i < s.raceInfo.ncars; i++) {
			if (i === car.carElt.index) {
				// skip myself
				continue;
			}

			wake(Sim.SimCarTable[i]);
		}
		if (car.wake) for (i = 0; i < car.wake.length; i++) wake(car.wake[i]);
	}
	// (port) The game's own rule, not TORCS's (Gourav, 10 Dec 2026): a slipstream only at speed. Below TOW_FROM a car in
	// another's air meets the same air as a car alone; from TOW_FULL the tow is TORCS's whole; eased in between (150 to 200 km/h was tried first: the AI at Monza then passed half as often). What the
	// game shows (the streaks and the tag) reads towK, so the picture follows the same rule.
	if (dragK < 1.0 || towK < 1.0) {
		const u = Math.min(1.0, Math.max(0.0, (airSpeed - TOW_FROM) / (TOW_FULL - TOW_FROM))), g = u * u * (3.0 - 2.0 * u);
		dragK = 1.0 - (1.0 - dragK) * g; towK = 1.0 - (1.0 - towK) * g;
	}
	car.dragK = dragK; car.towK = towK; // (port) kept for the game to read: 1 = clean air

	car.airSpeed2 = airSpeed * airSpeed;
	const v2 = car.airSpeed2;

	// simulate ground effect drop off caused by non-frontal airflow (diffusor stops working etc.)
	let cosa = 1.0;
	if (car.speed > 1.0) {
		cosa = car.DynGC.vel.x / car.speed;
	}

	if (cosa < 0.0) {
		cosa = 0.0;
	}

	car.aero.drag = -SIGN(car.DynGC.vel.x) * car.aero.SCx2 * v2 * (1.0 + car.dammage / 10000.0) * dragK * dragK;

	hm = 1.5 * (car.wheel[0].rideHeight + car.wheel[1].rideHeight + car.wheel[2].rideHeight + car.wheel[3].rideHeight);
	hm = hm * hm;
	hm = hm * hm;
	hm = 2.0 * Math.exp(-3.0 * hm);
	car.aero.lift[0] = -car.aero.Clift[0] * v2 * hm * cosa;
	car.aero.lift[1] = -car.aero.Clift[1] * v2 * hm * cosa;
}

const WingSect = [SECT_FRNTWING, SECT_REARWING];

export function SimWingConfig(car, index) {
	const hdle = car.params;
	const wing = car.wing[index];
	let area;

	area             = GfParmGetNum(hdle, WingSect[index], PRM_WINGAREA, null, 0);
	wing.angle       = GfParmGetNum(hdle, WingSect[index], PRM_WINGANGLE, null, 0);
	wing.staticPos.x = GfParmGetNum(hdle, WingSect[index], PRM_XPOS, null, 0);
	wing.staticPos.z = GfParmGetNum(hdle, WingSect[index], PRM_ZPOS, null, 0);
	wing.staticPos.x -= car.statGC.x;

	wing.Kx = -1.23 * area;
	wing.Kz = 4.0 * wing.Kx;

	if (index === 1) {
		car.aero.Cd -= wing.Kx * Math.sin(wing.angle);
	}
}

export function SimWingUpdate(car, index, s) {
	const wing = car.wing[index];
	const vt2 = car.airSpeed2;
	// compute angle of attack
	let aoa = Math.atan2(car.DynGC.vel.z, car.DynGC.vel.x);
	aoa += wing.angle;
	// the sinus of the angle of attack
	const sinaoa = Math.sin(aoa);

	if (car.DynGC.vel.x > 0.0) {
		wing.forces.x = wing.Kx * vt2 * (1.0 + car.dammage / 10000.0) * sinaoa;
		wing.forces.z = wing.Kz * vt2 * sinaoa;
	} else {
		wing.forces.x = wing.forces.z = 0.0;
	}
}
