// Writes state.inc and config.inc (one P(member) line per compared field) for dump.cpp.
import fs from 'node:fs';
import path from 'node:path';
import { STATE, CONFIG } from './fields.mjs';

const dir = process.argv[2];
const toC = (p) => 'P(' + p.replace(/^ctrl\./, 'ctrl->') + ')';
fs.writeFileSync(path.join(dir, 'state.inc'), STATE.map(toC).join('\n') + '\n');
fs.writeFileSync(path.join(dir, 'config.inc'), CONFIG.map(toC).join('\n') + '\n');
