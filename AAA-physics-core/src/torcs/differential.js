/***************************************************************************

    file                 : differential.cpp
    created              : Sun Mar 19 00:06:33 CET 2000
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

import { SIGN } from './tgf.js';
import { Sim } from './sim.js';
import {
	PRM_INERTIA, PRM_EFFICIENCY, PRM_RATIO, PRM_MIN_TQ_BIAS, PRM_MAX_TQ_BIAS, PRM_MAX_SLIP_BIAS,
	PRM_LOCKING_TQ, PRM_LOCKINGBRAKE_TQ, PRM_VISCOSITY_FACTOR, PRM_TYPE,
	VAL_DIFF_NONE, VAL_DIFF_LIMITED_SLIP, VAL_DIFF_VISCOUS_COUPLER, VAL_DIFF_SPOOL, VAL_DIFF_FREE
} from './interfaces.js';
import { DIFF_NONE, DIFF_SPOOL, DIFF_FREE, DIFF_LIMITED_SLIP, DIFF_VISCOUS_COUPLER } from './carstruct.js';
import { GfParmGetNum, GfParmGetStr } from './params.js';
import { SimEngineUpdateRpm } from './engine.js';

/* Brake torque opposes the rotation; a step that would cross zero stops at zero; at exactly zero
   speed a negative step (SIGN(0) is positive) is dropped. */
function applyBrakeToSpinVel(spinVel, brkTq, inertia) {
	const BrTq = -SIGN(spinVel) * brkTq;
	let ndot = Sim.SimDeltaTime * BrTq / inertia;

	if (((ndot * spinVel) < 0.0) && (Math.abs(ndot) > Math.abs(spinVel))) {
		ndot = -spinVel;
	}
	if ((spinVel === 0.0) && (ndot < 0.0)) {
		ndot = 0.0;
	}

	return spinVel + ndot;
}

export function SimDifferentialConfig(hdle, section, differential) {
	differential.I		= GfParmGetNum(hdle, section, PRM_INERTIA, null, 0.1);
	differential.efficiency	= GfParmGetNum(hdle, section, PRM_EFFICIENCY, null, 1.0);
	differential.ratio		= GfParmGetNum(hdle, section, PRM_RATIO, null, 1.0);
	differential.dTqMin	= GfParmGetNum(hdle, section, PRM_MIN_TQ_BIAS, null, 0.05);
	differential.dTqMax	= GfParmGetNum(hdle, section, PRM_MAX_TQ_BIAS, null, 0.80) - differential.dTqMin;
	if (differential.dTqMax < 0.0) differential.dTqMax = 0.0;
	differential.dSlipMax	= GfParmGetNum(hdle, section, PRM_MAX_SLIP_BIAS, null, 0.03);
	differential.lockInputTq	= GfParmGetNum(hdle, section, PRM_LOCKING_TQ, null, 3000.0);
	differential.lockBrakeInputTq = GfParmGetNum(hdle, section, PRM_LOCKINGBRAKE_TQ, null, differential.lockInputTq * Math.fround(0.33));	/* 0.33f */
	differential.viscosity	= GfParmGetNum(hdle, section, PRM_VISCOSITY_FACTOR, null, 1.0);

	const type = GfParmGetStr(hdle, section, PRM_TYPE, VAL_DIFF_NONE);
	if (type === VAL_DIFF_LIMITED_SLIP) {
		differential.type = DIFF_LIMITED_SLIP;
	} else if (type === VAL_DIFF_VISCOUS_COUPLER) {
		differential.type = DIFF_VISCOUS_COUPLER;
	} else if (type === VAL_DIFF_SPOOL) {
		differential.type = DIFF_SPOOL;
	} else if (type === VAL_DIFF_FREE) {
		differential.type = DIFF_FREE;
	} else {
		differential.type = DIFF_NONE;
	}

	differential.feedBack.I = differential.I * differential.ratio * differential.ratio +
		(differential.inAxis[0].I + differential.inAxis[1].I) / differential.efficiency;
}

function updateSpool(car, differential, first) {
	let DrTq;
	let ndot;
	let spinVel;
	let engineReaction;
	let I;
	let inTq, brkTq;

	DrTq = differential.in.Tq;

	I = differential.outAxis[0].I + differential.outAxis[1].I;
	inTq = differential.inAxis[0].Tq + differential.inAxis[1].Tq;
	brkTq = differential.inAxis[0].brkTq + differential.inAxis[1].brkTq;

	ndot = Sim.SimDeltaTime * (DrTq - inTq) / I;
	spinVel = differential.inAxis[0].spinVel + ndot;
	spinVel = applyBrakeToSpinVel(spinVel, brkTq, I);
	if (first) {
		engineReaction = SimEngineUpdateRpm(car, spinVel);
		if (engineReaction !== 0.0) {
			spinVel = engineReaction;
		}
	}
	differential.outAxis[0].spinVel = differential.outAxis[1].spinVel = spinVel;

	differential.outAxis[0].Tq = (differential.outAxis[0].spinVel - differential.inAxis[0].spinVel) / Sim.SimDeltaTime * differential.outAxis[0].I;
	differential.outAxis[1].Tq = (differential.outAxis[1].spinVel - differential.inAxis[1].spinVel) / Sim.SimDeltaTime * differential.outAxis[1].I;
}

