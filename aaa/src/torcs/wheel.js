/***************************************************************************

    file                 : wheel.cpp
    created              : Sun Mar 19 00:09:06 CET 2000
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

import { PI, MIN, MAX, SIGN, NORM_PI_PI } from './tgf.js';
import { Sim, simSkidFactor, SIM_SUSP_EXT, SIM_WH_ONAIR } from './sim.js';
import {
	SECT_FRNTRGTWHEEL, SECT_FRNTLFTWHEEL, SECT_REARRGTWHEEL, SECT_REARLFTWHEEL,
	SECT_FRNTRGTSUSP, SECT_FRNTLFTSUSP, SECT_REARRGTSUSP, SECT_REARLFTSUSP,
	SECT_FRNTRGTBRAKE, SECT_FRNTLFTBRAKE, SECT_REARRGTBRAKE, SECT_REARLFTBRAKE,
	PRM_PRESSURE, PRM_RIMDIAM, PRM_TIREWIDTH, PRM_TIRERATIO, PRM_MU, PRM_INERTIA, PRM_YPOS,
	PRM_RIDEHEIGHT, PRM_TOE, PRM_CAMBER, PRM_CASTER, PRM_CA, PRM_RFACTOR, PRM_EFACTOR,
	PRM_LOADFMAX, PRM_LOADFMIN, PRM_OPLOAD, PRM_MASS, PRM_TREADTHICKNESS, PRM_RIMMASS,
	PRM_HYSTERESIS, PRM_WEAR, PRM_IDEALTEMP,
	TR_LPOS_SEGMENT, TR_SIDE_LFT, TR_SIDE_RGT
} from './interfaces.js';
import { GfParmGetNum } from './params.js';
import { SimSuspConfig, SimSuspCheckIn, SimSuspUpdate } from './susp.js';
import { SimBrakeConfig, SimBrakeUpdate } from './brake.js';

const WheelSect = [SECT_FRNTRGTWHEEL, SECT_FRNTLFTWHEEL, SECT_REARRGTWHEEL, SECT_REARLFTWHEEL];
const SuspSect = [SECT_FRNTRGTSUSP, SECT_FRNTLFTSUSP, SECT_REARRGTSUSP, SECT_REARLFTSUSP];
const BrkSect = [SECT_FRNTRGTBRAKE, SECT_FRNTLFTBRAKE, SECT_REARRGTBRAKE, SECT_REARLFTBRAKE];

export function SimWheelConfig(car, index) {
	const hdle = car.params;
	const carElt = car.carElt;
	const wheel = car.wheel[index];
	let rimdiam, tireratio, pressure;
	let x0, Ca, RFactor, EFactor, patchLen;

	pressure              = GfParmGetNum(hdle, WheelSect[index], PRM_PRESSURE, null, 275600);
	rimdiam               = GfParmGetNum(hdle, WheelSect[index], PRM_RIMDIAM, null, 0.33);
	wheel.tirewidth       = GfParmGetNum(hdle, WheelSect[index], PRM_TIREWIDTH, null, 0.145);
	tireratio             = GfParmGetNum(hdle, WheelSect[index], PRM_TIRERATIO, null, 0.75);
	wheel.mu              = GfParmGetNum(hdle, WheelSect[index], PRM_MU, null, 1.0);
	wheel.I               = GfParmGetNum(hdle, WheelSect[index], PRM_INERTIA, null, 1.5);
	/* brake.I is still 0 here: SimBrakeConfig runs further down. Kept as in the original. */
	wheel.I += wheel.brake.I; // add brake inertia
	wheel.staticPos.y     = GfParmGetNum(hdle, WheelSect[index], PRM_YPOS, null, 0.0);
	x0                    = GfParmGetNum(hdle, WheelSect[index], PRM_RIDEHEIGHT, null, 0.20);
	wheel.staticPos.az    = GfParmGetNum(hdle, WheelSect[index], PRM_TOE, null, 0.0);
	wheel.staticPos.ax    = GfParmGetNum(hdle, WheelSect[index], PRM_CAMBER, null, 0.0);
	wheel.staticPos.ay    = GfParmGetNum(hdle, WheelSect[index], PRM_CASTER, null, 0.0);
	Ca                    = GfParmGetNum(hdle, WheelSect[index], PRM_CA, null, 30.0);
	RFactor               = GfParmGetNum(hdle, WheelSect[index], PRM_RFACTOR, null, 0.8);
	EFactor               = GfParmGetNum(hdle, WheelSect[index], PRM_EFACTOR, null, 0.7);
	wheel.lfMax           = GfParmGetNum(hdle, WheelSect[index], PRM_LOADFMAX, null, 1.6);
	wheel.lfMin           = GfParmGetNum(hdle, WheelSect[index], PRM_LOADFMIN, null, 0.8);
	wheel.opLoad          = GfParmGetNum(hdle, WheelSect[index], PRM_OPLOAD, null, wheel.weight0 * Math.fround(1.2));	/* 1.2f */
	wheel.mass            = GfParmGetNum(hdle, WheelSect[index], PRM_MASS, null, 20.0);

	/* The float values of 0.8f, 1.6f and 0.1f: here the literal can become the stored value. */
	wheel.lfMin = MIN(Math.fround(0.8), wheel.lfMin);
	wheel.lfMax = MAX(Math.fround(1.6), wheel.lfMax);

	// Absolute pressure of cold tire.
	wheel.pressure        = pressure;
	wheel.currentPressure = pressure;

	RFactor = MIN(1.0, RFactor);
	RFactor = MAX(Math.fround(0.1), RFactor);
	EFactor = MIN(1.0, EFactor);

	patchLen = wheel.weight0 / (wheel.tirewidth * pressure);

	wheel.staticPos.z = -car.statGC.z;

	wheel.radius = rimdiam / 2.0 + wheel.tirewidth * tireratio;
	wheel.tireSpringRate = wheel.weight0 / (wheel.radius * (1.0 - Math.cos(Math.asin(patchLen / (2.0 * wheel.radius)))));
	wheel.relPos.x = wheel.staticPos.x = car.axle[index >> 1].xpos;
	wheel.relPos.y = wheel.staticPos.y;
	/* susp.spring.x0 is still 0 here: SimSuspConfig runs just below. Kept as in the original. */
	wheel.relPos.z = wheel.radius - wheel.susp.spring.x0;
	wheel.relPos.ax = wheel.relPos.ay = wheel.relPos.az = 0.0;
	wheel.steer = 0.0;

	/* components */
	SimSuspConfig(hdle, SuspSect[index], wheel.susp, wheel.weight0, x0);
	SimBrakeConfig(hdle, BrkSect[index], wheel.brake);

	carElt.info.wheel[index].rimRadius = rimdiam / 2.0;
	carElt.info.wheel[index].tireHeight = wheel.tirewidth * tireratio;
	carElt.info.wheel[index].tireWidth = wheel.tirewidth;
	carElt.info.wheel[index].brakeDiskRadius = wheel.brake.radius;
	carElt.info.wheel[index].wheelRadius = wheel.radius;

	wheel.mfC = 2.0 - Math.asin(RFactor) * 2.0 / PI;
	wheel.mfB = Ca / wheel.mfC;
	wheel.mfE = EFactor;

	wheel.lfK = Math.log((1.0 - wheel.lfMin) / (wheel.lfMax - wheel.lfMin));

	wheel.feedBack.I += wheel.I;
	wheel.feedBack.spinVel = 0.0;
	wheel.feedBack.Tq = 0.0;
	wheel.feedBack.brkTq = 0.0;
	wheel.rel_vel = 0.0;

	// Additional parameters for the tire wear model
	wheel.treadThinkness   = GfParmGetNum(hdle, WheelSect[index], PRM_TREADTHICKNESS, null, 0.005);	// default 5 [mm]
	const rimmass          = GfParmGetNum(hdle, WheelSect[index], PRM_RIMMASS, null, 7.0);			// default 7 [kg]
	wheel.hysteresisFactor = GfParmGetNum(hdle, WheelSect[index], PRM_HYSTERESIS, null, 1.0);		// default 1.0 [-]
	wheel.wearFactor       = GfParmGetNum(hdle, WheelSect[index], PRM_WEAR, null, 1.0);				// default 1.0 [-]
	wheel.idealTemperature = GfParmGetNum(hdle, WheelSect[index], PRM_IDEALTEMP, null, 95.0 + 273.15);	// default 95 C

	carElt.info.wheel[index].idealTemperature = wheel.idealTemperature;

	const rubberDensity = 930.0;	// Density of Rubber (NR) in [kg/m^3].
	wheel.treadMass = (2.0 * wheel.radius - wheel.treadThinkness) * PI * wheel.tirewidth * wheel.treadThinkness * rubberDensity;
	wheel.baseMass = wheel.mass - wheel.treadMass - rimmass;
	if (wheel.baseMass < 0.0) {
		wheel.baseMass = 3.0;
	}

	// Surface area for convection model
	const innerRadius = rimdiam / 2.0;
	const tireSideArea = PI * (wheel.radius * wheel.radius - innerRadius * innerRadius);
	wheel.tireConvectionSurface = 2.0 * (PI * wheel.tirewidth * wheel.radius + tireSideArea);

	// Mass of gas in the tire m=P*V/(R*T)
	const temperature = 273.15 + 20.0;				// Kelvin
	const volume = tireSideArea * wheel.tirewidth;	// meter*meter*meter
	const nitrogenR = 296.8;						// Joule/(kg*Kelvin), N2

	wheel.tireGasMass = (wheel.pressure * volume) / (nitrogenR * temperature);	// kg

	wheel.initialTemperature = temperature;
	wheel.currentTemperature = temperature;

	wheel.currentWear = 0.0;
	wheel.currentGraining = 0.0;
	wheel.currentGripFactor = 1.0;
}

