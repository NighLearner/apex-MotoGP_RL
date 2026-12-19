// The tCar members compared by lockstep.mjs. Each path reads the same in C++ (after "car->")
// and in JavaScript (after "car."), except "ctrl." which is a pointer in C++.

const P6 = ['x', 'y', 'z', 'ax', 'ay', 'az'];
const dyn = (n) => ['pos', 'vel', 'acc'].flatMap((k) => P6.map((c) => `${n}.${k}.${c}`));
const each = (n, prefix, list) => Array.from({ length: n }, (_, i) => list.map((p) => `${prefix}[${i}].${p}`)).flat();

// Everything that changes during a run and is read again in a later step (plus a few outputs).
export const STATE = [
	...dyn('DynGC'), ...dyn('DynGCg'),
	'worldPosX', 'worldPosY', 'publishedPosX', 'publishedPosY',
	'fuel', 'speed', 'airSpeed2', 'dammage', 'collision',
	'aero.drag', 'aero.lift[0]', 'aero.lift[1]',
	...each(2, 'wing', ['forces.x', 'forces.z']),
	'steer.steer',
	...each(2, 'axle', ['thirdSusp.x', 'thirdSusp.v', 'thirdSusp.force']),
	'transmission.gearbox.gear', 'transmission.clutch.state', 'transmission.clutch.timeToRelease',
	'transmission.clutch.transferValue', 'transmission.curOverallRatio', 'transmission.curI',
	'transmission.differential[1].in.Tq', 'transmission.differential[1].in.I',
	'engine.rads', 'engine.Tq', 'engine.pressure',
	'ctrl.accelCmd',
	...each(4, 'corner', ['pos.ax', 'pos.ay', 'pos.az', 'vel.x', 'vel.y', 'vel.z']),
	...each(4, 'wheel', [
		'susp.x', 'susp.v', 'susp.force', 'susp.state',
		'brake.pressure', 'brake.Tq', 'brake.temp',
		'forces.x', 'forces.y', 'forces.z', 'rollRes', 'rideHeight', 'zRoad',
		'worldPosX', 'worldPosY', 'worldPosZ', 'bodyVel.x', 'bodyVel.y',
		'spinTq', 'spinVel', 'prespinVel', 'state', 'axleFz',
		'relPos.z', 'relPos.ax', 'relPos.ay', 'relPos.az', 'sa', 'sx', 'steer', 'rel_vel',
		'in.spinVel', 'in.Tq', 'in.I', 'feedBack.spinVel', 'feedBack.Tq', 'feedBack.brkTq', 'feedBack.I',
		'preFn', 'preFt', 'tireSlip', 'tireZForce',
		'currentPressure', 'currentTemperature', 'currentWear', 'currentGraining', 'currentGripFactor'
	])
];

// Set once by SimConfig.
export const CONFIG = [
	'dimension.x', 'dimension.y', 'dimension.z', 'mass', 'Minv', 'tank',
	'statGC.x', 'statGC.y', 'statGC.z', 'Iinv.x', 'Iinv.y', 'Iinv.z', 'wheelbase', 'wheeltrack',
	...each(4, 'corner', ['pos.x', 'pos.y', 'pos.z']),
	...each(2, 'axle', ['xpos', 'arbSuspSpringK', 'I',
		'thirdSusp.spring.K', 'thirdSusp.spring.F0', 'thirdSusp.spring.x0', 'thirdSusp.spring.xMax',
		'thirdSusp.spring.bellcrank', 'thirdSusp.spring.packers',
		'thirdSusp.damper.bump.C1', 'thirdSusp.damper.bump.C2', 'thirdSusp.damper.bump.v1', 'thirdSusp.damper.bump.b2',
		'thirdSusp.damper.rebound.C1', 'thirdSusp.damper.rebound.C2', 'thirdSusp.damper.rebound.v1', 'thirdSusp.damper.rebound.b2']),
	...each(4, 'wheel', [
		'susp.spring.K', 'susp.spring.F0', 'susp.spring.x0', 'susp.spring.xMax', 'susp.spring.bellcrank', 'susp.spring.packers',
		'susp.damper.bump.C1', 'susp.damper.bump.C2', 'susp.damper.bump.v1', 'susp.damper.bump.b2',
		'susp.damper.rebound.C1', 'susp.damper.rebound.C2', 'susp.damper.rebound.v1', 'susp.damper.rebound.b2',
		'brake.coeff', 'brake.I', 'brake.radius',
		'staticPos.x', 'staticPos.y', 'staticPos.z', 'staticPos.ax', 'staticPos.ay', 'staticPos.az',
		'relPos.x', 'relPos.y', 'rollCenter', 'weight0', 'tireSpringRate', 'radius', 'mu', 'I',
		'mfC', 'mfB', 'mfE', 'lfMax', 'lfMin', 'lfK', 'opLoad', 'mass', 'pressure', 'tirewidth',
		'treadMass', 'baseMass', 'treadThinkness', 'tireGasMass', 'tireConvectionSurface',
		'initialTemperature', 'hysteresisFactor', 'wearFactor', 'idealTemperature'
	]),
	'steer.steerLock', 'steer.maxSpeed',
	'brkSyst.rep', 'brkSyst.coeff', 'brkSyst.repCmdMaxClicks', 'brkSyst.repCmdClickValue',
	'aero.SCx2', 'aero.Clift[0]', 'aero.Clift[1]', 'aero.Cd',
	...each(2, 'wing', ['Kx', 'Kz', 'angle', 'staticPos.x', 'staticPos.z']),
	'transmission.gearbox.gearMin', 'transmission.gearbox.gearMax', 'transmission.clutch.releaseTime', 'transmission.type',
	...Array.from({ length: 10 }, (_, i) => [`transmission.overallRatio[${i}]`, `transmission.driveI[${i}]`,
		`transmission.freeI[${i}]`, `transmission.gearEff[${i}]`]).flat(),
	...['type', 'ratio', 'I', 'efficiency', 'dTqMin', 'dTqMax', 'dSlipMax', 'lockInputTq', 'lockBrakeInputTq', 'viscosity', 'feedBack.I']
		.map((p) => `transmission.differential[1].${p}`),
	'engine.revsLimiter', 'engine.revsMax', 'engine.tickover', 'engine.I', 'engine.fuelcons', 'engine.brakeCoeff',
	'engine.curve.maxTq', 'engine.curve.maxPw', 'engine.curve.rpmMaxPw', 'engine.curve.TqAtMaxPw', 'engine.curve.nbPts',
	...Array.from({ length: 21 }, (_, i) => [`engine.curve.data[${i}].rads`, `engine.curve.data[${i}].a`, `engine.curve.data[${i}].b`]).flat()
];
