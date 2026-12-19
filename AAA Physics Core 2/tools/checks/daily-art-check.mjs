import { ROTATION } from '../../server/daily.mjs';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const seen = new Set();
for (const id of ROTATION) {
  const file = 'dist/tracks/' + id + '.hero.webp';
  const data = readFileSync(file);
  assert.equal(data.toString('ascii',0,4), 'RIFF', file);
  assert.equal(data.toString('ascii',8,12), 'WEBP', file);
  assert.equal(data.readUInt32LE(4)+8,data.length,'Truncated file ' + file);
  const hash = createHash('sha256').update(data).digest('hex');
  assert(!seen.has(hash), 'Duplicate circuit art ' + file);
  seen.add(hash);
}
console.log(seen.size + ' distinct circuit backgrounds in the release build');