export function SimWheelUpdateRide(car, index) {
	const wheel = car.wheel[index];
	let Zroad;

	// compute suspension travel
	Sim.ground.RtTrackGlobal2LocalD(car.trkPos.seg, wheel.worldPosX, wheel.worldPosY, wheel.trkPos, TR_LPOS_SEGMENT);
	Sim.ground.RtTrackSurfaceNormalL(wheel.trkPos, wheel.surfaceNormal);
	wheel.zRoad = Zroad = Sim.ground.RtTrackHeightL(wheel.trkPos);

	// Wheel susp.x is not the wheel movement, look at SimSuspCheckIn, it becomes there scaled with
	// susp->spring.bellcrank, so we invert this here.
	const prexwheel = wheel.susp.x / wheel.susp.spring.bellcrank;

	let new_susp_x = prexwheel - wheel.rel_vel * Sim.SimDeltaTime;
	const max_extend = (wheel.worldPosZ - Zroad) * wheel.surfaceNormal.z;
	wheel.rideHeight = max_extend;

	wheel.state &= ~SIM_WH_ONAIR;
	if (max_extend < new_susp_x) {
		new_susp_x = max_extend;
		wheel.rel_vel = 0.0;
	} else if (new_susp_x < wheel.susp.spring.packers) {
		new_susp_x = wheel.susp.spring.packers;
		wheel.rel_vel = 0.0;
	}

	if (new_susp_x < max_extend) {
		wheel.state |= SIM_WH_ONAIR;
	}

	const prex = wheel.susp.x;
	wheel.susp.x = new_susp_x;

	// verify the suspension travel, beware, wheel->susp.x will be scaled by SimSuspCheckIn
	SimSuspCheckIn(wheel.susp);
	wheel.susp.v = (prex - wheel.susp.x) / Sim.SimDeltaTime;

	// update wheel brake
	SimBrakeUpdate(car, wheel, wheel.brake);
}

