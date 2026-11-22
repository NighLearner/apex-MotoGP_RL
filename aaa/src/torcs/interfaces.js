/***************************************************************************

    file                 : car.h, track.h, raceman.h
    created              : Sun Jan 30 12:00:15 CET 2000
    copyright            : (C) 2000-2017 by Eric Espie, Bernhard Wymann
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
/* Constants, parameter names and struct layouts of src/interfaces (car.h, track.h, raceman.h).
   Structs are plain objects with the C member names and nesting; a "new..." function stands
   for a zeroed (calloc/memset) struct. The C shortcut macros (_pos_X, _gear, ...) are not kept:
   use the full path (car.pub.DynGC.pos.x, car.priv.gear). */

/* ---- car.h ---- */

export const FRNT_RGT = 0;
export const FRNT_LFT = 1;
export const REAR_RGT = 2;
export const REAR_LFT = 3;
export const FRNT = 0;
export const REAR = 1;
export const RIGHT = 0;
export const LEFT = 1;

export const RM_DRV_HUMAN = 1;
export const RM_DRV_ROBOT = 2;

export const RM_CAR_STATE_FINISH = 0x00000100;
export const RM_CAR_STATE_PIT = 0x00000001;
export const RM_CAR_STATE_DNF = 0x00000002;
export const RM_CAR_STATE_PULLUP = 0x00000004;
export const RM_CAR_STATE_PULLSIDE = 0x00000008;
export const RM_CAR_STATE_PULLDN = 0x00000010;
export const RM_CAR_STATE_OUT = RM_CAR_STATE_DNF | RM_CAR_STATE_FINISH;
export const RM_CAR_STATE_NO_SIMU = 0x000000FF;
export const RM_CAR_STATE_BROKEN = 0x00000200;
export const RM_CAR_STATE_OUTOFGAS = 0x00000400;
export const RM_CAR_STATE_ELIMINATED = 0x00000800;
export const RM_CAR_STATE_SIMU_NO_MOVE = 0x00010000;

export const MAX_GEARS = 10;

export const RM_CMD_NONE = 0;
export const RM_CMD_PIT_ASKED = 1;
export const RM_LIGHT_HEAD1 = 0x00000001;
export const RM_LIGHT_HEAD2 = 0x00000002;

export const SEM_COLLISION = 0x01;
export const SEM_COLLISION_XYSCENE = 0x02;
export const SEM_COLLISION_CAR = 0x04;
export const SEM_COLLISION_Z = 0x08;
export const SEM_COLLISION_Z_CRASH = 0x10;

export const SECT_CAR = "Car";
export const SECT_FRNTWING = "Front Wing";
export const SECT_FRNTAXLE = "Front Axle";
export const SECT_FRNTARB = "Front Anti-Roll Bar";
export const SECT_FRNTRGTWHEEL = "Front Right Wheel";
export const SECT_FRNTLFTWHEEL = "Front Left Wheel";
export const SECT_FRNTRGTSUSP = "Front Right Suspension";
export const SECT_FRNTLFTSUSP = "Front Left Suspension";
export const SECT_FRNTRGTBRAKE = "Front Right Brake";
export const SECT_FRNTLFTBRAKE = "Front Left Brake";
export const SECT_FRNTDIFFERENTIAL = "Front Differential";
export const SECT_REARWING = "Rear Wing";
export const SECT_REARAXLE = "Rear Axle";
export const SECT_REARARB = "Rear Anti-Roll Bar";
export const SECT_REARRGTWHEEL = "Rear Right Wheel";
export const SECT_REARLFTWHEEL = "Rear Left Wheel";
export const SECT_REARRGTSUSP = "Rear Right Suspension";
export const SECT_REARLFTSUSP = "Rear Left Suspension";
export const SECT_REARRGTBRAKE = "Rear Right Brake";
export const SECT_REARLFTBRAKE = "Rear Left Brake";
export const SECT_REARDIFFERENTIAL = "Rear Differential";
export const SECT_CENTRALDIFFERENTIAL = "Central Differential";
export const SECT_STEER = "Steer";
export const SECT_BRKSYST = "Brake System";
export const SECT_AERODYNAMICS = "Aerodynamics";
export const SECT_ENGINE = "Engine";
export const SECT_CLUTCH = "Clutch";
export const SECT_DRIVETRAIN = "Drivetrain";
export const SECT_GEARBOX = "Gearbox";
export const SECT_DRIVER = "Driver";
export const SECT_BONNET = "Bonnet";

