/***************************************************************************

    file                 : human.cpp
    created              : Sat Mar 18 23:16:38 CET 2000
    copyright            : (C) 2000-2026 by Eric Espié, Bernhard Wymann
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

/* Ported to JavaScript from TORCS human driver (commit ff5c1aa). */
/* human.cpp plus the parts of pref.cpp, preferences.xml and control.cpp it relies on. */

import { MIN, MAX, SIGN, NORM_PI_PI } from './tgf.js';

const GFCTRL_TYPE_NOT_AFFECTED = 0;
const GFCTRL_TYPE_JOY_AXIS = 1;
const GFCTRL_TYPE_JOY_BUT = 2;
const GFCTRL_TYPE_KEYBOARD = 3;
const GFCTRL_TYPE_MOUSE_BUT = 4;
const GFCTRL_TYPE_MOUSE_AXIS = 5;
const GFCTRL_TYPE_SKEYBOARD = 6;

const CMD_UP_SHFT = 0;
const CMD_DN_SHFT = 1;
const CMD_ASR = 2;
const CMD_ABS = 3;
const CMD_GEAR_R = 4;
const CMD_GEAR_N = 5;
const CMD_GEAR_1 = 6;
const CMD_GEAR_2 = 7;
const CMD_GEAR_6 = 11;
const CMD_THROTTLE = 12;
const CMD_BRAKE = 13;
const CMD_LEFTSTEER = 14;
const CMD_RIGHTSTEER = 15;
const CMD_CLUTCH = 17;
const CMD_SPDLIM = 18;
const CMD_BRAKE_TOFRONT = 19;
const CMD_BRAKE_TOREAR = 20;

const DRWD = 0;
const DFWD = 1;
const D4WD = 2;

const FRNT_RGT = 0;
const FRNT_LFT = 1;
const REAR_RGT = 2;
const REAR_LFT = 3;

const TR_RGT = 1;
const TR_LFT = 2;
const TR_STR = 3;
const TR_ZS = 0;

/*
 * pref.cpp CmdControlRef. `ref` is the name GfctrlGetNameByRef gives for the
 * table's default type and index. `key` and `axis` are the fields of the
 * `input` object that stand for the device state of the command.
 */
const CmdControlRef = [
	{ name: 'up shift', ref: 'BTN1-0', key: 'gearUp' },
	{ name: 'down shift', ref: 'BTN2-0', key: 'gearDown' },
	{ name: 'ASR cmd', ref: 'BTN3-0', key: 'asrCmd' },
	{ name: 'ABS cmd', ref: 'BTN4-0', key: 'absCmd' },
	{ name: 'reverse gear', ref: '', key: 'reverse' },
	{ name: 'neutral gear', ref: '', key: 'neutral' },
	{ name: '1st gear', ref: '', key: 'gear1' },
	{ name: '2nd gear', ref: '', key: 'gear2' },
	{ name: '3rd gear', ref: '', key: 'gear3' },
	{ name: '4th gear', ref: '', key: 'gear4' },
	{ name: '5th gear', ref: '', key: 'gear5' },
	{ name: '6th gear', ref: '', key: 'gear6' },
	{ name: 'throttle', ref: 'AXIS1-0', key: 'accel', axis: 'accelAxis',
		minName: 'throttle min', min: 0.0, maxName: 'throttle max', max: 1.0,
		sensName: 'throttle sensitivity', sens: 1.0, powName: 'throttle power', pow: 2.0 },
	{ name: 'brake', ref: 'AXIS1-0', key: 'brake', axis: 'brakeAxis',
		minName: 'brake min', min: 0.0, maxName: 'brake max', max: 1.0,
		sensName: 'brake sensitivity', sens: 1.0, powName: 'brake power', pow: 2.0 },
	{ name: 'left steer', ref: 'AXIS0-0', key: 'left', axis: 'steer',
		minName: 'left steer min', min: 0.0, maxName: 'left steer max', max: 1.0,
		sensName: 'steer sensitivity', sens: 2.0, powName: 'left steer power', pow: 1.0,
		spdSensName: 'steer speed sensitivity', spdSens: 0.0, deadZoneName: 'steer dead zone', deadZone: 0.0 },
	{ name: 'right steer', ref: 'AXIS0-0', key: 'right', axis: 'steer',
		minName: 'right steer min', min: 0.0, maxName: 'right steer max', max: 1.0,
		sensName: 'steer sensitivity', sens: 2.0, powName: 'right steer power', pow: 1.0,
		spdSensName: 'steer speed sensitivity', spdSens: 0.0, deadZoneName: 'steer dead zone', deadZone: 0.0 },
	{ name: 'Light1 cmd', ref: '' },
	{ name: 'clutch', ref: 'AXIS1-0', key: 'clutch', axis: 'clutchAxis',
		minName: 'clutch min', min: 0.0, maxName: 'clutch max', max: 1.0,
		sensName: 'clutch sensitivity', sens: 1.0, powName: 'clutch power', pow: 2.0 },
	{ name: 'Speed Limiter', ref: '', key: 'speedLimiter' },
	{ name: 'brake bias +', ref: '', key: 'brakeToFront' },
	{ name: 'brake bias -', ref: '', key: 'brakeToRear' }
];

const nbCmdControl = CmdControlRef.length;

