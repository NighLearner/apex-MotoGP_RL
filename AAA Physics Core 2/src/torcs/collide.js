/***************************************************************************

    file                 : collide.cpp
    created              : Sun Mar 19 00:06:19 CET 2000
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
/* Ported: the chassis-to-ground check (SimCarCollideZ) and the track barrier check
   (SimCarCollideXYScene). Left out: everything that uses the SOLID library (car-to-car and
   car-to-wall: SimCarCollideConfig, SimCarCollideInit, the SOLID part of SimCarCollideCars). */

import { RAD2DEG, toInt, MAX, SIGN } from './tgf.js';
import { Sim, simDammageFactor } from './sim.js';
import {
	RM_CAR_STATE_NO_SIMU, RM_CAR_STATE_FINISH, TR_LPOS_SEGMENT, TR_LPOS_TRACK, TR_SIDE_LFT, TR_SIDE_RGT,
	newTrkLocPos, newT3Dd, SEM_COLLISION, SEM_COLLISION_XYSCENE, SEM_COLLISION_Z, SEM_COLLISION_Z_CRASH, SEM_COLLISION_CAR
} from './interfaces.js';
import { sgNewMat4, sgMakeRotMat4, sgTransposeNegateMat4, sgXformVec3 } from './sg.js';

export function SimCarCollideZ(car) {
	let i;
	const CRASH_THRESHOLD = -5.0;

	if (car.carElt.pub.state & RM_CAR_STATE_NO_SIMU) {
		return;
	}

	// Transformation matrix to bring the surface normal into the car body local coordinate system.
	const dst = sgNewMat4();
	sgMakeRotMat4(dst, RAD2DEG(car.DynGC.pos.az), RAD2DEG(car.DynGC.pos.ax), RAD2DEG(car.DynGC.pos.ay));
	sgTransposeNegateMat4(dst);

	// Normal of the surface under the center of gravity of the car.
	const normal = newT3Dd();
	const normalPos = newTrkLocPos();
	Sim.ground.RtTrackGlobal2Local(car.trkPos.seg, car.DynGCg.pos.x, car.DynGCg.pos.y, normalPos, TR_LPOS_SEGMENT);
	Sim.ground.RtTrackSurfaceNormalL(normalPos, normal);

	// Now transform the normal to the car body coordinate system.
	const dstVec = [0, 0, 0];
	sgXformVec3(dstVec, [normal.x, normal.y, normal.z], dst);
	let sumdz = 0.0;

	// Check if any car corners are below the surface. If so, try to rotate the corner out of the ground.
	for (i = 0; i < 4; i++) {
		const cornerPos = newTrkLocPos();
		Sim.ground.RtTrackGlobal2Local(car.trkPos.seg, car.corner[i].pos.ax, car.corner[i].pos.ay, cornerPos, TR_LPOS_SEGMENT);
		const z = Sim.ground.RtTrackHeightL(cornerPos);
		const dz = car.corner[i].pos.az - z;
		sumdz += dz;

		// Car corner below surface
		if (dz < 0.0) {
			const dPosAy = dz / car.corner[i].pos.x * Math.abs(dstVec[0]);
			car.DynGCg.pos.ay += dPosAy;
			const dPosAx = dz / car.corner[i].pos.y * Math.abs(dstVec[1]);
			car.DynGCg.pos.ax -= dPosAx;
			car.collision |= SEM_COLLISION | SEM_COLLISION_Z;
		}
	}

	if (sumdz > 0.0) sumdz = 0.0;

	// The above part cannot resolve the collision in all cases, e.g. when all corners are below the surface.
	// For this case we check if the car floor below the center of gravity is eventually below the ground too.
	const z = Sim.ground.RtTrackHeightG(car.trkPos.seg, car.DynGCg.pos.x, car.DynGCg.pos.y);
	const dz = car.DynGCg.pos.z - (car.statGC.z - sumdz) / normal.z - z;

	if (dz < 0.0) {
		const dotProd = (car.DynGCg.vel.x * normal.x + car.DynGCg.vel.y * normal.y + car.DynGCg.vel.z * normal.z);
		if (dotProd < 0.0) {
			if (dotProd < CRASH_THRESHOLD) {
				car.collision |= SEM_COLLISION_Z_CRASH;
			}
			car.collision |= SEM_COLLISION | SEM_COLLISION_Z;
			car.DynGCg.vel.x -= normal.x * dotProd;
			car.DynGCg.vel.y -= normal.y * dotProd;
			car.DynGCg.vel.z -= normal.z * dotProd;

			if ((car.carElt.pub.state & RM_CAR_STATE_FINISH) === 0) {
				car.dammage += toInt(normalPos.seg.surface.kDammage * Math.abs(dotProd) * Sim.rulesDamageFactor * simDammageFactor[car.carElt.info.skillLevel]);
			}
		}
	}
}

/* Collision of car with the track barriers. One difference from the original: a segment
   without a barrier on that side (the flat test strip has none) is skipped. */
