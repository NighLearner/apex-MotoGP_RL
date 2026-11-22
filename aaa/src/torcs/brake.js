/***************************************************************************

    file                 : brake.cpp
    created              : Sun Mar 19 00:05:26 CET 2000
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

import { toInt } from './tgf.js';
import { Sim } from './sim.js';
import {
	FRNT_RGT, FRNT_LFT, REAR_RGT, REAR_LFT, SECT_BRKSYST,
	PRM_BRKDIAM, PRM_BRKAREA, PRM_MU, PRM_INERTIA, PRM_BRKREP, PRM_BRKPRESS,
	PRM_BRKREPCMD_CLICKVALUE, PRM_BRKREPCMD_MAXCLICKS
} from './interfaces.js';
import { GfParmGetNum } from './params.js';

export function SimBrakeConfig(hdle, section, brake) {
	let diam, area, mu;

	diam     = GfParmGetNum(hdle, section, PRM_BRKDIAM, null, 0.2);
	area     = GfParmGetNum(hdle, section, PRM_BRKAREA, null, 0.002);
	mu       = GfParmGetNum(hdle, section, PRM_MU, null, 0.30);
	brake.coeff = diam * 0.5 * area * mu;

	brake.I = GfParmGetNum(hdle, section, PRM_INERTIA, null, 0.13);
	brake.radius = diam / 2.0;
}

export function SimBrakeUpdate(car, wheel, brake) {
	brake.Tq = brake.coeff * brake.pressure;

	const cooling = (Math.abs(car.DynGC.vel.x) * 0.02 + 0.1) * Sim.SimDeltaTime;
	brake.temp -= cooling;
	if (brake.temp < 0) brake.temp = 0;
	const heating = (brake.pressure * brake.radius * Math.abs(wheel.spinVel) * 2.5e-8) * Sim.SimDeltaTime;
	brake.temp += heating;
	if (brake.temp > 1.0) brake.temp = 1.0;
}

export function SimBrakeSystemConfig(car) {
	const hdle = car.params;

	car.brkSyst.rep   = GfParmGetNum(hdle, SECT_BRKSYST, PRM_BRKREP, null, 0.5);
	car.brkSyst.coeff = GfParmGetNum(hdle, SECT_BRKSYST, PRM_BRKPRESS, null, 1000000);
	car.brkSyst.repCmdClickValue = GfParmGetNum(hdle, SECT_BRKSYST, PRM_BRKREPCMD_CLICKVALUE, null, 0.0025);
	car.brkSyst.repCmdMaxClicks = toInt(GfParmGetNum(hdle, SECT_BRKSYST, PRM_BRKREPCMD_MAXCLICKS, null, 20));
}

export function SimBrakeSystemUpdate(car) {
	const brkSyst = car.brkSyst;
	let ctrl = car.ctrl.brakeCmd;
	let brakeRepartitionCmd = car.ctrl.brakeRepartitionCmd;

	// Check boundaries of allowed adjustment, adjust if out of bounds
	if (brakeRepartitionCmd > brkSyst.repCmdMaxClicks) {
		brakeRepartitionCmd = brkSyst.repCmdMaxClicks;
	} else if (brakeRepartitionCmd < -brkSyst.repCmdMaxClicks) {
		brakeRepartitionCmd = -brkSyst.repCmdMaxClicks;
	}

	// Calculate effective brake repartition considering the driver input, checking boundaries of final repartition
	let repartition = brkSyst.rep + brakeRepartitionCmd * car.brkSyst.repCmdClickValue;
	if (repartition > 1.0) {
		repartition = 1.0;
	} else if (repartition < 0.0) {
		repartition = 0.0;
	}

	ctrl *= brkSyst.coeff;
	car.wheel[FRNT_RGT].brake.pressure = car.wheel[FRNT_LFT].brake.pressure = ctrl * repartition;
	car.wheel[REAR_RGT].brake.pressure = car.wheel[REAR_LFT].brake.pressure = ctrl * (1 - repartition);
}