export function SimWheelUpdateForce(car, index) {
	const wheel = car.wheel[index];
	const axleFz = wheel.axleFz;
	let vt, v, v2, wrl; // wheel related velocity
	let Fn, Ft;
	let waz;
	let CosA, SinA;
	let s, sa, sx, sy; // slip vector
	let stmp, F, Bx;
	let mu;
	let tmp;
	/* The on-air bit SimWheelUpdateRide just set is cleared here, so the on-air tests below
	   never fire. Kept as in the original. */
	wheel.state = 0;

	// VERTICAL STUFF CONSIDERING SMALL PITCH AND ROLL ANGLES
	// update suspension force
	SimSuspUpdate(wheel.susp);

	// check suspension state
	wheel.state |= wheel.susp.state;
	if ((wheel.state & SIM_SUSP_EXT) && wheel.rel_vel <= 0.0) {
		wheel.forces.z = wheel.rel_vel / Sim.SimDeltaTime * wheel.mass;
		wheel.rel_vel = 0.0;
	} else {
		wheel.forces.z = axleFz + wheel.susp.force;
		wheel.rel_vel -= Sim.SimDeltaTime * wheel.forces.z / wheel.mass;
	}

	// update wheel coord, center relative to GC
	wheel.relPos.z = -wheel.susp.x / wheel.susp.spring.bellcrank + wheel.radius;

	// Wheel contact with the ground can just push the car upwards, but not drag it towards the ground.
	let zforce = wheel.forces.z;
	if ((zforce < 0.0) || (wheel.state & SIM_WH_ONAIR)) {
		zforce = 0.0;
	}

	// HORIZONTAL FORCES
	waz = wheel.steer + wheel.staticPos.az;
	CosA = Math.cos(waz);
	SinA = Math.sin(waz);

	// tangent velocity.
	vt = wheel.bodyVel.x * CosA + wheel.bodyVel.y * SinA;
	v2 = wheel.bodyVel.x * wheel.bodyVel.x + wheel.bodyVel.y * wheel.bodyVel.y;
	v = Math.sqrt(v2);

	// slip angle
	if (v < 0.000001) {
		sa = 0.0;
	} else {
		sa = Math.atan2(wheel.bodyVel.y, wheel.bodyVel.x) - waz;
	}
	sa = NORM_PI_PI(sa);

	wrl = wheel.spinVel * wheel.radius;
	if ((wheel.state & SIM_WH_ONAIR) !== 0) {
		sx = sy = 0.0;
	} else if (v < 0.000001) {
		sx = wrl;
		sy = 0.0;
	} else {
		sx = (vt - wrl) / Math.abs(vt);
		sy = Math.sin(sa);
	}

	Ft = 0.0;
	Fn = 0.0;
	s = Math.sqrt(sx * sx + sy * sy);

	{
		// calculate _skid and _reaction for sound.
		if (v < 2.0) {
			car.carElt.priv.skid[index] = 0.0;
		} else {
			car.carElt.priv.skid[index] = MIN(1.0, (s * zforce * 0.0002));
		}
	}

	const casterCamber = Math.sin(wheel.staticPos.ay) * wheel.steer;
	let camberDelta;
	if (index % 2) {
		wheel.relPos.ax = -wheel.staticPos.ax - casterCamber;
		camberDelta = -casterCamber;
	} else {
		wheel.relPos.ax = wheel.staticPos.ax - casterCamber;
		camberDelta = casterCamber;
	}

	stmp = MIN(s, 1.5);

	// MAGIC FORMULA
	Bx = wheel.mfB * stmp;
	F = Math.sin(wheel.mfC * Math.atan(Bx * (1.0 - wheel.mfE) + wheel.mfE * Math.atan(Bx))) * (1.0 + stmp * simSkidFactor[car.carElt.info.skillLevel]);

	// load sensitivity
	mu = wheel.mu * (wheel.lfMin + (wheel.lfMax - wheel.lfMin) * Math.exp(wheel.lfK * zforce / wheel.opLoad));

	// Surface property blending if tire overlaps. The tire overlaps if its center is closer than half the width from the edge.
	let otherSurface = null;
	const halfTireWidth = wheel.tirewidth / 2.0;
	let otherSurfaceContribution = 0.0; // Contribution of the other surface, [0..1], effectively [0..0.5]

	if (wheel.trkPos.toLeft < halfTireWidth) {
		otherSurface = Sim.ground.RtTrackGetSideNeighbourSeg(car.trkPos.seg, wheel.trkPos.seg, TR_SIDE_LFT);
		otherSurfaceContribution = 1.0 / 2.0 - wheel.trkPos.toLeft / wheel.tirewidth;
	} else if (wheel.trkPos.toRight < halfTireWidth) {
		otherSurface = Sim.ground.RtTrackGetSideNeighbourSeg(car.trkPos.seg, wheel.trkPos.seg, TR_SIDE_RGT);
		otherSurfaceContribution = 1.0 / 2.0 - wheel.trkPos.toRight / wheel.tirewidth;
	}

	let surfaceFriction = wheel.trkPos.seg.surface.kFriction;
	let rollRes = wheel.trkPos.seg.surface.kRollRes;

	if (otherSurface !== null && otherSurfaceContribution > 0.0) {
		surfaceFriction = surfaceFriction * (1.0 - otherSurfaceContribution) + otherSurface.surface.kFriction * otherSurfaceContribution;
		rollRes = rollRes * (1.0 - otherSurfaceContribution) + otherSurface.surface.kRollRes * otherSurfaceContribution;
		car.carElt.priv.otherSurfaceContribution[index] = otherSurfaceContribution;
		car.carElt.priv.otherSurfaceSeg[index] = otherSurface;
	} else {
		car.carElt.priv.otherSurfaceContribution[index] = 0.0;
		car.carElt.priv.otherSurfaceSeg[index] = null;
	}

	F *= zforce * mu * surfaceFriction * (1.0 + 0.05 * Math.sin((-wheel.staticPos.ax + camberDelta) * 18.0));	/* coeff */
	F *= wheel.currentGripFactor;

	wheel.rollRes = zforce * rollRes;
	car.carElt.priv.wheel[index].rollRes = wheel.rollRes;

	if (s > 0.000001) {
		// wheel axis based
		Ft -= F * sx / s;
		Fn -= F * sy / s;
	}

	// RELAXATION2(Fn, wheel->preFn, 50.0f);
	tmp = Fn;
	Fn = wheel.preFn + 50.0 * (Fn - wheel.preFn) * 0.01;
	wheel.preFn = tmp;
	// RELAXATION2(Ft, wheel->preFt, 50.0f);
	tmp = Ft;
	Ft = wheel.preFt + 50.0 * (Ft - wheel.preFt) * 0.01;
	wheel.preFt = tmp;

	wheel.relPos.az = waz;

	wheel.forces.x = Ft * CosA - Fn * SinA;
	wheel.forces.y = Ft * SinA + Fn * CosA;
	// Ploughing drag of a loose surface (not TORCS's; LibreCorsa's surfaceDragN): its kPlough times the load, against the
	// wheel's movement over the ground, built up from a standstill to full by 20 m/s (so a crawling car can drive out), and
	// easing to 45 % of itself between 22 and 50 m/s as a fast tyre skims over the top.
	let plough = wheel.trkPos.seg.surface.kPlough || 0;
	if (otherSurface !== null && otherSurfaceContribution > 0.0) plough = plough * (1.0 - otherSurfaceContribution) + (otherSurface.surface.kPlough || 0) * otherSurfaceContribution;
	if (plough > 0 && zforce > 0 && v > 0.000001) {
		const x = MIN(1.0, v / 20.0), k = MIN(1.0, MAX(0.0, (v - 22.0) / 28.0)), skim = 1.0 - 0.55 * k * k * (3.0 - 2.0 * k);
		const D = plough * zforce * x * x * (3.0 - 2.0 * x) * skim;
		wheel.forces.x -= D * wheel.bodyVel.x / v;
		wheel.forces.y -= D * wheel.bodyVel.y / v;
	}
	wheel.spinTq = Ft * wheel.radius;
	wheel.sa = sa;
	wheel.sx = sx;

	wheel.tireZForce = zforce;
	wheel.tireSlip = stmp;

	wheel.feedBack.spinVel = wheel.spinVel;
	wheel.feedBack.Tq = wheel.spinTq;
	wheel.feedBack.brkTq = wheel.brake.Tq;

	car.carElt.priv.wheel[index].slipSide = sy * v;
	car.carElt.priv.wheel[index].slipAccel = sx * v;
	car.carElt.priv.reaction[index] = zforce;
}