const VELSCALE = 10.0;
const VELMAX = 6.0;

export function SimCarCollideXYScene(car) {
	let seg = car.trkPos.seg;
	const trkpos = newTrkLocPos();
	let i;
	let initDotProd;
	let dotProd, cx, cy, dotprod2;
	let curBarrier;
	let dmg;

	if (car.carElt.pub.state & RM_CAR_STATE_NO_SIMU) {
		return;
	}

	for (i = 0; i < 4; i++) {
		const corner = car.corner[i];
		seg = car.trkPos.seg;
		Sim.ground.RtTrackGlobal2Local(seg, corner.pos.ax, corner.pos.ay, trkpos, TR_LPOS_TRACK);
		seg = trkpos.seg;
		let toSide;

		if (trkpos.toRight < 0.0) {
			// collision with right border.
			curBarrier = seg.barrier ? seg.barrier[TR_SIDE_RGT] : null;
			toSide = trkpos.toRight;
		} else if (trkpos.toLeft < 0.0) {
			// collision with left border.
			curBarrier = seg.barrier ? seg.barrier[TR_SIDE_LFT] : null;
			toSide = trkpos.toLeft;
		} else {
			continue;
		}
		if (!curBarrier) continue;

		const nx = curBarrier.normal.x;
		const ny = curBarrier.normal.y;

		car.DynGCg.pos.x -= nx * toSide;
		car.DynGCg.pos.y -= ny * toSide;

		// Corner position relative to center of gravity.
		cx = corner.pos.ax - car.DynGCg.pos.x;
		cy = corner.pos.ay - car.DynGCg.pos.y;

		car.blocked = 1;
		car.collision |= SEM_COLLISION;

		// Impact speed perpendicular to barrier (of corner).
		initDotProd = nx * corner.vel.x + ny * corner.vel.y;

		// Compute dmgDotProd (base value for later damage) with a heuristic.
		const absvel = MAX(1.0, Math.sqrt(car.DynGCg.vel.x * car.DynGCg.vel.x + car.DynGCg.vel.y * car.DynGCg.vel.y));
		const GCgnormvel = car.DynGCg.vel.x * nx + car.DynGCg.vel.y * ny;
		const cosa = GCgnormvel / absvel;
		const dmgDotProd = GCgnormvel * cosa;

		dotProd = initDotProd * curBarrier.surface.kFriction;
		car.DynGCg.vel.x -= nx * dotProd;
		car.DynGCg.vel.y -= ny * dotProd;
		dotprod2 = (nx * cx + ny * cy);

		// Angular velocity change caused by friction of colliding car part with wall.
		car.DynGCg.vel.az -= dotprod2 * dotProd / VELSCALE;

		if (Math.abs(car.DynGCg.vel.az) > VELMAX) {
			car.DynGCg.vel.az = SIGN(car.DynGCg.vel.az) * VELMAX;
		}

		// Damage.
		dotProd = initDotProd;
		if (dotProd < 0.0 && (car.carElt.pub.state & RM_CAR_STATE_FINISH) === 0) {
			dmg = curBarrier.surface.kDammage * (0.5 * dmgDotProd * dmgDotProd + 0.005 * Math.abs(1.0 - cosa) * absvel) * Sim.rulesDamageFactor * simDammageFactor[car.carElt.info.skillLevel];
			car.dammage += toInt(dmg);
		} else {
			dmg = 0.0;
		}

		dotProd *= curBarrier.surface.kRebound;

		// If the car moves toward the barrier, rebound.
		if (dotProd < 0.0) {
			car.collision |= SEM_COLLISION_XYSCENE;
			car.normal.x = nx * dmg;
			car.normal.y = ny * dmg;
			car.collpos.x = corner.pos.ax;
			car.collpos.y = corner.pos.ay;
			car.DynGCg.vel.x -= nx * dotProd;
			car.DynGCg.vel.y -= ny * dotProd;
		}
	}
}

/* The original hands every car to SOLID here; only the bookkeeping around it is kept. */
export function SimCarCollideCars(s) {
	let car;
	let carElt;
	let i;

	for (i = 0; i < s.raceInfo.ncars; i++) {
		carElt = s.cars[i];
		if (carElt.pub.state & RM_CAR_STATE_NO_SIMU) {
			continue;
		}

		car = Sim.SimCarTable[carElt.index];
		car.VelColl.x = car.VelColl.y = car.VelColl.z = 0;
		car.VelColl.ax = car.VelColl.ay = car.VelColl.az = 0;
	}

	for (i = 0; i < s.raceInfo.ncars; i++) {
		carElt = s.cars[i];
		if (carElt.pub.state & RM_CAR_STATE_NO_SIMU) {
			continue;
		}
		car = Sim.SimCarTable[carElt.index];
		if (car.collision & SEM_COLLISION_CAR) {
			car.DynGCg.vel.x = car.VelColl.x;
			car.DynGCg.vel.y = car.VelColl.y;
			car.DynGCg.vel.az = car.VelColl.az;
		}
	}
}