export function SimDifferentialUpdate(car, differential, first) {
	let DrTq, DrTq0, DrTq1;
	let ndot0, ndot1;
	let spinVel0, spinVel1;
	let inTq0, inTq1;
	let spdRatioMax, commomSpinVel;
	let deltaSpd, deltaTq, bias, lockTq, biassign;
	let engineReaction;
	let meanv;

	if (differential.type === DIFF_SPOOL) {
		updateSpool(car, differential, first);
		return;
	}

	DrTq = differential.in.Tq;

	spinVel0 = differential.inAxis[0].spinVel;
	spinVel1 = differential.inAxis[1].spinVel;

	inTq0 = differential.inAxis[0].Tq;
	inTq1 = differential.inAxis[1].Tq;

	commomSpinVel = Math.abs(spinVel0) + Math.abs(spinVel1);
	if (commomSpinVel !== 0) {
		const spdRatio = Math.abs(spinVel0 - spinVel1) / commomSpinVel;

		switch (differential.type) {
		case DIFF_FREE:
			{
				const spiderTq = inTq1 - inTq0;
				DrTq0 = (DrTq + spiderTq) * 0.5;
				DrTq1 = (DrTq - spiderTq) * 0.5;
			}
			break;
		case DIFF_LIMITED_SLIP:
			if (DrTq > differential.lockInputTq || DrTq < -differential.lockBrakeInputTq) {
				updateSpool(car, differential, first);
				return;
			}

			if (DrTq >= 0.0) {
				lockTq = differential.lockInputTq;
				biassign = 1.0;
			} else {
				lockTq = -differential.lockBrakeInputTq;
				biassign = -1.0;
			}

			spdRatioMax = differential.dSlipMax - DrTq * differential.dSlipMax / lockTq;
			bias = 0.0;
			if (spdRatio > spdRatioMax) {
				deltaSpd = (spdRatio - spdRatioMax) * commomSpinVel / 2.0;
				if (spinVel0 > spinVel1) {
					spinVel0 -= deltaSpd;
					spinVel1 += deltaSpd;
					bias = -(spdRatio - spdRatioMax);
				} else {
					spinVel0 += deltaSpd;
					spinVel1 -= deltaSpd;
					bias = (spdRatio - spdRatioMax);
				}
			}

			{
				const spiderTq = inTq1 - inTq0;
				DrTq0 = (DrTq * (1.0 + bias * biassign) + spiderTq) * 0.5;
				DrTq1 = (DrTq * (1.0 - bias * biassign) - spiderTq) * 0.5;
			}
			break;
		case DIFF_VISCOUS_COUPLER:
			if (spinVel0 >= spinVel1) {
				DrTq0 = DrTq * differential.dTqMin;
				DrTq1 = DrTq * (1.0 - differential.dTqMin);
			} else {
				deltaTq = differential.dTqMin + (1.0 - Math.exp(-Math.abs(differential.viscosity * (spinVel0 - spinVel1)))) * differential.dTqMax;
				DrTq0 = DrTq * deltaTq;
				DrTq1 = DrTq * (1.0 - deltaTq);
			}

			break;
		default: /* NONE ? */
			DrTq0 = DrTq1 = 0.0;
			break;
		}
	} else {
		DrTq0 = DrTq / 2.0;
		DrTq1 = DrTq / 2.0;
	}

	ndot0 = Sim.SimDeltaTime * (DrTq0 - inTq0) / differential.outAxis[0].I;
	spinVel0 += ndot0;
	ndot1 = Sim.SimDeltaTime * (DrTq1 - inTq1) / differential.outAxis[1].I;
	spinVel1 += ndot1;

	spinVel0 = applyBrakeToSpinVel(spinVel0, differential.inAxis[0].brkTq, differential.outAxis[0].I);
	spinVel1 = applyBrakeToSpinVel(spinVel1, differential.inAxis[1].brkTq, differential.outAxis[1].I);

	if (first) {
		meanv = (spinVel0 + spinVel1) / 2.0;
		engineReaction = SimEngineUpdateRpm(car, meanv);
		if (meanv !== 0.0) {
			engineReaction = engineReaction / meanv;
			if (engineReaction !== 0.0) {
				spinVel1 *= engineReaction;
				spinVel0 *= engineReaction;
			}
		}
	}

	differential.outAxis[0].spinVel = spinVel0;
	differential.outAxis[1].spinVel = spinVel1;

	differential.outAxis[0].Tq = (differential.outAxis[0].spinVel - differential.inAxis[0].spinVel) / Sim.SimDeltaTime * differential.outAxis[0].I;
	differential.outAxis[1].Tq = (differential.outAxis[1].spinVel - differential.inAxis[1].spinVel) / Sim.SimDeltaTime * differential.outAxis[1].I;
}