export function SimWheelUpdateRotation(car) {
	let i;
	let wheel;
	let tmp;

	for (i = 0; i < 4; i++) {
		wheel = car.wheel[i];
		wheel.spinVel = wheel.in.spinVel;

		// RELAXATION2(wheel->spinVel, wheel->prespinVel, 50.0f);
		tmp = wheel.spinVel;
		wheel.spinVel = wheel.prespinVel + 50.0 * (wheel.spinVel - wheel.prespinVel) * 0.01;
		wheel.prespinVel = tmp;

		wheel.relPos.ay += wheel.spinVel * Sim.SimDeltaTime;
		wheel.relPos.ay = NORM_PI_PI(wheel.relPos.ay);
		car.carElt.priv.wheel[i].spinVel = wheel.spinVel;
	}
}

export function SimUpdateFreeWheels(car, axlenb) {
	let i;
	let wheel;
	let BrTq;		// brake torque
	let ndot;		// rotation acceleration
	let I;

	for (i = axlenb * 2; i < axlenb * 2 + 2; i++) {
		wheel = car.wheel[i];

		I = wheel.I + car.axle[axlenb].I / 2.0;

		ndot = Sim.SimDeltaTime * wheel.spinTq / I;
		wheel.spinVel -= ndot;

		BrTq = -SIGN(wheel.spinVel) * wheel.brake.Tq;
		ndot = Sim.SimDeltaTime * BrTq / I;

		if (Math.abs(ndot) > Math.abs(wheel.spinVel)) {
			ndot = -wheel.spinVel;
		}

		wheel.spinVel += ndot;
		wheel.in.spinVel = wheel.spinVel;
	}
}

