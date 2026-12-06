// A player's own paint on a car: the car's main colours swapped for chosen ones, sponsor logos shown or hidden.
//
// Each car file keeps its paint in one or two materials with their own picture (flat areas of two or three colours),
// and its sponsor logos in separate see-through layers on top. So a repaint needs no new model and no new picture: the
// paint material's shader is told "where the picture has this colour, show that one". A pixel between two of a car's
// colours (the soft edge where they meet, or Cadillac's fades) becomes the same mix of the two new colours. Anything
// that is none of the car's colours (a logo painted into the bodywork, a driver's flag) is left as it is.
// Nothing here runs for a car with no paint of its own: its materials are untouched.
import * as THREE from 'three';

// The colours each car's paint is made of, most surface first, measured from the files by real painted area (not by
// area of the picture: Audi's picture is mostly a green that is not on the car at all).
export const PAINT_ZONES = {
  'alpine': ['#105cdb', '#f260ad', '#58a5fe'],
  'aston-martin': ['#006463', '#181818', '#cde35a'],
  'audi': ['#95959c', '#181818', '#e64501'],
  'cadillac': ['#000000', '#fefefe'],
  'ferrari': ['#ad0404', '#f8f9f6'],
  'haas': ['#010101', '#c3c1c3', '#ac0005'],
  'mclaren': ['#ff6400', '#080808', '#085064'],
  'mercedes': ['#000400', '#849293', '#00a29a'],
  'racing-bulls': ['#ecedf0', '#030304'],
  'red-bull-racing': ['#030305', '#010030'],
  'williams': ['#000101', '#021b6c', '#aeafae'],
};
const isPaint = n => /paint|chasis|chassis/i.test(n) && !/driver/i.test(n);
const isLogos = n => /decal/i.test(n) && !/sw_/i.test(n); // sw_ = the steering wheel's own labels
const isNumber = n => /number/i.test(n); // the race number and the driver's name: its own layer on nine cars, drawn in the car's colours, so it follows a repaint

// Colours are compared in a space close to how the eye sees them (the square root of light): in plain light values a
// black and a dark navy are almost the same number.
const HEAD = `
uniform vec3 uPaintFrom[3]; uniform vec3 uPaintTo[3];
vec3 paintPair(vec3 g, vec3 a, vec3 b, vec3 ta, vec3 tb, out float d) {
  vec3 ab = b - a; float l = dot(ab, ab), t = l > 1e-6 ? clamp(dot(g - a, ab) / l, 0., 1.) : 0.;
  vec3 r = g - (a + ab * t); d = length(r); return mix(ta, tb, t) + r;
}
vec3 paintSwap(vec3 c) {
  vec3 g = sqrt(max(c, 0.)); float d, e;
  vec3 o = paintPair(g, uPaintFrom[0], uPaintFrom[1], uPaintTo[0], uPaintTo[1], d);
  vec3 p = paintPair(g, uPaintFrom[1], uPaintFrom[2], uPaintTo[1], uPaintTo[2], e); if (e < d) { o = p; d = e; }
  p = paintPair(g, uPaintFrom[0], uPaintFrom[2], uPaintTo[0], uPaintTo[2], e); if (e < d) { o = p; d = e; }
  o = mix(max(o, 0.), g, smoothstep(0.10, 0.22, d)); return o * o;
}`;
const MAP = `#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D( map, vMapUv ); sampledDiffuseColor.rgb = paintSwap( sampledDiffuseColor.rgb ); diffuseColor *= sampledDiffuseColor;
#endif`;
const GLOW = `#ifdef USE_EMISSIVEMAP
  totalEmissiveRadiance *= paintSwap( texture2D( emissiveMap, vEmissiveMapUv ).rgb );
#endif`;

const eye = hex => { const c = new THREE.Color(hex); return new THREE.Vector3(Math.sqrt(c.r), Math.sqrt(c.g), Math.sqrt(c.b)); };
export const validPaint = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

// body = a car's body group (loadCar's .body); id = its team; spec = { colours: ['#rrggbb' or null, ...], logos: false }
// or null for the car as it comes. A colour left out (null) keeps the car's own. Can be called again at any time.
export function paintCar(body, id, spec) {
  const zones = PAINT_ZONES[id]; if (!zones) return;
  let st = body.userData.paint;
  if (!st) {
    st = body.userData.paint = { paints: new Set(), logos: new Set(), on: false, from: { value: [] }, to: { value: [] } };
    body.traverse(o => { if (!o.isMesh) return; for (const m of Array.isArray(o.material) ? o.material : [o.material]) { if ((isPaint(m.name) || isNumber(m.name)) && m.map) st.paints.add(m); else if (isLogos(m.name)) st.logos.add(m); } });
    const own = [0, 1, 2].map(i => eye(zones[Math.min(i, zones.length - 1)])); st.from.value = own; st.to.value = own.map(v => v.clone());
  }
  const colours = spec && spec.colours ? zones.map((z, i) => validPaint(spec.colours[i]) ? spec.colours[i] : null) : [], on = colours.some(Boolean);
  for (let i = 0; i < 3; i++) { const k = Math.min(i, zones.length - 1); st.to.value[i].copy(colours[k] ? eye(colours[k]) : st.from.value[i]); }
  if (on !== st.on) {
    st.on = on;
    for (const m of st.paints) {
      if (on) {
        m.onBeforeCompile = sh => {
          sh.uniforms.uPaintFrom = st.from; sh.uniforms.uPaintTo = st.to;
          sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + HEAD).replace('#include <map_fragment>', MAP).replace('#include <emissivemap_fragment>', GLOW);
        };
        m.customProgramCacheKey = () => 'own-paint';
      } else { m.onBeforeCompile = THREE.Material.prototype.onBeforeCompile; m.customProgramCacheKey = THREE.Material.prototype.customProgramCacheKey; }
      m.needsUpdate = true;
    }
  }
  const logos = !(spec && spec.logos === false); for (const m of st.logos) m.visible = logos;
  st.worn = spec ? [0, 1, 2].map(i => (colours[i] || '').slice(1)).join('.') + '.' + (logos ? 1 : 0) : ''; // what the car wears now, for checks
}
