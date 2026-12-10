// The globe behind the circuit picker and GP World, in the way of F1 25's world map: the land as a field of small dots
// on a dark sea, a thin atmosphere at the edge, a marker on every real circuit, and the chosen one lit and turned to face
// the camera. Land comes from public/globe/land.webp (tools/globe/land.py, Natural Earth). Longitude 0 faces +z, 90 east +x.
import * as THREE from 'three';

const R = 1, LIFT = 0.3; // radius; how far above the globe's middle the chosen place comes to rest (radians of latitude)
const DOT = THREE.MathUtils.degToRad(0.72); // spacing of the land dots
const toVec = (lon, lat, r = R) => { const a = THREE.MathUtils.degToRad(lon), b = THREE.MathUtils.degToRad(lat); return new THREE.Vector3(Math.cos(b) * Math.sin(a), Math.sin(b), Math.cos(b) * Math.cos(a)).multiplyScalar(r); };

const earthVert = `
varying vec3 vN; varying vec3 vV;
void main() { vN = normal; vV = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const earthFrag = `
// every smoothstep has its edges in order and every pow a base of 0 or more: a single NaN pixel, spread by the glow pass, shows as a black box
uniform sampler2D uLand; uniform vec3 uFocus; uniform float uOn; uniform float uTime;
varying vec3 vN; varying vec3 vV;
const float PI = 3.14159265, D = ${DOT.toFixed(6)};
vec2 uvOf(float lon, float lat) { return vec2((lon + PI) / (2.0 * PI), (lat + PI / 2.0) / PI); }
void main() {
  vec3 n = normalize(vN); float lat = asin(clamp(n.y, -1.0, 1.0)), lon = atan(n.x, n.z + 1e-7);
  // the dot this spot belongs to: rows of equal latitude, each row with as many dots as fit round it
  float row = floor((lat + PI / 2.0) / D), latc = (row + 0.5) * D - PI / 2.0;
  float per = max(1.0, floor(2.0 * PI * cos(latc) / D)), dl = 2.0 * PI / per;
  float lonc = (floor((lon + PI) / dl) + 0.5) * dl - PI;
  float land = textureLod(uLand, uvOf(lonc, latc), 0.0).r;
  vec2 q = vec2((lon - lonc) * cos(lat) / D, (lat - latc) / D); float d = length(q), aa = max(fwidth(d) * 1.2, 1e-3);
  float spot = (1.0 - smoothstep(0.3 - aa, 0.3 + aa, d)) * step(0.5, land);
  float near = textureLod(uLand, uvOf(lon, lat), 3.5).r; // a blurred look at the land: a faint fill under the dots
  // light from the upper left, a soft night side
  vec3 L = normalize(vec3(-0.55, 0.45, 0.7)); float lit = 0.28 + 0.72 * smoothstep(-0.25, 0.75, dot(normalize(vV), L));
  float rim = pow(clamp(1.0 - vV.z, 0.0, 1.0), 2.6);
  // around the chosen place: the dots warm to the game's yellow, brightest at the middle
  float f = uOn * smoothstep(0.988, 0.99995, dot(n, uFocus)), ring = uOn * (1.0 - smoothstep(0.0, 0.012, abs(acos(clamp(dot(n, uFocus), -1.0, 1.0)) - (0.035 + 0.1 * fract(uTime * 0.45))))) * (1.0 - fract(uTime * 0.45));
  // lines of latitude and longitude every 15 degrees, very faint
  float g = 15.0 * PI / 180.0, gl = min(abs(fract(lat / g + 0.5) - 0.5) * g / max(fwidth(lat), 1e-5), abs(fract(lon / g + 0.5) - 0.5) * g * cos(lat) / max(fwidth(lon), 1e-5)); // never 0 / 0: one bad pixel, spread by the glow pass, shows as a black box
  float grid = (1.0 - smoothstep(0.0, 1.2, gl)) * 0.05;
  vec3 sea = mix(vec3(0.022, 0.028, 0.038), vec3(0.045, 0.058, 0.078), lit);
  vec3 dots = mix(vec3(0.42, 0.45, 0.5), vec3(1.0, 0.82, 0.12) * 2.2, f);
  vec3 col = sea + vec3(0.05, 0.06, 0.075) * near * lit + dots * spot * lit + vec3(grid) * lit;
  col += vec3(1.0, 0.8, 0.1) * 1.6 * ring;
  col += vec3(0.25, 0.42, 0.75) * rim * 0.55;
  gl_FragColor = vec4(col, 1.0);
}`;
const airFrag = `
varying vec3 vN; varying vec3 vV;
// seen from inside the shell: brightest just outside the globe's edge, nothing at the shell's own edge
void main() { float a = pow(smoothstep(0.0, 0.55, abs(vV.z)), 2.0) * 0.85; gl_FragColor = vec4(vec3(0.3, 0.5, 1.0) * a, a); }`;

export function makeGlobe() {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x06070a);
  const land = new THREE.TextureLoader().load('/globe/land.webp'); land.colorSpace = THREE.NoColorSpace; land.anisotropy = 4;
  const earthMat = new THREE.ShaderMaterial({ vertexShader: earthVert, fragmentShader: earthFrag, uniforms: { uLand: { value: land }, uFocus: { value: new THREE.Vector3(0, 0, 1) }, uOn: { value: 0 }, uTime: { value: 0 } } });
  const globe = new THREE.Group(); scene.add(globe);
  globe.add(new THREE.Mesh(new THREE.SphereGeometry(R, 160, 96), earthMat));
  // the atmosphere: a slightly bigger shell, drawn from inside, glowing at its edge
  const air = new THREE.Mesh(new THREE.SphereGeometry(R * 1.09, 96, 64), new THREE.ShaderMaterial({ vertexShader: earthVert, fragmentShader: airFrag, side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(air);
  // stars, few and dim
  { const n = 1400, p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const v = new THREE.Vector3().randomDirection().multiplyScalar(60); p.set([v.x, v.y, v.z], i * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0x8a93a6, size: 0.09, sizeAttenuation: true, transparent: true, opacity: 0.5, depthWrite: false }))); }

  // markers: a small glowing dot on every place; the chosen one also gets a beam standing up from the ground
  const pinGeo = new THREE.CircleGeometry(0.0085, 20), pins = new Map();
  const pinMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.3, 0.25), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.16, 8, 1, true).translate(0, 0.08, 0), new THREE.ShaderMaterial({
    vertexShader: 'varying float vY; void main(){ vY = position.y / 0.16; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying float vY; void main(){ float a = pow(clamp(1.0 - vY, 0.0, 1.0), 1.6); gl_FragColor = vec4(vec3(2.4, 1.9, 0.3) * a, a); }',
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.011, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.5, 0.5) }));
  const mark = new THREE.Group(); mark.add(beam, head); head.position.y = 0.16; mark.visible = false; globe.add(mark);

  const target = new THREE.Quaternion(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
  let t = 0, focus = null, view = { dist: 3.4, x: 0.25, y: 0 }, drift = true;
  const faceTo = (lon, lat) => { qa.setFromAxisAngle(X, THREE.MathUtils.degToRad(lat) - LIFT); qb.setFromAxisAngle(Y, -THREE.MathUtils.degToRad(lon)); target.copy(qa).multiply(qb); };
  faceTo(10, 30); globe.quaternion.copy(target);

  return {
    scene,
    // every place with a location: [{ id, lon, lat }]
    places(list) {
      for (const p of list) { if (pins.has(p.id)) continue; const m = new THREE.Mesh(pinGeo, pinMat); const v = toVec(p.lon, p.lat, R * 1.0015); m.position.copy(v); m.lookAt(v.clone().multiplyScalar(2)); globe.add(m); pins.set(p.id, { m, v, lon: p.lon, lat: p.lat }); }
    },
    // turn to a place (by id or { lon, lat }); null = no place (a made-up circuit): the globe keeps turning slowly, nothing lit.
    // how: { dist, x, y } = how far the camera stands, and where across and up the screen the globe sits (fractions of the half-screen)
    aim(where, how) {
      if (how) view = { ...view, ...how };
      const p = typeof where === 'string' ? pins.get(where) : where;
      if (!p) { focus = null; drift = true; mark.visible = false; return; }
      drift = false; focus = toVec(p.lon, p.lat, 1); faceTo(p.lon, p.lat);
      mark.position.copy(focus).multiplyScalar(R); mark.quaternion.setFromUnitVectors(Y, focus); mark.visible = true; earthMat.uniforms.uFocus.value.copy(focus);
    },
    // one frame: the camera is shared with the rest of the game, so it is set up here every time
    frame(camera, dt) {
      t += dt; const u = earthMat.uniforms; u.uTime.value = t;
      u.uOn.value += ((focus ? 1 : 0) - u.uOn.value) * Math.min(1, dt * 4);
      if (drift) { qb.setFromAxisAngle(Y, dt * 0.05); target.multiply(qb); } // turning about its own axis
      globe.quaternion.slerp(target, 1 - Math.exp(-dt * 3.2));
      camera.clearViewOffset(); const asp = innerWidth / innerHeight; if (camera.aspect !== asp || camera.fov !== 30) { camera.aspect = asp; camera.fov = 30; camera.updateProjectionMatrix(); }
      const half = view.dist * Math.tan(THREE.MathUtils.degToRad(15));
      camera.position.set(-view.x * half * asp, -view.y * half, view.dist); camera.lookAt(-view.x * half * asp, -view.y * half, 0);
      head.scale.setScalar(1 + 0.25 * Math.sin(t * 4));
    },
  };
}