/*
 * preferences.xml, section "mouse": the default section for every control that
 * is not a joystick axis, so it holds the keyboard defaults. Attributes with an
 * empty value are left out (GfParmGetStr treats empty as missing). "steer dead
 * zone" is 4 % in the file, which GfParmGetNum returns as 0.04.
 */
const MOUSE_SECTION = {
	'ASR cmd': 'z',
	'ABS cmd': 'a',
	'release gear button goes neutral': 'yes',
	'sequential shifter allow neutral': 'no',
	'steer sensitivity': 0.8,
	'steer speed sensitivity': 0.7,
	'steer dead zone': 0.04,
	'left steer': 'Left Arrow',
	'left steer min': 0,
	'left steer max': 300,
	'left steer power': 0.0034,
	'right steer': 'Right Arrow',
	'right steer min': 0,
	'right steer max': 300,
	'right steer power': 0.0034,
	'throttle': 'Up Arrow',
	'throttle min': 0,
	'throttle max': 1,
	'throttle sensitivity': 1.0,
	'throttle power': 1.0,
	'brake': 'Down Arrow',
	'brake min': 0,
	'brake max': 1,
	'brake sensitivity': 1.0,
	'brake power': 1,
	'clutch': '-',
	'clutch min': 0,
	'clutch max': 1,
	'clutch sensitivity': 1.0,
	'clutch power': 1
};

/*
 * Section "joystick": the default section for joystick axes. NOT the stock
 * values. The stock min/max (1.0 / -1.1) are placeholders that TORCS's
 * joystick calibration replaces, and saving the control menu also stores
 * power 1.0 and the menu's steer numbers (taken from the "mouse" section) for
 * the player. These are the values such a player ends up with for axes that
 * rest at 0 and reach -1 (left), +1 (right) or 1 (pedals). See NOTES-human.md.
 */
const JOYSTICK_SECTION = {
	'release gear button goes neutral': 'no',
	'steer sensitivity': 0.8,
	'steer speed sensitivity': 0.7,
	'steer dead zone': 0.04,
	'left steer min': -1,
	'left steer max': 0,
	'left steer power': 1.0,
	'right steer min': 0,
	'right steer max': 1,
	'right steer power': 1.0,
	'throttle min': 0,
	'throttle max': 1,
	'throttle sensitivity': 1.0,
	'throttle power': 1.0,
	'brake min': 0,
	'brake max': 1,
	'brake sensitivity': 1.0,
	'brake power': 1.0,
	'clutch min': 0,
	'clutch max': 1,
	'clutch sensitivity': 1.0,
	'clutch power': 1.0
};

/* Section "Preferences/Drivers/1". */
const DRIVER_SECTION = {
	'transmission': 'auto',
	'ABS on': 'yes',
	'ASR on': 'yes'
};

const HM_VAL_AUTO = 'auto';
const Yn = ['yes', 'no'];

const GfSKey = ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12',
	'Left Arrow', 'Up Arrow', 'Right Arrow', 'Down Arrow', 'Page Up', 'Page Down', 'Home', 'End', 'Insert'];

function GfParmGetStr(section, key, deflt)
{
	let value = section[key];
	if (value === true) value = Yn[0];
	if (value === false) value = Yn[1];
	if (typeof value !== 'string' || !value.length) {
		return deflt;
	}
	return value;
}

function GfParmGetNum(section, key, deflt)
{
	const value = section[key];
	return typeof value === 'number' ? value : deflt;
}

/* control.cpp GfctrlGetRefByName, type only: the device state comes from the `input` object. */
function GfctrlGetRefByName(name)
{
	if (!name || !name.length) {
		return GFCTRL_TYPE_NOT_AFFECTED;
	}
	if (/^BTN([1-9]|[12][0-9]|3[0-2])-[0-7]$/.test(name)) {
		return GFCTRL_TYPE_JOY_BUT;
	}
	if (/^AXIS([0-9]|1[0-5])-[0-7]$/.test(name)) {
		return GFCTRL_TYPE_JOY_AXIS;
	}
	if (/^MOUSE_(LEFT|MIDDLE|RIGHT)_BTN$/.test(name)) {
		return GFCTRL_TYPE_MOUSE_BUT;
	}
	if (/^MOUSE_(LEFT|RIGHT|UP|DOWN)$/.test(name)) {
		return GFCTRL_TYPE_MOUSE_AXIS;
	}
	if (GfSKey.includes(name)) {
		return GFCTRL_TYPE_SKEYBOARD;
	}
	return GFCTRL_TYPE_KEYBOARD;
}

