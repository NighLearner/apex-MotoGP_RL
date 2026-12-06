// Downloads the CC0 Poly Haven files the game uses into public/assets. Run: node tools/fetch-assets.mjs
// Then: sh tools/textures/make.sh, which re-saves the pictures the game loads as WebP (the game does not load the JPEGs).
import fs from 'node:fs'; import path from 'node:path';
const OUT = path.resolve('public/assets'); const UA = { 'User-Agent': 'asset-fetch' };
const get = async u => { const r = await fetch(u, { headers: UA }); if (!r.ok) throw new Error(r.status + ' ' + u); return r; };
const save = async (u, f) => { const p = path.join(OUT, f); if (fs.existsSync(p)) return; fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, Buffer.from(await (await get(u)).arrayBuffer())); console.log(f, (fs.statSync(p).size / 1e6).toFixed(1) + ' MB'); };
const files = async id => (await get('https://api.polyhaven.com/files/' + id)).json();

for (const [id, res] of [['asphalt_track', '2k'], ['sparse_grass', '2k'], ['concrete_wall_008', '1k'], ['metal_plate', '1k']]) {
  const f = await files(id);
  for (const [key, name] of [['Diffuse', 'diff'], ['nor_gl', 'nor'], ['arm', 'arm'], ['Rough', 'rough']]) {
    const e = f[key]?.[res]?.jpg; if (e) await save(e.url, `tex/${id}_${name}.jpg`);
  }
}
{
  const f = await files('kloofendal_48d_partly_cloudy_puresky');
  await save(f.hdri['2k'].hdr.url, 'sky/sky_2k.hdr');
  const c = await files('pizzo_pernice_puresky'); // the newer look's clear sky (?look2)
  await save(c.hdri['1k'].hdr.url, 'sky/sky_clear_1k.hdr');
}