export function SimWheelUpdateTire(car, index) {
	if (!(Sim.rulesTireFactor > 0.0) || car.carElt.info.skillLevel !== 3) {
		return;
	}

	const wheel = car.wheel[index];

	const normalForce = wheel.tireZForce;
	const slip = wheel.tireSlip;

	const wheelSpeed = Math.abs(wheel.spinVel * wheel.radius);
	const deltaTemperature = wheel.currentTemperature - car.localTemperature;

	// Factor for energy which is turned into heat (hysteresis); goes down with wear.
	const elasticity = (wheel.pressure - car.localPressure) / (wheel.currentPressure - car.localPressure);
	const hysteresis = (0.05 * (Math.sqrt(1.0 - wheel.currentWear)) * elasticity + 0.5 * slip) * wheel.hysteresisFactor;

	// Calculate energy input for the tire
	const energyGain = normalForce * wheelSpeed * Sim.SimDeltaTime * hysteresis;

	// Calculate energy loss of the tire (convection)
	const energyLoss = (5.9 + wheelSpeed * 3.7) * deltaTemperature * wheel.tireConvectionSurface * Sim.SimDeltaTime;

	const deltaEnergy = energyGain - energyLoss;

	// Heat capacity of rubber rises with temperature.
	const tireCelsius = wheel.currentTemperature - 273.15;
	const cpRubber = 2009.0 - 1.962 * tireCelsius + 3.077 * tireCelsius * tireCelsius / 100.0;

	// Base mass (constant) plus the mass of the tread (wears down).
	const actualRubberMass = wheel.treadMass * (1.0 - wheel.currentWear) + wheel.baseMass;

	// Calculate actual heat capacity
	const cvNitrogen = 1041.0 - 296.8;	// cv = cp - R, [J/(kg*Kelvin)]
	const heatCapacity = cpRubber * actualRubberMass + cvNitrogen * wheel.tireGasMass;

	// Energy transfer into the tire
	wheel.currentTemperature += deltaEnergy / heatCapacity;
	wheel.currentPressure = wheel.currentTemperature / wheel.initialTemperature * wheel.pressure;

	// Wear
	const deltaWear = (wheel.currentPressure - car.localPressure) * slip * wheelSpeed * Sim.SimDeltaTime * normalForce * wheel.wearFactor * 0.00000000000009;

	wheel.currentWear += deltaWear * Sim.rulesTireFactor;
	if (wheel.currentWear > 1.0) wheel.currentWear = 1.0;

	// Graining
	const grainTemperature = (wheel.idealTemperature - wheel.initialTemperature) * 3.0 / 4.0 + wheel.initialTemperature;
	let deltaGraining = (grainTemperature - wheel.currentTemperature) * deltaWear;
	if (deltaGraining > 0.0) {
		deltaGraining *= wheel.currentWear;
	}

	wheel.currentGraining += deltaGraining;
	if (wheel.currentGraining > 1.0) {
		wheel.currentGraining = 1.0;
	} else if (wheel.currentGraining < 0.0) {
		wheel.currentGraining = 0.0;
	}

	const di = (wheel.currentTemperature - wheel.idealTemperature) / (wheel.idealTemperature - wheel.initialTemperature);
	wheel.currentGripFactor = ((1.0 - (MIN((di * di), 1.0))) / 4.0 + 3.0 / 4.0) * (1.0 - wheel.currentGraining / 10.0);
}

export function SimWheelResetWear(car, index) {
	const wheel = car.wheel[index];

	wheel.currentPressure = wheel.pressure;
	wheel.currentTemperature = car.localTemperature;
	wheel.currentWear = 0.0;
	wheel.currentGraining = 0.0;
	wheel.currentGripFactor = 1.0;
}