/* The numeric part of pref.cpp HmReadPrefs for one command, read as control type `type`. */
function readCmdControl(ref, type, sections, drv)
{
	const cmd = {
		type,
		min: ref.min || 0.0,
		minVal: 0.0,
		max: ref.max || 0.0,
		sens: ref.sens || 0.0,
		pow: ref.pow || 0.0,
		spdSens: ref.spdSens || 0.0,
		deadZone: ref.deadZone || 0.0
	};
	const def = type === GFCTRL_TYPE_JOY_AXIS ? sections.joystick : sections.mouse;

	if (ref.minName) {
		cmd.min = GfParmGetNum(def, ref.minName, cmd.min);
		cmd.min = cmd.minVal = GfParmGetNum(drv, ref.minName, cmd.min);
	}
	if (ref.maxName) {
		cmd.max = GfParmGetNum(def, ref.maxName, cmd.max);
		cmd.max = GfParmGetNum(drv, ref.maxName, cmd.max);
	}
	if (ref.sensName) {
		cmd.sens = GfParmGetNum(def, ref.sensName, cmd.sens);
		cmd.sens = GfParmGetNum(drv, ref.sensName, cmd.sens);
		cmd.sens = 1.0 / cmd.sens;
	}
	if (ref.powName) {
		cmd.pow = GfParmGetNum(def, ref.powName, cmd.pow);
		cmd.pow = GfParmGetNum(drv, ref.powName, cmd.pow);
	}
	if (ref.spdSensName) {
		cmd.spdSens = GfParmGetNum(def, ref.spdSensName, cmd.spdSens);
		cmd.spdSens = GfParmGetNum(drv, ref.spdSensName, cmd.spdSens);
		cmd.spdSens = cmd.spdSens / 100.0;
	}
	if (ref.deadZoneName) {
		cmd.deadZone = GfParmGetNum(def, ref.deadZoneName, cmd.deadZone);
		cmd.deadZone = GfParmGetNum(drv, ref.deadZoneName, cmd.deadZone);
	}
	if (cmd.min > cmd.max) {
		const tmp = cmd.min;
		cmd.min = cmd.max;
		cmd.max = tmp;
	}
	cmd.deadZone = (cmd.max - cmd.min) * cmd.deadZone;
	return cmd;
}

/*
 * prefs: the player's section of preferences.xml as a flat object keyed by the
 * original attribute names ('transmission', 'ABS on', 'steer sensitivity',
 * 'up shift', ...), plus optional `mouse` and `joystick` objects that replace
 * values of those two sections.
 */
