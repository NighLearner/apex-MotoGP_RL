/***************************************************************************
                 params.cpp -- configuration parameters management
                             -------------------
    created              : Fri Aug 13 22:27:57 CEST 1999
    copyright            : (C) 1999-2014 by Eric Espie, Bernhard Wymann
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
/* The read side of src/libs/tgf/params.cpp: parse a parameter XML text and answer
   GfParmGetNum / GfParmGetStr / GfParmGetEltNb. Works in node and in the browser (own small
   XML reader, no DOMParser).

   Numbers are tdble (float) in the original: the value is parsed to a float and every unit
   factor is applied in float. This module keeps that (Math.fround) so that it returns exactly
   the values the C++ returns. It is the only place where float rounding is reproduced. */

import { G } from './tgf.js';

const f = Math.fround;

const P_NUM = 0;
const P_STR = 1;

/* evalUnit: multiply (flg = 0) or divide dest by the factor of one unit name. */
function evalUnit(unit, dest, flg) {
	let coeff = 1.0;

	if (unit === "m") return dest;
	if (unit === "kg") return dest;
	if (unit === "s") return dest;
	if (unit === "rad") return dest;
	if (unit === "Pa") return dest;

	if ((unit === "feet") || (unit === "ft")) {
		coeff = f(0.304801);
	} else if (unit === "deg") {
		coeff = f(Math.PI / 180.0);
	} else if ((unit === "h") || (unit === "hour") || (unit === "hours")) {
		coeff = 3600.0;
	} else if ((unit === "day") || (unit === "days")) {
		coeff = 24 * 3600.0;
	} else if (unit === "km") {
		coeff = 1000.0;
	} else if (unit === "mm") {
		coeff = f(0.001);
	} else if (unit === "cm") {
		coeff = f(0.01);
	} else if ((unit === "in") || (unit === "inch") || (unit === "inches")) {
		coeff = f(0.0254);
	} else if ((unit === "lbs") || (unit === "lb")) {
		coeff = f(0.45359237);
	} else if (unit === "lbf") {
		coeff = f(f(0.45359237) * G);
	} else if ((unit === "slug") || (unit === "slugs")) {
		coeff = f(14.59484546);
	} else if (unit === "kPa") {
		coeff = 1000.0;
	} else if (unit === "MPa") {
		coeff = 1000000.0;
	} else if ((unit === "PSI") || (unit === "psi")) {
		coeff = f(6894.76);
	} else if ((unit === "rpm") || (unit === "RPM")) {
		coeff = f(0.104719755);
	} else if ((unit === "percent") || (unit === "%")) {
		coeff = f(0.01);
	} else if ((unit === "mph") || (unit === "MPH")) {
		coeff = f(0.44704);
	}

	if (flg) {
		return f(dest / coeff);
	}
	return f(dest * coeff);
}

function convertUnit(unit, val, inv) {
	let dest = val;

	if ((unit === null) || (unit === undefined) || (unit.length === 0)) return dest;

	const afterSlash = inv ? 0 : 1;
	let buf = "";

	for (let i = 0; i < unit.length; i++) {
		const c = unit[i];
		switch (c) {
			case '.':
				dest = evalUnit(buf, dest, inv);
				buf = "";
				break;
			case '/':
				dest = evalUnit(buf, dest, inv);
				buf = "";
				inv = afterSlash;
				break;
			case '2':
				dest = evalUnit(buf, dest, inv);
				dest = evalUnit(buf, dest, inv);
				buf = "";
				break;
			default:
				buf += c;
				break;
		}
	}

	dest = evalUnit(buf, dest, inv);
	return dest;
}

/* "lbf/in", "N.m", "kg.m/s2"...: after the first slash every factor divides. */
export function GfParmUnit2SI(unit, val) {
	return convertUnit(unit, val, 0);
}

export function GfParmSI2Unit(unit, val) {
	return convertUnit(unit, val, 1);
}

/* getValNumFromStr: "" is 0, "0x.." goes through strtol, the rest through sscanf("%g").
   When sscanf converts nothing the original returns an uninitialised float; 0 is returned here. */
function getValNumFromStr(str) {
	if (!str || !str.length) {
		return 0.0;
	}

	if (str.startsWith("0x")) {
		const m = /^0x[0-9a-fA-F]*/.exec(str);
		return f(m[0].length > 2 ? parseInt(m[0], 16) : 0);
	}

	const m = /^\s*[+-]?(?:\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?|inf(?:inity)?|nan)/i.exec(str);
	if (!m) {
		return 0.0;
	}
	const s = m[0].trim().toLowerCase();
	if (s.endsWith("nan")) return NaN;
	if (s.includes("inf")) return s.startsWith("-") ? -Infinity : Infinity;
	return f(parseFloat(s));
}

function decodeEntities(s) {
	if (s.indexOf('&') < 0) return s;
	return s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (all, name) => {
		if (name === "lt") return "<";
		if (name === "gt") return ">";
		if (name === "amp") return "&";
		if (name === "quot") return '"';
		if (name === "apos") return "'";
		if (name[0] === '#') {
			const code = (name[1] === 'x') ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
			return String.fromCodePoint(code);
		}
		return all;
	});
}

