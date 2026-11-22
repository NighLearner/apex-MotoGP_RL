/*
     PLIB - A Suite of Portable Game Libraries
     Copyright (C) 1998,2002  Steve Baker

     This library is free software; you can redistribute it and/or
     modify it under the terms of the GNU Library General Public
     License as published by the Free Software Foundation; either
     version 2 of the License, or (at your option) any later version.
*/

/* The three plib "sg" matrix functions TORCS simuv2 calls, ported to JavaScript.
   Matrices are mat[row][col] like sgMat4, vectors are [x, y, z]. */

/* SG_DEGREES_TO_RADIANS = SG_PI / SG_180 with SG_PI = 3.1415926535f, in float: 0.01745329238474369. */
const SG_DEGREES_TO_RADIANS = Math.fround(Math.fround(3.1415926535) / 180.0);

function sgSin(s) { return Math.sin(s * SG_DEGREES_TO_RADIANS); }
function sgCos(s) { return Math.cos(s * SG_DEGREES_TO_RADIANS); }

export function sgNewMat4() {
	return [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
}

/* h, p, r in degrees. Skips sin/cos for an angle that is exactly zero, like the original. */
export function sgMakeCoordMat4(m, x, y, z, h, p, r) {
	let ch, sh, cp, sp, cr, sr, srsp, crsp, srcp;

	if (h === 0.0) {
		ch = 1.0;
		sh = 0.0;
	} else {
		sh = sgSin(h);
		ch = sgCos(h);
	}

	if (p === 0.0) {
		cp = 1.0;
		sp = 0.0;
	} else {
		sp = sgSin(p);
		cp = sgCos(p);
	}

	if (r === 0.0) {
		cr = 1.0;
		sr = 0.0;
		srsp = 0.0;
		srcp = 0.0;
		crsp = sp;
	} else {
		sr = sgSin(r);
		cr = sgCos(r);
		srsp = sr * sp;
		crsp = cr * sp;
		srcp = sr * cp;
	}

	m[0][0] = ch * cr - sh * srsp;
	m[1][0] = -sh * cp;
	m[2][0] = sr * ch + sh * crsp;
	m[3][0] = x;

	m[0][1] = cr * sh + srsp * ch;
	m[1][1] = ch * cp;
	m[2][1] = sr * sh - crsp * ch;
	m[3][1] = y;

	m[0][2] = -srcp;
	m[1][2] = sp;
	m[2][2] = cr * cp;
	m[3][2] = z;

	m[0][3] = 0.0;
	m[1][3] = 0.0;
	m[2][3] = 0.0;
	m[3][3] = 1.0;
}

export function sgMakeRotMat4(dst, h, p, r) {
	sgMakeCoordMat4(dst, 0.0, 0.0, 0.0, h, p, r);
}

/* dst = transpose of the rotation part of src, translation negated through it.
   With one argument it works in place. */
export function sgTransposeNegateMat4(dst, src) {
	if (src === undefined) {
		const tmp = sgNewMat4();
		sgTransposeNegateMat4(tmp, dst);
		for (let i = 0; i < 4; i++) {
			for (let j = 0; j < 4; j++) {
				dst[i][j] = tmp[i][j];
			}
		}
		return;
	}

	dst[0][0] = src[0][0];
	dst[1][0] = src[0][1];
	dst[2][0] = src[0][2];
	dst[3][0] = -(src[3][0] * src[0][0] + src[3][1] * src[0][1] + src[3][2] * src[0][2]);

	dst[0][1] = src[1][0];
	dst[1][1] = src[1][1];
	dst[2][1] = src[1][2];
	dst[3][1] = -(src[3][0] * src[1][0] + src[3][1] * src[1][1] + src[3][2] * src[1][2]);

	dst[0][2] = src[2][0];
	dst[1][2] = src[2][1];
	dst[2][2] = src[2][2];
	dst[3][2] = -(src[3][0] * src[2][0] + src[3][1] * src[2][1] + src[3][2] * src[2][2]);

	dst[0][3] = 0.0;
	dst[1][3] = 0.0;
	dst[2][3] = 0.0;
	dst[3][3] = 1.0;
}

/* Rotation only (no translation). src and dst may be the same array. */
export function sgXformVec3(dst, src, mat) {
	const t0 = src[0];
	const t1 = src[1];
	const t2 = src[2];

	dst[0] = t0 * mat[0][0] + t1 * mat[1][0] + t2 * mat[2][0];
	dst[1] = t0 * mat[0][1] + t1 * mat[1][1] + t2 * mat[2][1];
	dst[2] = t0 * mat[0][2] + t1 * mat[1][2] + t2 * mat[2][2];
}