export function createHuman(prefs = {})
{
	const sections = {
		mouse: { ...MOUSE_SECTION, ...prefs.mouse },
		joystick: { ...JOYSTICK_SECTION, ...prefs.joystick }
	};
	const drv = { ...DRIVER_SECTION, ...prefs };
	delete drv.mouse;
	delete drv.joystick;

	/* tHumanContext, human.h (calloc'ed, then ABS and AntiSlip set in InitFuncPt). */
	const HCtx = {
		AutoReverseEngaged: 0,
		clutchtime: 0.0,
		ABS: 1.0,
		AntiSlip: 1.0,
		prevLeftSteer: 0.0,
		prevRightSteer: 0.0,
		paccel: 0.0,
		pbrake: 0.0,
		manual: 0,
		Transmission: 0,
		ParamAsr: 0,
		ParamAbs: 0,
		RelButNeutral: 0,
		SeqShftAllowNeutral: 0,
		AutoReverse: 0,
		drivetrain: DRWD,
		autoClutch: 0,
		CmdControl: null
	};

	/* cmdAxis[i]: command i read as a joystick axis, used when `input` carries its analog value. */
	const cmdAxis = [];

	/* File-level statics of human.cpp. */
	let speedLimiter = 0;
	let Vtarget = 0.0;
	const keyInfo = [];
	const joyInfo = [];
	let simuTime = 0.0;

	for (let i = 0; i < nbCmdControl; i++) {
		keyInfo.push({ state: 0, edgeDn: 0, edgeUp: 0 });
		joyInfo.push({ oldb: 0, edgeup: 0, edgedn: 0, levelup: 0 });
	}

	HmReadPrefs();

	function HmReadPrefs()
	{
		let prm;

		const cmdCtrl = HCtx.CmdControl = [];

		prm = GfParmGetStr(drv, 'transmission', HM_VAL_AUTO);
		if (prm === HM_VAL_AUTO) {
			HCtx.Transmission = 0;
		} else {
			HCtx.Transmission = 1;
		}

		/* The default of every yes/no setting is Yn[<zeroed context field>], which is "yes". */
		prm = GfParmGetStr(drv, 'ABS on', Yn[HCtx.ParamAbs]);
		HCtx.ParamAbs = prm === Yn[0] ? 1 : 0;

		prm = GfParmGetStr(drv, 'ASR on', Yn[HCtx.ParamAsr]);
		HCtx.ParamAsr = prm === Yn[0] ? 1 : 0;

		for (let cmd = 0; cmd < nbCmdControl; cmd++) {
			const ref = CmdControlRef[cmd];
			prm = ref.ref;
			prm = GfParmGetStr(sections.mouse, ref.name, prm);
			prm = GfParmGetStr(drv, ref.name, prm);
			const type = GfctrlGetRefByName(prm);
			if (type === GFCTRL_TYPE_MOUSE_BUT || type === GFCTRL_TYPE_MOUSE_AXIS) {
				throw new Error(`human: mouse controls are not ported (${ref.name} -> ${prm})`);
			}
			if (type === GFCTRL_TYPE_NOT_AFFECTED) {
				cmdCtrl[cmd] = { type };
				continue;
			}
			cmdCtrl[cmd] = readCmdControl(ref, type, sections, drv);
			if (ref.axis) {
				cmdAxis[cmd] = type === GFCTRL_TYPE_JOY_AXIS ? cmdCtrl[cmd]
					: readCmdControl(ref, GFCTRL_TYPE_JOY_AXIS, sections, drv);
			}
		}

		let gearPrefSection = sections.mouse;

		for (let cmd = CMD_GEAR_R; cmd <= CMD_GEAR_6; cmd++) {
			if (cmdCtrl[cmd].type === GFCTRL_TYPE_JOY_BUT) {
				gearPrefSection = sections.joystick;
				break;
			}
		}

		prm = GfParmGetStr(gearPrefSection, 'release gear button goes neutral', Yn[HCtx.RelButNeutral]);
		prm = GfParmGetStr(drv, 'release gear button goes neutral', prm);
		HCtx.RelButNeutral = prm === Yn[0] ? 1 : 0;

		prm = GfParmGetStr(sections.mouse, 'sequential shifter allow neutral', Yn[HCtx.SeqShftAllowNeutral]);
		prm = GfParmGetStr(drv, 'sequential shifter allow neutral', prm);
		HCtx.SeqShftAllowNeutral = prm === Yn[0] ? 1 : 0;

		prm = GfParmGetStr(drv, 'auto reverse', Yn[HCtx.AutoReverse]);
		HCtx.AutoReverse = prm === Yn[0] ? 1 : 0;
	}

	/* initTrack: only the pit speed limit the speed limiter aims for. */
	function initTrack(track)
	{
		Vtarget = track.pits.speedLimit;
	}

	/*
	 * traintype: the car file's Drivetrain/type string
	 * (GfParmGetStr(car->_carHandle, SECT_DRIVETRAIN, PRM_TYPE, VAL_TRANS_RWD)).
	 */
	function newRace(car, traintype = 'RWD')
	{
		for (let i = 0; i < nbCmdControl; i++) {
			keyInfo[i].state = keyInfo[i].edgeDn = keyInfo[i].edgeUp = 0;
		}
		simuTime = 0.0;

		if (traintype === 'RWD') {
			HCtx.drivetrain = DRWD;
		} else if (traintype === 'FWD') {
			HCtx.drivetrain = DFWD;
		} else if (traintype === '4WD') {
			HCtx.drivetrain = D4WD;
		}

		const cmd = HCtx.CmdControl;
		if (cmd[CMD_CLUTCH].type !== GFCTRL_TYPE_JOY_AXIS) {
			HCtx.autoClutch = 1;
		} else {
			HCtx.autoClutch = 0;
		}
	}

	/* updateKeys and the button part of GfctrlJoyGetCurrent, per command instead of per key code. */
	function updateKeys(input)
	{
		const cmd = HCtx.CmdControl;

		for (let i = 0; i < nbCmdControl; i++) {
			const down = input[CmdControlRef[i].key] ? 1 : 0;

			if (cmd[i].type === GFCTRL_TYPE_KEYBOARD || cmd[i].type === GFCTRL_TYPE_SKEYBOARD) {
				const k = keyInfo[i];
				if (down) {
					k.edgeDn = k.state === 0 ? 1 : 0;
				} else {
					k.edgeUp = k.state === 1 ? 1 : 0;
				}
				k.state = down;
			}

			if (cmd[i].type === GFCTRL_TYPE_JOY_BUT) {
				const j = joyInfo[i];
				j.edgeup = down && !j.oldb ? 1 : 0;
				j.edgedn = !down && j.oldb ? 1 : 0;
				j.levelup = down;
				j.oldb = down;
			}
		}
	}

	/* A key's edgeUp is its release; a joystick button's edgeup is its press. */
	function edgeUp(i)
	{
		const type = HCtx.CmdControl[i].type;
		return (type === GFCTRL_TYPE_JOY_BUT && joyInfo[i].edgeup) ||
			((type === GFCTRL_TYPE_KEYBOARD || type === GFCTRL_TYPE_SKEYBOARD) && keyInfo[i].edgeUp);
	}

	function edgeDn(i)
	{
		const type = HCtx.CmdControl[i].type;
		return (type === GFCTRL_TYPE_JOY_BUT && joyInfo[i].edgedn) ||
			((type === GFCTRL_TYPE_KEYBOARD || type === GFCTRL_TYPE_SKEYBOARD) && keyInfo[i].edgeDn);
	}

	function level(i, type)
	{
		return type === GFCTRL_TYPE_JOY_BUT ? joyInfo[i].levelup : keyInfo[i].state;
	}

	function isOnOff(type)
	{
		return type === GFCTRL_TYPE_JOY_BUT || type === GFCTRL_TYPE_KEYBOARD || type === GFCTRL_TYPE_SKEYBOARD;
	}

	function common_drive(car, input, deltaTime, currentTime)
	{
		let slip;
		let ax0;
		let brake;
		let clutch;
		let throttle;
		let leftSteer;
		let rightSteer;
		const bound = HCtx.CmdControl;

		/* The original fixes each control's type at start-up; here an analog value in `input` selects the axis handling for that call. */
		const cmd = [];
		for (let i = 0; i < nbCmdControl; i++) {
			cmd[i] = typeof input[CmdControlRef[i].axis] === 'number' ? cmdAxis[i] : bound[i];
		}
		const ax = (i) => {
			const v = input[CmdControlRef[i].axis];
			return typeof v === 'number' ? v : 0.0;
		};

		car.ctrl.steer = 0;
		car.ctrl.accelCmd = 0;
		car.ctrl.brakeCmd = 0;
		car.ctrl.clutchCmd = 0;
		car.ctrl.gear = 0;
		car.ctrl.raceCmd = 0;
		car.ctrl.lightCmd = 0;

		updateKeys(input);

		car.ctrl.brakeRepartitionCmd = car.priv.brakeRepartitionCmd;

		if (edgeUp(CMD_BRAKE_TOFRONT)) {
			if (car.priv.brakeRepartitionCmd < car.priv.repCmdMaxClicks) {
				car.ctrl.brakeRepartitionCmd = car.priv.brakeRepartitionCmd + 1;
			}
		}

		if (edgeUp(CMD_BRAKE_TOREAR)) {
			if (car.priv.brakeRepartitionCmd > -car.priv.repCmdMaxClicks) {
				car.ctrl.brakeRepartitionCmd = car.priv.brakeRepartitionCmd - 1;
			}
		}

		if (edgeUp(CMD_ABS)) {
			HCtx.ParamAbs = 1 - HCtx.ParamAbs;
		}

		if (edgeUp(CMD_ASR)) {
			HCtx.ParamAsr = 1 - HCtx.ParamAsr;
		}

		if (isOnOff(bound[CMD_SPDLIM].type) && level(CMD_SPDLIM, bound[CMD_SPDLIM].type) === 1) {
			speedLimiter = 1;
		} else {
			speedLimiter = 0;
		}

		switch (cmd[CMD_LEFTSTEER].type) {
			case GFCTRL_TYPE_JOY_AXIS:
				ax0 = ax(CMD_LEFTSTEER) + cmd[CMD_LEFTSTEER].deadZone;
				if (ax0 > cmd[CMD_LEFTSTEER].max) {
					ax0 = cmd[CMD_LEFTSTEER].max;
				} else if (ax0 < cmd[CMD_LEFTSTEER].min) {
					ax0 = cmd[CMD_LEFTSTEER].min;
				}

				ax0 = (ax0 - cmd[CMD_LEFTSTEER].max) / (cmd[CMD_LEFTSTEER].max - cmd[CMD_LEFTSTEER].min);
				leftSteer = -SIGN(ax0) * cmd[CMD_LEFTSTEER].pow * Math.pow(Math.abs(ax0), cmd[CMD_LEFTSTEER].sens) / (1.0 + cmd[CMD_LEFTSTEER].spdSens * car.pub.speed);
				break;
			case GFCTRL_TYPE_KEYBOARD:
			case GFCTRL_TYPE_SKEYBOARD:
			case GFCTRL_TYPE_JOY_BUT:
				ax0 = level(CMD_LEFTSTEER, cmd[CMD_LEFTSTEER].type);
				if (ax0 === 0) {
					HCtx.prevLeftSteer = leftSteer = 0;
				} else {
					ax0 = 2 * ax0 - 1;
					leftSteer = HCtx.prevLeftSteer + ax0 * cmd[CMD_LEFTSTEER].sens * deltaTime / (1.0 + cmd[CMD_LEFTSTEER].spdSens * car.pub.speed / 10.0);
					if (leftSteer > 1.0) leftSteer = 1.0;
					if (leftSteer < 0.0) leftSteer = 0.0;
					HCtx.prevLeftSteer = leftSteer;
				}
				break;
			default:
				leftSteer = 0;
				break;
		}

		switch (cmd[CMD_RIGHTSTEER].type) {
			case GFCTRL_TYPE_JOY_AXIS:
				ax0 = ax(CMD_RIGHTSTEER) - cmd[CMD_RIGHTSTEER].deadZone;
				if (ax0 > cmd[CMD_RIGHTSTEER].max) {
					ax0 = cmd[CMD_RIGHTSTEER].max;
				} else if (ax0 < cmd[CMD_RIGHTSTEER].min) {
					ax0 = cmd[CMD_RIGHTSTEER].min;
				}

				ax0 = (ax0 - cmd[CMD_RIGHTSTEER].min) / (cmd[CMD_RIGHTSTEER].max - cmd[CMD_RIGHTSTEER].min);
				rightSteer = -SIGN(ax0) * cmd[CMD_RIGHTSTEER].pow * Math.pow(Math.abs(ax0), cmd[CMD_RIGHTSTEER].sens) / (1.0 + cmd[CMD_RIGHTSTEER].spdSens * car.pub.speed);
				break;
			case GFCTRL_TYPE_KEYBOARD:
			case GFCTRL_TYPE_SKEYBOARD:
			case GFCTRL_TYPE_JOY_BUT:
				ax0 = level(CMD_RIGHTSTEER, cmd[CMD_RIGHTSTEER].type);
				if (ax0 === 0) {
					HCtx.prevRightSteer = rightSteer = 0;
				} else {
					ax0 = 2 * ax0 - 1;
					rightSteer = HCtx.prevRightSteer - ax0 * cmd[CMD_RIGHTSTEER].sens * deltaTime / (1.0 + cmd[CMD_RIGHTSTEER].spdSens * car.pub.speed / 10.0);
					if (rightSteer > 0.0) rightSteer = 0.0;
					if (rightSteer < -1.0) rightSteer = -1.0;
					HCtx.prevRightSteer = rightSteer;
				}
				break;
			default:
				rightSteer = 0;
				break;
		}

		car.ctrl.steer = leftSteer + rightSteer;

		switch (cmd[CMD_BRAKE].type) {
			case GFCTRL_TYPE_JOY_AXIS:
				brake = ax(CMD_BRAKE);
				if (brake > cmd[CMD_BRAKE].max) {
					brake = cmd[CMD_BRAKE].max;
				} else if (brake < cmd[CMD_BRAKE].min) {
					brake = cmd[CMD_BRAKE].min;
				}
				car.ctrl.brakeCmd = Math.abs(cmd[CMD_BRAKE].pow *
					Math.pow(Math.abs((brake - cmd[CMD_BRAKE].minVal) /
						(cmd[CMD_BRAKE].max - cmd[CMD_BRAKE].min)),
					cmd[CMD_BRAKE].sens));
				break;
			case GFCTRL_TYPE_JOY_BUT:
			case GFCTRL_TYPE_KEYBOARD:
			case GFCTRL_TYPE_SKEYBOARD:
				car.ctrl.brakeCmd = level(CMD_BRAKE, cmd[CMD_BRAKE].type);
				break;
			default:
				car.ctrl.brakeCmd = 0;
				break;
		}

		switch (cmd[CMD_CLUTCH].type) {
			case GFCTRL_TYPE_JOY_AXIS:
				clutch = ax(CMD_CLUTCH);
				if (clutch > cmd[CMD_CLUTCH].max) {
					clutch = cmd[CMD_CLUTCH].max;
				} else if (clutch < cmd[CMD_CLUTCH].min) {
					clutch = cmd[CMD_CLUTCH].min;
				}
				car.ctrl.clutchCmd = Math.abs(cmd[CMD_CLUTCH].pow *
					Math.pow(Math.abs((clutch - cmd[CMD_CLUTCH].minVal) /
						(cmd[CMD_CLUTCH].max - cmd[CMD_CLUTCH].min)),
					cmd[CMD_CLUTCH].sens));
				break;
			case GFCTRL_TYPE_JOY_BUT:
			case GFCTRL_TYPE_KEYBOARD:
			case GFCTRL_TYPE_SKEYBOARD:
				car.ctrl.clutchCmd = level(CMD_CLUTCH, cmd[CMD_CLUTCH].type);
				break;
			default:
				car.ctrl.clutchCmd = 0;
				break;
		}

		if (car.ctrl.clutchCmd !== 0.0)
			HCtx.autoClutch = 0;

		switch (cmd[CMD_THROTTLE].type) {
			case GFCTRL_TYPE_JOY_AXIS:
				throttle = ax(CMD_THROTTLE);
				if (throttle > cmd[CMD_THROTTLE].max) {
					throttle = cmd[CMD_THROTTLE].max;
				} else if (throttle < cmd[CMD_THROTTLE].min) {
					throttle = cmd[CMD_THROTTLE].min;
				}
				car.ctrl.accelCmd = Math.abs(cmd[CMD_THROTTLE].pow *
					Math.pow(Math.abs((throttle - cmd[CMD_THROTTLE].minVal) /
						(cmd[CMD_THROTTLE].max - cmd[CMD_THROTTLE].min)),
					cmd[CMD_THROTTLE].sens));
				break;
			case GFCTRL_TYPE_JOY_BUT:
			case GFCTRL_TYPE_KEYBOARD:
			case GFCTRL_TYPE_SKEYBOARD:
				car.ctrl.accelCmd = level(CMD_THROTTLE, cmd[CMD_THROTTLE].type);
				break;
			default:
				car.ctrl.accelCmd = 0;
				break;
		}

		if (currentTime > 1.0) {
			const inc_rate = 10.0 * deltaTime;

			if (isOnOff(cmd[CMD_BRAKE].type)) {
				const d_brake = car.ctrl.brakeCmd - HCtx.pbrake;
				if (Math.abs(d_brake) > inc_rate && car.ctrl.brakeCmd > HCtx.pbrake) {
					car.ctrl.brakeCmd = MIN(car.ctrl.brakeCmd, HCtx.pbrake + inc_rate * d_brake / Math.abs(d_brake));
				}
				HCtx.pbrake = car.ctrl.brakeCmd;
			}

			if (isOnOff(cmd[CMD_THROTTLE].type)) {
				const d_accel = car.ctrl.accelCmd - HCtx.paccel;
				if (Math.abs(d_accel) > inc_rate && car.ctrl.accelCmd > HCtx.paccel) {
					car.ctrl.accelCmd = MIN(car.ctrl.accelCmd, HCtx.paccel + inc_rate * d_accel / Math.abs(d_accel));
				}
				HCtx.paccel = car.ctrl.accelCmd;
			}
		}

		if (HCtx.AutoReverseEngaged) {
			brake = car.ctrl.brakeCmd;
			car.ctrl.brakeCmd = car.ctrl.accelCmd;
			car.ctrl.accelCmd = brake;
		}

		if (HCtx.ParamAbs) {
			if (Math.abs(car.pub.DynGC.vel.x) > 10.0) {
				const skidAng = NORM_PI_PI(Math.atan2(car.pub.DynGCg.vel.y, car.pub.DynGCg.vel.x) - car.pub.DynGC.pos.az);

				if (car.pub.DynGC.vel.x > 5 && Math.abs(skidAng) > 0.2)
					car.ctrl.brakeCmd = MIN(car.ctrl.brakeCmd, 0.10 + 0.70 * Math.cos(skidAng));

				if (Math.abs(car.ctrl.steer) > 0.1) {
					const decel = ((Math.abs(car.ctrl.steer) - 0.1) * (1.0 + Math.abs(car.ctrl.steer)) * 0.6);
					car.ctrl.brakeCmd = MIN(car.ctrl.brakeCmd, MAX(0.35, 1.0 - decel));
				}

				const abs_slip = 2.5;
				const abs_range = 5.0;

				slip = 0;
				for (let i = 0; i < 4; i++) {
					slip += car.priv.wheel[i].spinVel * car.info.wheel[i].wheelRadius;
				}
				slip = car.pub.DynGC.vel.x - slip / 4.0;

				if (slip > abs_slip)
					car.ctrl.brakeCmd = car.ctrl.brakeCmd - MIN(car.ctrl.brakeCmd * 0.8, (slip - abs_slip) / abs_range);
			}
		}

		if (HCtx.ParamAsr) {
			/* RtTrackSideTgAngleL(&(car->_trkPos)) */
			const p = car.pub.trkPos;
			let trackangle = 0;
			switch (p.seg.type) {
				case TR_STR:
					trackangle = p.seg.angle[TR_ZS];
					break;
				case TR_RGT:
					trackangle = p.seg.angle[TR_ZS] - p.toStart;
					break;
				case TR_LFT:
					trackangle = p.seg.angle[TR_ZS] + p.toStart;
					break;
			}
			const angle = NORM_PI_PI(trackangle - car.pub.DynGC.pos.az);

			let maxaccel = 0.0;
			if (p.seg.type === TR_STR)
				maxaccel = MIN(car.ctrl.accelCmd, 0.2);
			else if (p.seg.type === TR_LFT && angle < 0.0)
				maxaccel = MIN(car.ctrl.accelCmd, MIN(0.6, -angle));
			else if (p.seg.type === TR_RGT && angle > 0.0)
				maxaccel = MIN(car.ctrl.accelCmd, MIN(0.6, angle));

			const origaccel = car.ctrl.accelCmd;
			const skidAng = NORM_PI_PI(Math.atan2(car.pub.DynGCg.vel.y, car.pub.DynGCg.vel.x) - car.pub.DynGC.pos.az);

			if (car.pub.DynGC.vel.x > 5 && Math.abs(skidAng) > 0.2) {
				car.ctrl.accelCmd = MIN(car.ctrl.accelCmd, 0.15 + 0.70 * Math.cos(skidAng));
				car.ctrl.accelCmd = MAX(car.ctrl.accelCmd, maxaccel);
			}

			if (Math.abs(car.ctrl.steer) > 0.1) {
				const decel = ((Math.abs(car.ctrl.steer) - 0.1) * (1.0 + Math.abs(car.ctrl.steer)) * 0.8);
				car.ctrl.accelCmd = MIN(car.ctrl.accelCmd, MAX(0.35, 1.0 - decel));
			}

			let drivespeed = 0.0;
			switch (HCtx.drivetrain) {
				case D4WD:
					drivespeed = ((car.priv.wheel[FRNT_RGT].spinVel + car.priv.wheel[FRNT_LFT].spinVel) *
						car.info.wheel[FRNT_LFT].wheelRadius +
						(car.priv.wheel[REAR_RGT].spinVel + car.priv.wheel[REAR_LFT].spinVel) *
						car.info.wheel[REAR_LFT].wheelRadius) / 4.0;
					break;
				case DFWD:
					drivespeed = (car.priv.wheel[FRNT_RGT].spinVel + car.priv.wheel[FRNT_LFT].spinVel) *
						car.info.wheel[FRNT_LFT].wheelRadius / 2.0;
					break;
				default:
					drivespeed = (car.priv.wheel[REAR_RGT].spinVel + car.priv.wheel[REAR_LFT].spinVel) *
						car.info.wheel[REAR_LFT].wheelRadius / 2.0;
					break;
			}

			const slip = drivespeed - Math.abs(car.pub.DynGC.vel.x);
			if (slip > 2.0)
				car.ctrl.accelCmd = MIN(car.ctrl.accelCmd, origaccel - MIN(origaccel - 0.1, ((slip - 2.0) / 10.0)));
		}

		if (speedLimiter) {
			let Dv;
			if (Vtarget !== 0) {
				Dv = Vtarget - car.pub.DynGC.vel.x;
				if (Dv > 0.0) {
					car.ctrl.accelCmd = MIN(car.ctrl.accelCmd, Math.abs(Dv / 6.0));
				} else {
					car.ctrl.brakeCmd = MAX(car.ctrl.brakeCmd, Math.abs(Dv / 5.0));
					car.ctrl.accelCmd = 0;
				}
			}
		}
	}

	function getAutoClutch(gear, newgear, car, deltaTime)
	{
		if (newgear !== 0 && newgear < car.priv.gearNb) {
			if (newgear !== gear) {
				HCtx.clutchtime = 0.332 - (newgear / 65.0);
			}

			if (HCtx.clutchtime > 0.0)
				HCtx.clutchtime -= deltaTime;
			return 2.0 * HCtx.clutchtime;
		}

		return 0.0;
	}

	function drive_mt(car, input, deltaTime, currentTime)
	{
		common_drive(car, input, deltaTime, currentTime);
		car.ctrl.gear = car.priv.gear;
		/* manual shift sequential */
		if (edgeUp(CMD_UP_SHFT)) {
			car.ctrl.gear++;
		}

		if (edgeUp(CMD_DN_SHFT)) {
			if (HCtx.SeqShftAllowNeutral || (car.ctrl.gear > 1)) {
				car.ctrl.gear--;
			}
		}

		/* manual shift direct */
		if (HCtx.RelButNeutral) {
			for (let i = CMD_GEAR_R; i <= CMD_GEAR_6; i++) {
				if (edgeDn(i)) {
					car.ctrl.gear = 0;
				}
			}
		}

		for (let i = CMD_GEAR_R; i <= CMD_GEAR_6; i++) {
			if (edgeUp(i)) {
				car.ctrl.gear = i - CMD_GEAR_N;
			}
		}

		if (HCtx.autoClutch && car.ctrl.clutchCmd === 0.0)
			car.ctrl.clutchCmd = getAutoClutch(car.priv.gear, car.ctrl.gear, car, deltaTime);
	}

	function drive_at(car, input, deltaTime, currentTime)
	{
		let gear;

		common_drive(car, input, deltaTime, currentTime);

		/* shift */
		gear = car.priv.gear;

		if (gear > 0) {
			/* return to auto-shift */
			HCtx.manual = 0;
		}
		gear += car.priv.gearOffset;
		car.ctrl.gear = car.priv.gear;

		if (!HCtx.AutoReverse) {
			/* manual shift */
			if (edgeUp(CMD_UP_SHFT)) {
				car.ctrl.gear++;
				HCtx.manual = 1;
			}

			if (edgeUp(CMD_DN_SHFT)) {
				car.ctrl.gear--;
				HCtx.manual = 1;
			}

			/* manual shift direct */
			if (HCtx.RelButNeutral) {
				for (let i = CMD_GEAR_R; i < CMD_GEAR_2; i++) {
					if (edgeDn(i)) {
						car.ctrl.gear = 0;
						/* return to auto-shift */
						HCtx.manual = 0;
					}
				}
			}

			for (let i = CMD_GEAR_R; i < CMD_GEAR_2; i++) {
				if (edgeUp(i)) {
					car.ctrl.gear = i - CMD_GEAR_N;
					HCtx.manual = 1;
				}
			}
		}

		/* auto shift */
		if (!HCtx.manual && !HCtx.AutoReverseEngaged) {
			const omega = car.priv.enginerpmRedLine * car.info.wheel[2].wheelRadius * 0.95;
			let shiftThld = 10000.0;
			if (car.priv.gearRatio[gear] !== 0) {
				shiftThld = omega / car.priv.gearRatio[gear];
			}

			if (car.pub.speed > shiftThld) {
				car.ctrl.gear++;
			} else if (car.ctrl.gear > 1) {
				if (car.pub.speed < (omega / car.priv.gearRatio[gear - 1] - 4.0)) {
					car.ctrl.gear--;
				}
			}

			if (car.ctrl.gear <= 0) {
				car.ctrl.gear++;
			}
		}

		if (HCtx.AutoReverse) {
			/* Automatic Reverse Gear Mode */
			if (!HCtx.AutoReverseEngaged) {
				if ((car.ctrl.brakeCmd > car.ctrl.accelCmd) && (car.pub.DynGC.vel.x < 1.0)) {
					HCtx.AutoReverseEngaged = 1;
					car.ctrl.gear = CMD_GEAR_R - CMD_GEAR_N;
				}
			} else {
				/* currently in autoreverse mode */
				if ((car.ctrl.brakeCmd > car.ctrl.accelCmd) && (car.pub.DynGC.vel.x > -1.0) && (car.pub.DynGC.vel.x < 1.0)) {
					HCtx.AutoReverseEngaged = 0;
					car.ctrl.gear = CMD_GEAR_1 - CMD_GEAR_N;
				} else {
					car.ctrl.gear = CMD_GEAR_R - CMD_GEAR_N;
				}
			}
		}

		if (HCtx.autoClutch && car.ctrl.clutchCmd === 0.0)
			car.ctrl.clutchCmd = getAutoClutch(car.priv.gear, car.ctrl.gear, car, deltaTime);
	}

	/*
	 * deltaTime: s->driveDeltaTime[RM_DRV_HUMAN], the time since the previous call.
	 * currentTime: s->currentTime. If left out, the deltaTime values since newRace are summed.
	 */
	function drive(car, input, deltaTime, currentTime)
	{
		simuTime += deltaTime;
		if (currentTime === undefined) {
			currentTime = simuTime;
		}
		if (HCtx.Transmission === 0) {
			drive_at(car, input, deltaTime, currentTime);
		} else {
			drive_mt(car, input, deltaTime, currentTime);
		}
	}

	/*
	 * Not in TORCS, where "steer sensitivity" is read once from preferences.xml:
	 * the game's settings screen changes it while driving. keys multiplies how
	 * fast a held key turns the wheel (1 = the stock 0.8 s from centre to full
	 * lock). stick is the power the stick's travel is raised to (stock 1.25;
	 * lower turns more for a small push; full stick is full lock at any value).
	 */
	function setSteerSens(keys, stick)
	{
		for (const i of [CMD_LEFTSTEER, CMD_RIGHTSTEER]) {
			const k = HCtx.CmdControl[i], a = cmdAxis[i];
			if (k !== a) {
				if (k.sens0 === undefined) k.sens0 = k.sens;
				k.sens = k.sens0 * keys;
			}
			a.sens = stick;
		}
	}

	return { initTrack, newRace, drive, setSteerSens, HCtx };
}
