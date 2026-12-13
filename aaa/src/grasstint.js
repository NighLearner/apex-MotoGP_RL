// The grass's own colour round a circuit, read off its aerial photo (tools/circuits/ground/grass_map.py): a small smooth
// picture laid over the land by world position. A material tinted here takes the picture's colour where the picture
// reaches (its alpha fades out at its edge) and keeps its own colour beyond.
import * as THREE from 'three';

const pictures = new Map();
const CAL = [0.65, 0.74, 0.69]; /* lit by the game's sun, grass comes out lighter and yellower than the picture: measured from above against the photo (tools/circuits/ground/colour_check.py) */

// tintGrass(T, material, { mul, detail, hide })
//   mul: the picture's colour times this (the floor of a wood is darker than the grass beside it)
//   detail: the material's own texture stays as light and dark over the picture's colour (the grass scan's blades)
//   hide: nothing is drawn where the picture is at full strength (a flat patch of lawn, where the textured land under it now has the right colour)
export function tintGrass(T, material, { mul = 1, detail = false, hide = false } = {}) {
  const B = T.sides && T.sides.grass; if (!B) return material;
  let tex = pictures.get(B.file);
  if (!tex) { tex = new THREE.TextureLoader().load('/circuits/' + B.file); tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; pictures.set(B.file, tex); }
  material.onBeforeCompile = sh => {
    sh.uniforms.tBox = { value: new THREE.Vector4(B.x0, B.z0, B.w * B.cell, B.h * B.cell) };
    sh.uniforms.tMap = { value: tex }; sh.uniforms.tMul = { value: new THREE.Vector3(CAL[0] * mul, CAL[1] * mul, CAL[2] * mul) };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec4 tBox; varying vec2 vTint;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvec4 tw = modelMatrix * vec4(position, 1.0); vTint = (tw.xz - tBox.xy) / tBox.zw;');
    const W = 'vec3(0.2126, 0.7152, 0.0722)';
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tMap; uniform vec3 tMul; varying vec2 vTint;')
      .replace('#include <color_fragment>', [
        'vec3 tOwn = diffuseColor.rgb;',
        '#include <color_fragment>',
        'vec4 tPic = texture2D(tMap, vTint);',
        hide ? 'if (tPic.a > 0.98) discard;' : '',
        detail ? `float tD = clamp(dot(tOwn, ${W}) / max(dot(textureLod(map, vec2(0.5), 12.0).rgb, ${W}), 0.02), 0.45, 1.8);` : 'float tD = 1.0;',
        'diffuseColor.rgb = mix(diffuseColor.rgb, tPic.rgb * tMul * tD, tPic.a);'].join('\n'));
  };
  material.customProgramCacheKey = () => 'grass-tint ' + detail + ' ' + hide;
  return material;
}
