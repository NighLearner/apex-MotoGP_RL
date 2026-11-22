/***************************************************************************

    file                 : engine.cpp
    created              : Sun Mar 19 00:06:55 CET 2000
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

import { Sim, urandom } from './sim.js';
import {
	SECT_ENGINE, ARR_DATAPTS, PRM_REVSLIM, PRM_REVSMAX, PRM_TICKOVER, PRM_INERTIA, PRM_FUELCONS,
	PRM_ENGBRKCOEFF, PRM_RPM, PRM_TQ, RM_CAR_STATE_BROKEN, RM_CAR_STATE_ELIMINATED
} from './interfaces.js';
import { CLUTCH_APPLIED } from './carstruct.js';
import { GfParmGetNum, GfParmGetEltNb } from './params.js';

export function SimEngineConfig(car) {
	const hdle = car.params;
	let i;
	let maxTq;
	let rpmMaxTq = 0;
	let idx;
	let data;
	const edesc = [];

	car.engine.revsLimiter = GfParmGetNum(hdle, SECT_ENGINE, PRM_REVSLIM, null, 800);
	car.carElt.priv.enginerpmRedLine = car.engine.revsLimiter;
	car.engine.revsMax     = GfParmGetNum(hdle, SECT_ENGINE, PRM_REVSMAX, null, 1000);
	car.carElt.priv.enginerpmMax = car.engine.revsMax;
	car.engine.tickover    = GfParmGetNum(hdle, SECT_ENGINE, PRM_TICKOVER, null, 150);
	car.engine.I           = GfParmGetNum(hdle, SECT_ENGINE, PRM_INERTIA, null, 0.2423);
	car.engine.fuelcons    = GfParmGetNum(hdle, SECT_ENGINE, PRM_FUELCONS, null, 0.0622);
	car.engine.brakeCoeff  = GfParmGetNum(hdle, SECT_ENGINE, PRM_ENGBRKCOEFF, null, 0.33);
	car.engine.exhaust_pressure = 0.0;
	car.engine.exhaust_refract = 0.1;
	car.engine.fuelcons *= Sim.rulesFuelFactor;

	idx = SECT_ENGINE + "/" + ARR_DATAPTS;
	car.engine.curve.nbPts = GfParmGetEltNb(hdle, idx);

	for (i = 0; i < car.engine.curve.nbPts + 1; i++) {
		edesc.push({ rpm: 0, tq: 0 });
	}

	for (i = 0; i < car.engine.curve.nbPts; i++) {
		idx = SECT_ENGINE + "/" + ARR_DATAPTS + "/" + (i + 1);
		edesc[i].rpm = GfParmGetNum(hdle, idx, PRM_RPM, null, car.engine.revsMax);
		edesc[i].tq  = GfParmGetNum(hdle, idx, PRM_TQ, null, 0);
	}
	edesc[i].rpm = edesc[i - 1].rpm;
	edesc[i].tq  = edesc[i - 1].tq;

	maxTq = 0;
	car.engine.curve.maxPw = 0;
	car.engine.curve.data = [];
	for (i = 0; i < car.engine.curve.nbPts; i++) {
		data = { rads: 0, a: 0, b: 0 };
		car.engine.curve.data.push(data);

		data.rads = edesc[i + 1].rpm;
		if ((data.rads >= car.engine.tickover)
			&& (edesc[i + 1].tq > maxTq)
			&& (data.rads < car.engine.revsLimiter)) {
			maxTq = edesc[i + 1].tq;
			rpmMaxTq = data.rads;
		}
		if ((data.rads >= car.engine.tickover)
			&& (data.rads * edesc[i + 1].tq > car.engine.curve.maxPw)
			&& (data.rads < car.engine.revsLimiter)) {
			car.engine.curve.TqAtMaxPw = edesc[i + 1].tq;
			car.engine.curve.maxPw = data.rads * edesc[i + 1].tq;
			car.engine.curve.rpmMaxPw = data.rads;
		}

		/* T(rpm) = a * rpm + b between map point i and i+1. The last entry divides 0 by 0
		   (the extra point is a copy of the last one), as in the original; it is never reached
		   because the revs limiter is below the last map point. */
		data.a = (edesc[i + 1].tq - edesc[i].tq) / (edesc[i + 1].rpm - edesc[i].rpm);
		data.b = edesc[i].tq - data.a * edesc[i].rpm;
	}

	car.engine.curve.maxTq = maxTq;
	car.carElt.priv.engineMaxTq = maxTq;
	car.carElt.priv.enginerpmMaxTq = rpmMaxTq;
	car.carElt.priv.engineMaxPw = car.engine.curve.maxPw;
	car.carElt.priv.enginerpmMaxPw = car.engine.curve.rpmMaxPw;

	car.engine.rads = car.engine.tickover;
}

