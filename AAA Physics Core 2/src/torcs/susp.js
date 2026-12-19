/***************************************************************************

    file                 : susp.cpp
    created              : Sun Mar 19 00:08:41 CET 2000
    copyright            : (C) 2000-2016 by Eric Espie, Bernhard Wymann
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
import { SIM_SUSP_COMP, SIM_SUSP_EXT } from './sim.js';
import {
	PRM_SPR, PRM_SUSPCOURSE, PRM_BELLCRANK, PRM_PACKERS, PRM_SLOWBUMP, PRM_SLOWREBOUND,
	PRM_FASTBUMP, PRM_FASTREBOUND, PRM_BUMPTHRESHOLD, PRM_REBOUNDTHRESHOLD
} from './interfaces.js';
import { GfParmGetNum } from './params.js';

/*
 * b2 and b3 calculus
 */
function initDamper(susp) {
	const damp = susp.damper;
	damp.bump.b2 = (damp.bump.C1 - damp.bump.C2) * damp.bump.v1;
	damp.rebound.b2 = (damp.rebound.C1 - damp.rebound.C2) * damp.rebound.v1;
}

/*
 * get damper force
 */
function damperForce(susp) {
	let dampdef;
	let f;
	let av;
	let v;

	// limit for damper velocity
	const SUSP_DAMPER_MAX_VELOCITY = 10.0; // [m/s]

	v = susp.v;

	if (Math.abs(v) > SUSP_DAMPER_MAX_VELOCITY) {
		v = SIGN(v) * SUSP_DAMPER_MAX_VELOCITY;
	}

	if (v < 0.0) {
		/* rebound */
		dampdef = susp.damper.rebound;
	} else {
		/* bump */
		dampdef = susp.damper.bump;
	}

	av = Math.abs(v);
	if (av < dampdef.v1) {
		f = (dampdef.C1 * av);
	} else {
		f = (dampdef.C2 * av + dampdef.b2);
	}

	f *= SIGN(v);

	return f;
}

/*
 * get spring force
 */
function springForce(susp) {
	const spring = susp.spring;
	let f;

	/* K is < 0 */
	f = spring.K * (susp.x - spring.x0) + spring.F0;
	if (f < 0.0) {
		// Compression spring, so the force can never change the sign.
		f = 0.0;
	}

	return f;
}

export function SimSuspCheckIn(susp) {
	susp.state = 0;
	if (susp.x < susp.spring.packers) {
		susp.x = susp.spring.packers;
		susp.state = SIM_SUSP_COMP;
	}

	susp.x *= susp.spring.bellcrank;
	if (susp.x > susp.spring.xMax) {
		susp.x = susp.spring.xMax;
		susp.state = SIM_SUSP_EXT;
	}
}

export function SimSuspUpdate(susp) {
	const internalForce = springForce(susp) + damperForce(susp);
	if (internalForce <= 0.0) {
		susp.force = 0.0;
	} else {
		susp.force = internalForce * susp.spring.bellcrank;
	}
}

export function SimSuspConfig(hdle, section, susp, F0, X0) {
	susp.spring.K          = GfParmGetNum(hdle, section, PRM_SPR, null, 175000.0);
	susp.spring.xMax       = GfParmGetNum(hdle, section, PRM_SUSPCOURSE, null, 0.5);
	susp.spring.bellcrank  = GfParmGetNum(hdle, section, PRM_BELLCRANK, null, 1.0);
	susp.spring.packers    = GfParmGetNum(hdle, section, PRM_PACKERS, null, 0.0);
	susp.damper.bump.C1    = GfParmGetNum(hdle, section, PRM_SLOWBUMP, null, 0.0);
	susp.damper.rebound.C1 = GfParmGetNum(hdle, section, PRM_SLOWREBOUND, null, 0.0);
	susp.damper.bump.C2    = GfParmGetNum(hdle, section, PRM_FASTBUMP, null, susp.damper.bump.C1);
	susp.damper.rebound.C2 = GfParmGetNum(hdle, section, PRM_FASTREBOUND, null, susp.damper.rebound.C1);
	susp.damper.bump.v1    = GfParmGetNum(hdle, section, PRM_BUMPTHRESHOLD, null, 0.5);
	susp.damper.rebound.v1 = GfParmGetNum(hdle, section, PRM_REBOUNDTHRESHOLD, null, 0.5);

	susp.spring.x0 = susp.spring.bellcrank * X0;
	susp.spring.F0 = F0 / susp.spring.bellcrank;
	susp.spring.K = -susp.spring.K;

	initDamper(susp);
}