/* Small non-validating XML reader: calls onStart(name, atts) / onEnd(name). Handles comments,
   processing instructions, CDATA, a DOCTYPE with an internal subset, and external general
   entities (<!ENTITY name SYSTEM "file">) through resolveEntity(systemId) -> text. */
function parseXml(text, onStart, onEnd, resolveEntity, entities) {
	entities = entities || {};
	let i = 0;
	const n = text.length;

	while (i < n) {
		const lt = text.indexOf('<', i);
		const chunkEnd = lt < 0 ? n : lt;

		if (chunkEnd > i) {
			const chunk = text.slice(i, chunkEnd);
			const re = /&(\w+);/g;
			let m;
			while ((m = re.exec(chunk)) !== null) {
				const systemId = entities[m[1]];
				if (systemId !== undefined) {
					if (!resolveEntity) {
						throw new Error("params: external entity &" + m[1] + "; (" + systemId + ") needs a resolveEntity function");
					}
					parseXml(resolveEntity(systemId), onStart, onEnd, resolveEntity, entities);
				}
			}
		}
		if (lt < 0) break;
		i = lt;

		if (text.startsWith("<!--", i)) {
			const e = text.indexOf("-->", i + 4);
			i = e < 0 ? n : e + 3;
		} else if (text.startsWith("<?", i)) {
			const e = text.indexOf("?>", i + 2);
			i = e < 0 ? n : e + 2;
		} else if (text.startsWith("<![CDATA[", i)) {
			const e = text.indexOf("]]>", i + 9);
			i = e < 0 ? n : e + 3;
		} else if (text.startsWith("<!DOCTYPE", i)) {
			let j = i + 9;
			let depth = 0;
			let quote = null;
			for (; j < n; j++) {
				const c = text[j];
				if (quote) {
					if (c === quote) quote = null;
				} else if (c === '"' || c === "'") {
					quote = c;
				} else if (c === '[') {
					depth++;
				} else if (c === ']') {
					depth--;
				} else if (c === '>' && depth === 0) {
					break;
				}
			}
			const decl = text.slice(i, j);
			const re = /<!ENTITY\s+(\w[\w.-]*)\s+SYSTEM\s+(?:"([^"]*)"|'([^']*)')/g;
			let m;
			while ((m = re.exec(decl)) !== null) {
				entities[m[1]] = (m[2] !== undefined) ? m[2] : m[3];
			}
			i = j + 1;
		} else if (text[i + 1] === '/') {
			const e = text.indexOf('>', i);
			onEnd(text.slice(i + 2, e < 0 ? n : e).trim());
			i = e < 0 ? n : e + 1;
		} else {
			let j = i + 1;
			while (j < n && !/[\s/>]/.test(text[j])) j++;
			const name = text.slice(i + 1, j);
			const atts = {};
			let selfClose = false;
			while (j < n) {
				while (j < n && /\s/.test(text[j])) j++;
				if (text[j] === '>') { j++; break; }
				if (text[j] === '/' && text[j + 1] === '>') { selfClose = true; j += 2; break; }
				let k = j;
				while (k < n && !/[\s=/>]/.test(text[k])) k++;
				const attName = text.slice(j, k);
				while (k < n && /\s/.test(text[k])) k++;
				if (text[k] !== '=') { j = k + (k === j ? 1 : 0); continue; }
				k++;
				while (k < n && /\s/.test(text[k])) k++;
				const q = text[k];
				const e = text.indexOf(q, k + 1);
				atts[attName] = decodeEntities(text.slice(k + 1, e));
				j = e + 1;
			}
			onStart(name, atts);
			if (selfClose) onEnd(name);
			i = j;
		}
	}
}

/* Read a parameter set from XML text (GfParmReadBuf / GfParmReadFile).
   options.resolveEntity(systemId) returns the text of an external entity file.
   The returned handle is what the GfParm* functions below take.
   handle.log, when set to an array, receives one {path, key, unit, default, value} entry per
   GfParmGetNum / GfParmGetStr call, in call order. */