export const PRM_CATEGORY = "category";
export const PRM_LEN = "body length";
export const PRM_WIDTH = "body width";
export const PRM_OVERALLLEN = "overall length";
export const PRM_OVERALLWIDTH = "overall width";
export const PRM_HEIGHT = "body height";
export const PRM_MASS = "mass";
export const PRM_FRWEIGHTREP = "front-rear weight repartition";
export const PRM_FRLWEIGHTREP = "front right-left weight repartition";
export const PRM_RRLWEIGHTREP = "rear right-left weight repartition";
export const PRM_GCHEIGHT = "GC height";
export const PRM_TANK = "fuel tank";
export const PRM_FUEL = "initial fuel";
export const PRM_CENTR = "mass repartition coefficient";
export const PRM_INERTIA = "inertia";
export const PRM_EFFICIENCY = "efficiency";
export const PRM_TYPE = "type";
export const PRM_MU = "mu";
export const PRM_RIMDIAM = "rim diameter";
export const PRM_TIREWIDTH = "tire width";
export const PRM_TIRERATIO = "tire height-width ratio";
export const PRM_RIDEHEIGHT = "ride height";
export const PRM_TOE = "toe";
export const PRM_CAMBER = "camber";
export const PRM_CASTER = "caster";
export const PRM_CA = "stiffness";
export const PRM_RFACTOR = "dynamic friction";
export const PRM_EFACTOR = "elasticity factor";
export const PRM_PRESSURE = "pressure";
export const PRM_LOADFMAX = "load factor max";
export const PRM_LOADFMIN = "load factor min";
export const PRM_OPLOAD = "operating load";
export const PRM_TREADTHICKNESS = "tread thickness";
export const PRM_RIMMASS = "rim mass";
export const PRM_HYSTERESIS = "hysteresis";
export const PRM_IDEALTEMP = "ideal temperature";
export const PRM_WEAR = "wear";
export const PRM_SPR = "spring";
export const PRM_SUSPCOURSE = "suspension course";
export const PRM_BELLCRANK = "bellcrank";
export const PRM_PACKERS = "packers";
export const PRM_SLOWBUMP = "slow bump";
export const PRM_SLOWREBOUND = "slow rebound";
export const PRM_FASTBUMP = "fast bump";
export const PRM_FASTREBOUND = "fast rebound";
export const PRM_BUMPTHRESHOLD = "fast bump threshold";
export const PRM_REBOUNDTHRESHOLD = "fast rebound threshold";
export const PRM_XPOS = "xpos";
export const PRM_YPOS = "ypos";
export const PRM_ZPOS = "zpos";
export const PRM_STEERLOCK = "steer lock";
export const PRM_STEERSPD = "max steer speed";
export const PRM_BRKDIAM = "disk diameter";
export const PRM_BRKAREA = "piston area";
export const PRM_BRKREP = "front-rear brake repartition";
export const PRM_BRKPRESS = "max pressure";
export const PRM_BRKREPCMD_MAXCLICKS = "brake repartition max clicks";
export const PRM_BRKREPCMD_CLICKVALUE = "brake repartition offset per click";
export const PRM_CX = "Cx";
export const PRM_FCL = "front Clift";
export const PRM_RCL = "rear Clift";
export const PRM_FRNTAREA = "front area";
export const PRM_WINGAREA = "area";
export const PRM_WINGANGLE = "angle";
export const PRM_REVSLIM = "revs limiter";
export const PRM_REVSMAX = "revs maxi";
export const PRM_TICKOVER = "tickover";
export const PRM_RPM = "rpm";
export const PRM_TQ = "Tq";
export const ARR_DATAPTS = "data points";
export const PRM_FUELCONS = "fuel cons factor";
export const PRM_ENGBRKCOEFF = "brake coefficient";
export const PRM_RATIO = "ratio";
export const ARR_GEARS = "gears";
export const PRM_SHIFTTIME = "shift time";
export const PRM_ROLLCENTER = "roll center height";
export const PRM_MIN_TQ_BIAS = "min torque bias";
export const PRM_MAX_TQ_BIAS = "max torque bias";
export const PRM_MAX_SLIP_BIAS = "max slip bias";
export const PRM_LOCKING_TQ = "locking input torque";
export const PRM_LOCKINGBRAKE_TQ = "locking brake input torque";
export const PRM_VISCOSITY_FACTOR = "viscosity factor";