/* Update torque output with engine rpm and accelerator command */
export function SimEngineUpdateTq(car) {
	let i;
	const engine = car.engine;
	const curve = engine.curve;

	if ((car.fuel <= 0.0) || (car.carElt.pub.state & (RM_CAR_STATE_BROKEN | RM_CAR_STATE_ELIMINATED))) {
		engine.rads = 0;
		engine.Tq = 0;
		return;
	}

	if (engine.rads > engine.revsLimiter) {
		engine.rads = engine.revsLimiter;
		engine.Tq = 0;
	} else {
		for (i = 0; i < car.engine.curve.nbPts; i++) {
			if (engine.rads < curve.data[i].rads) {
				const Tmax = engine.rads * curve.data[i].a + curve.data[i].b;
				const EngBrkK = engine.brakeCoeff * (engine.rads - engine.tickover) / (engine.revsMax - engine.tickover);

				engine.Tq = Tmax * (car.ctrl.accelCmd * (1.0 + EngBrkK) - EngBrkK);
				car.fuel -= Math.abs(engine.Tq) * engine.rads * engine.fuelcons * 0.0000001 * Sim.SimDeltaTime;
				if (car.fuel <= 0.0) {
					car.fuel = 0.0;
				}
				return;
			}
		}
	}
}

/*
 * Function
 *	SimEngineUpdateRpm
 *
 * Description
 *	update engine RPM with wheels RPM
 *
 * Parameters
 *	car and axle RPM
 *
 * Return
 *	axle rpm for wheel update
 *	0 if no wheel update
 */
export function SimEngineUpdateRpm(car, axleRpm) {
	const trans = car.transmission;
	const clutch = trans.clutch;
	const engine = car.engine;
	let freerads;
	let transfer;

	if (car.fuel <= 0.0) {
		engine.rads = 0;
		clutch.state = CLUTCH_APPLIED;
		clutch.transferValue = 0.0;
		return 0.0;
	}

	freerads = engine.rads;
	freerads += engine.Tq / engine.I * Sim.SimDeltaTime;
	{
		let dp = engine.pressure;
		engine.pressure = engine.pressure * 0.9 + 0.1 * engine.Tq;
		dp = (0.001 * Math.abs(engine.pressure - dp));
		dp = Math.abs(dp);
		const rth = urandom();
		if (dp > rth) {
			engine.exhaust_pressure += rth;
		}
		engine.exhaust_pressure *= 0.9;
		car.carElt.priv.smoke += 5.0 * engine.exhaust_pressure;
		car.carElt.priv.smoke *= 0.99;
	}

	if ((clutch.transferValue > 0.01) && (trans.gearbox.gear)) {
		transfer = clutch.transferValue * clutch.transferValue * clutch.transferValue * clutch.transferValue;

		engine.rads = axleRpm * trans.curOverallRatio * transfer + freerads * (1.0 - transfer);

		if (engine.rads < engine.tickover) {
			engine.rads = engine.tickover;
		} else if (engine.rads > engine.revsMax) {
			engine.rads = engine.revsMax;
			return engine.revsMax / trans.curOverallRatio;
		}
	} else {
		engine.rads = freerads;
	}
	return 0.0;
}