export function GfParmReadBuf(text, options) {
	options = options || {};

	const rootSection = { fullName: "", paramList: [], subSectionList: [], parent: null };
	const conf = {
		name: null,
		rootSection: rootSection,
		paramHash: new Map(),
		sectionHash: new Map()
	};
	const handle = { conf: conf, parseError: false, log: null };
	let curSection = null;

	function addSection(sectionName) {
		if (conf.sectionHash.has(sectionName)) {
			return null;
		}
		/* getParent: the section named by everything before the last '/', created when missing */
		let parent = rootSection;
		const slash = sectionName.lastIndexOf('/');
		if (slash >= 0) {
			const parentName = sectionName.slice(0, slash);
			parent = conf.sectionHash.get(parentName) || addSection(parentName);
			if (!parent) return null;
		}
		const section = { fullName: sectionName, paramList: [], subSectionList: [], parent: parent };
		conf.sectionHash.set(sectionName, section);
		parent.subSectionList.push(section);
		return section;
	}

	function addParam(section, paramName, value) {
		const param = {
			name: paramName,
			fullName: section.fullName + "/" + paramName,
			value: value,
			valnum: 0,
			type: P_NUM,
			unit: null,
			min: 0,
			max: 0,
			withinList: []
		};
		/* The hash keeps duplicates and a lookup returns the first one added. */
		if (!conf.paramHash.has(param.fullName)) {
			conf.paramHash.set(param.fullName, param);
		}
		section.paramList.push(param);
		return param;
	}

	function xmlStartElement(name, atts) {
		if (handle.parseError) return;

		if (name === "params") {
			curSection = rootSection;
			if (atts.name === undefined) { handle.parseError = true; return; }
			conf.name = atts.name;
		} else if (name === "section") {
			if (!curSection) { handle.parseError = true; return; }
			const shortName = atts.name;
			if (shortName === undefined) { handle.parseError = true; return; }
			const fullName = curSection.fullName.length ? (curSection.fullName + "/" + shortName) : shortName;
			curSection = addSection(fullName);
			if (!curSection) { handle.parseError = true; return; }
		} else if (name === "attnum") {
			if (!curSection || !curSection.fullName.length) { handle.parseError = true; return; }
			const shortName = atts.name;
			const val = atts.val;
			let min = atts.min;
			let max = atts.max;
			const unit = atts.unit;
			if (shortName === undefined || val === undefined) { handle.parseError = true; return; }
			if (min === undefined) min = val;
			if (max === undefined) max = val;

			const curParam = addParam(curSection, shortName, val);
			curParam.type = P_NUM;
			curParam.valnum = getValNumFromStr(val);
			curParam.min = getValNumFromStr(min);
			curParam.max = getValNumFromStr(max);

			if (curParam.min > curParam.valnum) {
				curParam.min = curParam.valnum;
			}
			if (curParam.max < curParam.valnum) {
				curParam.max = curParam.valnum;
			}

			if (unit !== undefined) {
				curParam.unit = unit;
				curParam.valnum = GfParmUnit2SI(unit, curParam.valnum);
				curParam.min = GfParmUnit2SI(unit, curParam.min);
				curParam.max = GfParmUnit2SI(unit, curParam.max);
			}
		} else if (name === "attstr") {
			if (!curSection || !curSection.fullName.length) { handle.parseError = true; return; }
			const shortName = atts.name;
			const val = atts.val;
			if (shortName === undefined || val === undefined) { handle.parseError = true; return; }
			const curParam = addParam(curSection, shortName, val);
			curParam.type = P_STR;
			if (atts.in !== undefined) {
				for (const w of atts.in.split(',')) {
					if (w.length) curParam.withinList.push(w);
				}
			}
		}
	}

	function xmlEndElement(name) {
		if (handle.parseError) return;
		if (name === "section") {
			if (!curSection || !curSection.parent) return;
			curSection = curSection.parent;
		}
	}

	parseXml(text, xmlStartElement, xmlEndElement, options.resolveEntity);
	return handle;
}

function getParamByName(conf, sectionName, paramName) {
	return conf.paramHash.get(sectionName + "/" + paramName);
}

/* Number of sub-sections of the section at path. */
export function GfParmGetEltNb(handle, path) {
	const section = handle.conf.sectionHash.get(path);
	if (!section) {
		return 0;
	}
	return section.subSectionList.length;
}

export function GfParmGetStr(handle, path, key, deflt) {
	const param = getParamByName(handle.conf, path, key);
	let value;
	if (!param || !param.value || !param.value.length || (param.type !== P_STR)) {
		value = deflt;
	} else {
		value = param.value;
	}
	if (handle.log) {
		handle.log.push({ path: path, key: key, unit: null, default: deflt, value: value });
	}
	return value;
}

/* unit null: the value in SI. The default comes back as a float, as it does through the tdble
   argument of the original. min and max are stored but, as in the original, not applied here. */
export function GfParmGetNum(handle, path, key, unit, deflt) {
	const param = getParamByName(handle.conf, path, key);
	let value;
	if (!param || (param.type !== P_NUM)) {
		value = f(deflt);
	} else if (unit) {
		value = GfParmSI2Unit(unit, param.valnum);
	} else {
		value = param.valnum;
	}
	if (handle.log) {
		handle.log.push({ path: path, key: key, unit: unit === undefined ? null : unit, default: f(deflt), value: value });
	}
	return value;
}

/* min and max of a numeric parameter in SI, or null (GfParmGetNumBoundaries without the handle checks). */
export function GfParmGetNumBoundaries(handle, path, key) {
	const param = getParamByName(handle.conf, path, key);
	if (!param || (param.type !== P_NUM)) {
		return null;
	}
	return { min: param.min, max: param.max };
}
