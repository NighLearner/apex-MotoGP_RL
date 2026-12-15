// The tuning panel's numbers for the game's own car (TORCS, public/torcs/apex-f1.xml), on the test copy only (src/tune.js).
// Each is a value in the car file: the car is made again from the edited file in the same place, at the same speed (TORCS
// reads its car file only when a car is made). Stock = what the file holds. keys is the player's hands, not the file:
// it scales the Keyboard steering setting.
const WHEELS = ['Front Right Wheel', 'Front Left Wheel', 'Rear Right Wheel', 'Rear Left Wheel'], FRONT = WHEELS.slice(0, 2), REAR = WHEELS.slice(2);
export const TORCS_KNOBS = [
  { key: 'grip', label: 'Tyre grip', unit: '%', min: 80, max: 120, step: 1, scale: true, secs: WHEELS, att: 'mu' },
  { key: 'gripR', label: 'Rear tyre grip (vs front)', unit: '%', min: 85, max: 115, step: 1, scale: true, secs: REAR, att: 'mu' },
  { key: 'slide', label: 'Grip left while sliding', unit: '%', min: 50, max: 95, step: 1, secs: WHEELS, att: 'dynamic friction' },
  { key: 'power', label: 'Engine power', unit: '%', min: 70, max: 130, step: 1, scale: true, secs: ['Engine'], att: 'Tq' },
  { key: 'brakes', label: 'Brake strength', unit: '%', min: 60, max: 140, step: 1, scale: true, secs: ['Brake System'], att: 'max pressure' },
  { key: 'bias', label: 'Brake balance (front)', unit: '%', min: 30, max: 70, step: 0.5, pct: true, secs: ['Brake System'], att: 'front-rear brake repartition' },
  { key: 'keys', label: 'Key steering speed', unit: '%', min: 40, max: 250, step: 5, hands: true },
  { key: 'lock', label: 'Steering lock', unit: ' deg', min: 9, max: 30, step: 0.5, secs: ['Steer'], att: 'steer lock' },
  { key: 'steerSpeed', label: 'Steering speed limit', unit: ' deg/s', min: 60, max: 720, step: 10, secs: ['Steer'], att: 'max steer speed' },
  { key: 'wingF', label: 'Front wing', unit: ' deg', min: 0, max: 30, step: 0.5, secs: ['Front Wing'], att: 'angle' },
  { key: 'wingR', label: 'Rear wing', unit: ' deg', min: 0, max: 35, step: 0.5, secs: ['Rear Wing'], att: 'angle' },
  { key: 'barF', label: 'Front anti-roll bar', unit: ' lbs/in', min: 0, max: 5000, step: 100, secs: ['Front Anti-Roll Bar'], att: 'spring' },
  { key: 'barR', label: 'Rear anti-roll bar', unit: ' lbs/in', min: 0, max: 5000, step: 100, secs: ['Rear Anti-Roll Bar'], att: 'spring' },
  { key: 'diff', label: 'Differential slip bias', unit: '', min: 0, max: 0.5, step: 0.01, secs: ['Rear Differential'], att: 'max slip bias' },
  { key: 'mass', label: 'Car weight', unit: ' kg', min: 500, max: 800, step: 5, secs: ['Car'], att: 'mass' },
].map(k => ({ ...k, when: 'live' }));
const KNOB = Object.fromEntries(TORCS_KNOBS.map(k => [k.key, k]));

// where a top-level section's text starts and ends (sections nest: the engine's data points)
function span(xml, name) {
  const at = xml.indexOf(`<section name="${name}">`); if (at < 0) return null;
  const re = /<section\b|<\/section>/g; re.lastIndex = at + 1; let depth = 1, m;
  while ((m = re.exec(xml))) { depth += m[0] === '</section>' ? -1 : 1; if (!depth) return [at, m.index]; }
  return null;
}
const attRe = att => new RegExp(`(<attnum name="${att.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*\\bval=")([^"]*)(")`, 'g');
function readAtt(xml, sec, att) { const sp = span(xml, sec); if (!sp) return null; const m = attRe(att).exec(xml.slice(sp[0], sp[1])); return m ? parseFloat(m[2]) : null; }
function editAtt(xml, sec, att, fn) {
  const sp = span(xml, sec); if (!sp) return xml;
  return xml.slice(0, sp[0]) + xml.slice(sp[0], sp[1]).replace(attRe(att), (_, a, v, b) => a + +fn(parseFloat(v)).toFixed(5) + b) + xml.slice(sp[1]);
}

// stock values of a car file, in the knobs' own units
export function torcsStock(xml) {
  const out = {};
  for (const k of TORCS_KNOBS) {
    if (k.scale || k.hands) out[k.key] = 100;
    else { const v = readAtt(xml, k.secs[0], k.att); out[k.key] = v === null ? null : +(k.pct ? v * 100 : v).toFixed(3); }
  }
  return out;
}
export const snapTorcs = (k, v) => { const K = KNOB[k]; if (!K || typeof v !== 'number' || !Number.isFinite(v)) return null; return +Math.min(K.max, Math.max(K.min, Math.round(v / K.step) * K.step)).toFixed(3); };
// the car file with these numbers (stock: the file's own); keys does not touch the file
export function torcsXml(base, vals, stock) {
  let xml = base;
  for (const k of TORCS_KNOBS) {
    const v = vals[k.key]; if (v === undefined || v === stock[k.key] || k.hands) continue;
    for (const sec of k.secs) xml = editAtt(xml, sec, k.att, old => k.scale ? old * v / 100 : k.pct ? v / 100 : v);
  }
  return xml;
}
