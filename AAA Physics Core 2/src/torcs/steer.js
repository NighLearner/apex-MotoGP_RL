/***************************************************************************

    file                 : steer.cpp
    created              : Sun Mar 19 00:08:20 CET 2000
    copyright            : (C) 2000 by Eric Espie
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

import { SIGN } from './tgf.js';
import { Sim } from './sim.js';
import { FRNT_RGT, FRNT_LFT, SECT_STEER, PRM_STEERLOCK, PRM_STEERSPD } from './interfaces.js';
import { GfParmGetNum } from './params.js';

export function SimSteerConfig(car) {
	const hdle = car.params;

	car.steer.steerLock = GfParmGetNum(hdle, SECT_STEER, PRM_STEERLOCK, null, 0.43);
	car.steer.maxSpeed  = GfParmGetNum(hdle, SECT_STEER, PRM_STEERSPD, null, 1.0);
	car.carElt.info.steerLock = car.steer.steerLock;
}

export function SimSteerUpdate(car) {
	let steer, steer2;
	let stdelta;
	let tanSteer;

	/* input control */
	steer = car.ctrl.steer;
	steer *= car.steer.steerLock;
	stdelta = steer - car.steer.steer;

	if ((Math.abs(stdelta) / Sim.SimDeltaTime) > car.steer.maxSpeed) {
		steer = SIGN(stdelta) * car.steer.maxSpeed * Sim.SimDeltaTime + car.steer.steer;
	}

	car.steer.steer = steer;
	tanSteer = Math.abs(Math.tan(steer));
	steer2 = Math.atan2((car.wheelbase * tanSteer), (car.wheelbase - tanSteer * car.wheeltrack));

	if (steer > 0) {
		car.wheel[FRNT_RGT].steer = steer2;
		car.wheel[FRNT_LFT].steer = steer;
	} else {
		car.wheel[FRNT_RGT].steer = steer;
		car.wheel[FRNT_LFT].steer = -steer2;
	}
}
