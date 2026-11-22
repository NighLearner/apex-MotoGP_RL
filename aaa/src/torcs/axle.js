/***************************************************************************

    file                 : axle.cpp
    created              : Sun Mar 19 00:05:09 CET 2000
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

import {
	SECT_FRNTAXLE, SECT_REARAXLE, SECT_FRNTARB, SECT_REARARB,
	PRM_XPOS, PRM_INERTIA, PRM_ROLLCENTER, PRM_SUSPCOURSE, PRM_SPR
} from './interfaces.js';
import { GfParmGetNum } from './params.js';
import { SimSuspConfig, SimSuspUpdate } from './susp.js';

const AxleSect = [SECT_FRNTAXLE, SECT_REARAXLE];

export function SimAxleConfig(car, index) {
	const hdle = car.params;
	let rollCenter;

	const axle = car.axle[index];

	axle.xpos = GfParmGetNum(hdle, AxleSect[index], PRM_XPOS, null, 0.0);
	axle.I    = GfParmGetNum(hdle, AxleSect[index], PRM_INERTIA, null, 0.15);
	rollCenter = GfParmGetNum(hdle, AxleSect[index], PRM_ROLLCENTER, null, 0.15);
	car.wheel[index * 2].rollCenter = car.wheel[index * 2 + 1].rollCenter = rollCenter;

	const x0 = GfParmGetNum(hdle, AxleSect[index], PRM_SUSPCOURSE, null, 0.0);
	SimSuspConfig(hdle, AxleSect[index], axle.thirdSusp, 0.0, x0);

	if (index === 0) {
		axle.arbSuspSpringK = GfParmGetNum(hdle, SECT_FRNTARB, PRM_SPR, null, 0.0);
	} else {
		axle.arbSuspSpringK = GfParmGetNum(hdle, SECT_REARARB, PRM_SPR, null, 0.0);
	}

	car.wheel[index * 2].feedBack.I += axle.I / 2.0;
	car.wheel[index * 2 + 1].feedBack.I += axle.I / 2.0;
}

export function SimAxleUpdate(car, index) {
	const axle = car.axle[index];
	let str, stl, vr, vl;

	str = car.wheel[index * 2].susp.x;
	stl = car.wheel[index * 2 + 1].susp.x;
	vr = car.wheel[index * 2].susp.v;
	vl = car.wheel[index * 2 + 1].susp.v;

	// Anti roll bar
	const farb = axle.arbSuspSpringK * (stl - str);

	// Third element
	axle.thirdSusp.x = (stl + str) / 2.0;
	axle.thirdSusp.v = (vl + vr) / 2.0;
	SimSuspUpdate(axle.thirdSusp);
	let fthird = 0.0;
	if (axle.thirdSusp.x < axle.thirdSusp.spring.xMax && axle.thirdSusp.force > 0.0) {
		fthird = axle.thirdSusp.force / 2.0;
	}

	// right
	car.wheel[index * 2].axleFz = farb + fthird;
	// left
	car.wheel[index * 2 + 1].axleFz = -farb + fthird;
}
