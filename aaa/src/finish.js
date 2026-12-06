// The last step of each frame: a soft glow around very bright things, and the streaking blur at speed.
// The glow is built at a quarter of the picture's size, which costs a small fraction of the stock three.js bloom.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const mat = (uniforms, fragmentShader) => new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false });

export class FinishPass extends Pass {
  constructor({ glow = 0.3, threshold = 1.0 } = {}) {
    super();
    const rt = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.a = rt(); this.b = rt(); this.c = rt(); this.d = rt(); // quarter size pair, eighth size pair
    // keep only what is brighter than the threshold, averaged over a 4 x 4 block
    this.pick = mat({ t: { value: null }, px: { value: new THREE.Vector2() }, threshold: { value: threshold } }, `uniform sampler2D t; uniform vec2 px; uniform float threshold; varying vec2 vUv;
      void main(){ vec3 c = (texture2D(t, vUv + px * vec2(-1.0, -1.0)).rgb + texture2D(t, vUv + px * vec2(1.0, -1.0)).rgb + texture2D(t, vUv + px * vec2(-1.0, 1.0)).rgb + texture2D(t, vUv + px).rgb) * 0.25;
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); gl_FragColor = vec4(c * smoothstep(threshold, threshold + 0.6, l), 1.0); }`);
    this.blur = mat({ t: { value: null }, dir: { value: new THREE.Vector2() } }, `uniform sampler2D t; uniform vec2 dir; varying vec2 vUv;
      void main(){ vec3 c = texture2D(t, vUv).rgb * 0.227; c += (texture2D(t, vUv + dir * 1.385).rgb + texture2D(t, vUv - dir * 1.385).rgb) * 0.316; c += (texture2D(t, vUv + dir * 3.231).rgb + texture2D(t, vUv - dir * 3.231).rgb) * 0.0703; gl_FragColor = vec4(c, 1.0); }`);
    this.final = mat({ tDiffuse: { value: null }, g1: { value: null }, g2: { value: null }, amt: { value: 0 }, glow: { value: glow }, sat: { value: 1 }, warm: { value: 0 } }, `uniform sampler2D tDiffuse, g1, g2; uniform float amt, glow, sat, warm; varying vec2 vUv;
      void main(){ vec2 c = vUv - vec2(0.5, 0.56); float r2 = dot(c, c); vec3 col;
        if (amt > 0.01) { col = vec3(0.0); float w = amt * smoothstep(0.03, 0.4, r2) * 0.16; for (int i = 0; i < 6; i++) col += texture2D(tDiffuse, vUv - c * w * float(i) / 5.0).rgb; col *= 1.0 / 6.0; }
        else col = texture2D(tDiffuse, vUv).rgb;
        col += (texture2D(g1, vUv).rgb + texture2D(g2, vUv).rgb) * glow;
        if (sat < 0.999 || warm > 0.001) { float l = dot(col, vec3(0.2126, 0.7152, 0.0722)); col = mix(vec3(l), col, sat) * vec3(1.0 + warm, 1.0 + warm * 0.3, 1.0 - warm); } // a grade, only where one is asked for
        gl_FragColor = vec4(col * (1.0 - r2 * 0.6 * step(0.01, amt)), 1.0); }`);
    this.uniforms = this.final.uniforms; // .amt is set by the cameras
    this.quad = new FullScreenQuad();
  }
  setSize(w, h) {
    const qw = Math.max(1, Math.round(w / 4)), qh = Math.max(1, Math.round(h / 4)), ew = Math.max(1, Math.round(w / 8)), eh = Math.max(1, Math.round(h / 8));
    this.a.setSize(qw, qh); this.b.setSize(qw, qh); this.c.setSize(ew, eh); this.d.setSize(ew, eh);
    this.pick.uniforms.px.value.set(1 / w, 1 / h); this.q = [1 / qw, 1 / qh, 1 / ew, 1 / eh];
  }
  draw(renderer, material, target) { this.quad.material = material; renderer.setRenderTarget(target); this.quad.render(renderer); }
  render(renderer, writeBuffer, readBuffer) {
    const q = this.q, B = this.blur.uniforms;
    this.pick.uniforms.t.value = readBuffer.texture; this.draw(renderer, this.pick, this.a);
    B.t.value = this.a.texture; B.dir.value.set(q[0], 0); this.draw(renderer, this.blur, this.b);
    B.t.value = this.b.texture; B.dir.value.set(0, q[1]); this.draw(renderer, this.blur, this.a);
    B.t.value = this.a.texture; B.dir.value.set(q[2], 0); this.draw(renderer, this.blur, this.c); // the same again at half that size, for the wide soft part
    B.t.value = this.c.texture; B.dir.value.set(0, q[3]); this.draw(renderer, this.blur, this.d);
    const F = this.final.uniforms; F.tDiffuse.value = readBuffer.texture; F.g1.value = this.a.texture; F.g2.value = this.d.texture;
    this.draw(renderer, this.final, this.renderToScreen ? null : writeBuffer);
  }
  dispose() { for (const r of [this.a, this.b, this.c, this.d]) r.dispose(); for (const m of [this.pick, this.blur, this.final]) m.dispose(); this.quad.dispose(); }
}