export const VAL_DIFF_NONE = "NONE";
export const VAL_DIFF_SPOOL = "SPOOL";
export const VAL_DIFF_FREE = "FREE";
export const VAL_DIFF_LIMITED_SLIP = "LIMITED SLIP";
export const VAL_DIFF_VISCOUS_COUPLER = "VISCOUS COUPLER";
export const VAL_TRANS_RWD = "RWD";
export const VAL_TRANS_FWD = "FWD";
export const VAL_TRANS_4WD = "4WD";

/* ---- track.h ---- */

export const TR_RGT = 1;
export const TR_LFT = 2;
export const TR_STR = 3;
export const TR_SIDE_LFT = 1;
export const TR_SIDE_RGT = 0;
export const TR_TORIGHT = 0;
export const TR_TOMIDDLE = 1;
export const TR_TOLEFT = 2;
export const TR_LPOS_MAIN = 0;
export const TR_LPOS_SEGMENT = 1;
export const TR_LPOS_TRACK = 2;

/* ---- raceman.h ---- */

export const RCM_MAX_DT_SIMU = 0.002;
export const RM_RACE_RUNNING = 0x00000001;
export const RM_RACE_FINISHING = 0x00000002;
export const RM_RACE_ENDED = 0x00000004;
export const RM_RACE_STARTING = 0x00000008;
export const RM_RACE_PRESTART = 0x00000010;
export const RM_RACE_PAUSED = 0x40000000;

/* ---- structs ---- */

export function newT3Dd() { return { x: 0, y: 0, z: 0 }; }
export function newPosd() { return { x: 0, y: 0, z: 0, ax: 0, ay: 0, az: 0 }; }
export function newDynPt() { return { pos: newPosd(), vel: newPosd(), acc: newPosd() }; }
export function newTrkLocPos() { return { seg: null, type: 0, toStart: 0, toRight: 0, toMiddle: 0, toLeft: 0 }; }

export function copyT3Dd(dst, src) { dst.x = src.x; dst.y = src.y; dst.z = src.z; }
export function copyPosd(dst, src) {
	dst.x = src.x; dst.y = src.y; dst.z = src.z;
	dst.ax = src.ax; dst.ay = src.ay; dst.az = src.az;
}
export function copyDynPt(dst, src) {
	copyPosd(dst.pos, src.pos);
	copyPosd(dst.vel, src.vel);
	copyPosd(dst.acc, src.acc);
}
export function copyTrkLocPos(dst, src) {
	dst.seg = src.seg; dst.type = src.type;
	dst.toStart = src.toStart; dst.toRight = src.toRight;
	dst.toMiddle = src.toMiddle; dst.toLeft = src.toLeft;
}

function newWheelSpec() {
	return { rimRadius: 0, tireHeight: 0, tireWidth: 0, brakeDiskRadius: 0, wheelRadius: 0, idealTemperature: 0 };
}

function newWheelState() {
	return {
		relPos: newPosd(), spinVel: 0, brakeTemp: 0, state: 0, seg: null, rollRes: 0,
		slipSide: 0, slipAccel: 0, Fx: 0, Fy: 0, Fz: 0,
		currentPressure: 0, currentTemperature: 0, currentWear: 0, currentGraining: 0
	};
}

function newPitSetupValue() { return { value: 0, min: 0, max: 0 }; }
function arr(n, f) { const a = []; for (let i = 0; i < n; i++) a.push(f()); return a; }

