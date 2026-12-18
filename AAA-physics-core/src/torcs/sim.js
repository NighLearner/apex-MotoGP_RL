/***************************************************************************

    file                 : sim.h
    created              : Sun Mar 19 00:07:42 CET 2000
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
/* The globals sim.h declares extern (defined in simu.cpp and categories.cpp). They live on one
   object because an imported ES module binding cannot be assigned from another module. */

export const Sim = {
	SimCarTable: null,
	SimDeltaTime: 0,
	SimTelemetry: 0,
	SimNbCars: 0,
	rulesFuelFactor: 1.0,
	rulesDamageFactor: 1.0,
	rulesTireFactor: 0.0,
	/* The track handed to SimInit is only used by the SOLID wall collision, which is left out.
	   The physics reaches the ground through this object (see index.js for its functions). */
	ground: null
};

/* categories.cpp (tdble arrays, so the float values) */
export const simDammageFactor = [0.0, 0.5, Math.fround(0.8), 1.0, 1.0];
export const simSkidFactor = [Math.fround(0.40), Math.fround(0.35), Math.fround(0.3), 0.0, 0.0];

export const SIM_SUSP_COMP = 1;
export const SIM_SUSP_EXT = 2;
export const SIM_WH_ONAIR = 4;

/* The original is ((float)rand()-1)/((float)RAND_MAX). It only feeds the exhaust smoke value,
   never the motion, so any generator does; this one is fixed so runs repeat exactly. */
let urandomState = 1;
export function urandom() {
	urandomState = (Math.imul(urandomState, 1103515245) + 12345) & 0x7fffffff;
	return (urandomState - 1) / 0x7fffffff;
}
