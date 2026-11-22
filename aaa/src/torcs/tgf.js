/***************************************************************************

    file                 : tgf.h
    created              : Sun Jan 30 22:54:28 CET 2000
    copyright            : (C) 2000-2014 by Eric Espie, Bernhard Wymann
    email                : torcs@free.fr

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
/* The macros and constants of tgf.h and robottools.h that the physics uses. */

export const PI = 3.14159265358979323846;

/* const tdble G = 9.80665f: a float in the original, so its float value is used. */
export const G = Math.fround(9.80665);

/* (tdble)(2.0*PI), the amount NORM_PI_PI adds or subtracts. */
const TWO_PI_TDBLE = Math.fround(2.0 * PI);

export function MIN(x, y) { return x < y ? x : y; }
export function MAX(x, y) { return x > y ? x : y; }
export function SIGN(x) { return x < 0.0 ? -1.0 : 1.0; }
export function RAD2DEG(x) { return x * (180.0 / PI); }
export function DIST(x1, y1, x2, y2) { return Math.sqrt((x1 - x2) * (x1 - x2) + (y1 - y2) * (y1 - y2)); }

/* The C macros change their argument in place; these return the new value. */
export function NORM_PI_PI(x) {
	while (x > PI) { x -= TWO_PI_TDBLE; }
	while (x < -PI) { x += TWO_PI_TDBLE; }
	return x;
}

export function NORM0_2PI(x) {
	while (x > 2.0 * PI) { x -= TWO_PI_TDBLE; }
	while (x < 0.0) { x += TWO_PI_TDBLE; }
	return x;
}

/* C float-to-int conversion truncates toward zero. */
export function toInt(x) { return Math.trunc(x); }