/* tCarElt, zeroed. */
export function newCarElt() {
	return {
		index: 0,
		info: {
			name: "", teamname: "", carName: "", category: "",
			raceNumber: 0, startRank: 0, driverType: 0, skillLevel: 0,
			iconColor: [0, 0, 0],
			dimension: newT3Dd(), drvPos: newT3Dd(), bonnetPos: newT3Dd(),
			tank: 0, steerLock: 0, statGC: newT3Dd(),
			wheel: arr(4, newWheelSpec),
			visualAttr: { exhaustNb: 0, exhaustPos: [newT3Dd(), newT3Dd()], exhaustPower: 0 }
		},
		pub: {
			DynGC: newDynPt(), DynGCg: newDynPt(), speed: 0,
			posMat: [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
			trkPos: newTrkLocPos(), state: 0,
			corner: arr(4, newPosd)
		},
		race: {
			bestLapTime: 0, commitBestLapTime: false, deltaBestLapTime: 0, curLapTime: 0,
			lastLapTime: 0, curTime: 0, topSpeed: 0, currentMinSpeedForLap: 0, laps: 0,
			nbPitStops: 0, remainingLaps: 0, pos: 0, timeBehindLeader: 0, lapsBehindLeader: 0,
			timeBehindPrev: 0, timeBeforeNext: 0, distRaced: 0, distFromStartLine: 0,
			scheduledEventTime: 0, pit: null, event: 0, penaltyList: [], penaltyTime: 0
		},
		priv: {
			paramsHandle: null, carHandle: null, driverIndex: 0, modName: "",
			wheel: arr(4, newWheelState), corner: arr(4, newPosd),
			gear: 0, fuel: 0, enginerpm: 0, enginerpmRedLine: 0, enginerpmMax: 0,
			enginerpmMaxTq: 0, enginerpmMaxPw: 0, engineMaxTq: 0, engineMaxPw: 0,
			gearRatio: new Array(MAX_GEARS).fill(0), gearNb: 0, gearOffset: 0,
			skid: [0, 0, 0, 0], reaction: [0, 0, 0, 0],
			collision: 0, simcollision: 0, smoke: 0,
			normal: newT3Dd(), collpos: newT3Dd(), dammage: 0, debug: 0,
			collision_state: { collision_count: 0, pos: [0, 0, 0], force: [0, 0, 0] },
			localPressure: 0, repCmdMaxClicks: 0, brakeRepartitionCmd: 0,
			otherSurfaceContribution: [0, 0, 0, 0], otherSurfaceSeg: [null, null, null, null]
		},
		ctrl: {
			steer: 0, accelCmd: 0, brakeCmd: 0, clutchCmd: 0, gear: 0, raceCmd: 0,
			msg: ["", "", "", ""], msgColor: [0, 0, 0, 0], lightCmd: 0, brakeRepartitionCmd: 0
		},
		pitcmd: {
			fuel: 0, repair: 0, stopType: 0,
			setup: {
				steerLock: newPitSetupValue(),
				wheelcamber: arr(4, newPitSetupValue), wheeltoe: arr(4, newPitSetupValue),
				wheelrideheight: arr(4, newPitSetupValue), wheelcaster: arr(4, newPitSetupValue),
				brakePressure: newPitSetupValue(), brakeRepartition: newPitSetupValue(),
				suspspring: arr(4, newPitSetupValue), susppackers: arr(4, newPitSetupValue),
				suspslowbump: arr(4, newPitSetupValue), suspslowrebound: arr(4, newPitSetupValue),
				suspfastbump: arr(4, newPitSetupValue), suspfastrebound: arr(4, newPitSetupValue),
				suspbumpthreshold: arr(4, newPitSetupValue), suspreboundthreshold: arr(4, newPitSetupValue),
				arbspring: arr(2, newPitSetupValue),
				thirdspring: arr(2, newPitSetupValue), thirdbump: arr(2, newPitSetupValue),
				thirdrebound: arr(2, newPitSetupValue), thirdX0: arr(2, newPitSetupValue),
				gearsratio: arr(MAX_GEARS - 2, newPitSetupValue),
				wingangle: arr(2, newPitSetupValue),
				diffratio: arr(3, newPitSetupValue), diffmintqbias: arr(3, newPitSetupValue),
				diffmaxtqbias: arr(3, newPitSetupValue), diffslipbias: arr(3, newPitSetupValue),
				difflockinginputtq: arr(3, newPitSetupValue), difflockinginputbraketq: arr(3, newPitSetupValue),
				diffType: [0, 0, 0]
			},
			tireChange: 0
		},
		robot: null,
		next: null,
		posX: 0,
		posY: 0
	};
}

/* tSituation, zeroed. */
export function newSituation() {
	return {
		raceInfo: { ncars: 0, totLaps: 0, state: 0, type: 0, maxDammage: 0, fps: 0 },
		deltaTime: 0,
		currentTime: 0,
		nbPlayers: 0,
		cars: [],
		driveDeltaTime: [0, 0, 0]
	};
}
