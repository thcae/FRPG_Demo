/* ====================================================================
   Lightning shader — a fully procedural jagged bolt drawn in GLSL.

   The bolt is a billboarded plane (1 unit wide x `height` tall) over the
   strike point, with a jagged main path plus a few branches, flicker, and
   an additive glow baked in. It reads the shared lighting block
   (uFlash, uStrikePos, uSunColor) so it lives in the same system as the
   sky/cloud shaders. No canvas textures, no geometry-per-segment.
   ================================================================= */
import * as THREE from 'three';
import { makeMaterial } from './library.js';

const VERT = /* glsl */`
  varying vec2 vUv;
  void main() {
    // PlaneGeometry's built-in UV spans 0..1 across the width and height
    // (uv.y = 0 at the bottom / ground, 1 at the top / cloud). Re-map so
    // 0 = top (cloud), 1 = ground.
    vUv = vec2(uv.x, 1.0 - uv.y);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */`
  varying vec2 vUv;
  uniform float uSeed;
  uniform float uCoreWidth;
  uniform float uGlowWidth;
  uniform float uGlowBoost;
  uniform vec3 uCoreColor;
  uniform vec3 uGlowColor;
  uniform vec3 uBranchColor;
  uniform float uBoltIntensity;
  uniform float uTime;
  void main() {
    vec2 p = vUv;

    // --- jagged main path: two layers of fbm offsets ---
    float mainX = 0.5
      + (fbm(vec2(p.y * 7.0, uSeed), 3) - 0.5) * 0.62
      + (fbm(vec2(p.y * 16.0, uSeed + 4.3), 2) - 0.5) * 0.34;
    float mainD = abs(p.x - mainX);

    // --- branches: three forks with dir, vertical span, length ---
    float branchD = 2.0;
    float branchAmt = 0.0;
    // branch 0: starts ~30% down, forks left
    {
      float t = clamp((p.y - 0.32) / 0.34, 0.0, 1.0);
      float x = mainX + (-1.0) * t * 0.30;
      float d = abs(p.x - x);
      float a = smoothstep(0.012, 0.0, d) * step(0.05, t) * (1.0 - t);
      branchD = min(branchD, d);
      branchAmt = max(branchAmt, a);
    }
    // branch 1: starts ~45% down, forks right
    {
      float t = clamp((p.y - 0.46) / 0.30, 0.0, 1.0);
      float x = mainX + (1.0) * t * 0.26;
      float d = abs(p.x - x);
      float a = smoothstep(0.010, 0.0, d) * step(0.05, t) * (1.0 - t);
      branchD = min(branchD, d);
      branchAmt = max(branchAmt, a);
    }
    // branch 2: starts ~60% down, forks left (short)
    {
      float t = clamp((p.y - 0.62) / 0.22, 0.0, 1.0);
      float x = mainX + (-1.0) * t * 0.20;
      float d = abs(p.x - x);
      float a = smoothstep(0.008, 0.0, d) * step(0.05, t) * (1.0 - t);
      branchD = min(branchD, d);
      branchAmt = max(branchAmt, a);
    }

    // --- core: bright narrow band for the main path + a thin one for branches ---
    float coreD = min(mainD, branchD);
    float core = smoothstep(uCoreWidth, uCoreWidth * 0.30, coreD);
    // branch contribution: slightly dimmer and thinner
    float branchCore = smoothstep(uCoreWidth * 1.7, uCoreWidth * 0.55, branchD);
    core = max(core, branchCore * 0.55 * branchAmt);

    // --- additive glow halo ---
    float haloD = max(mainD, branchD);
    float halo = exp(-haloD * haloD * (uGlowWidth * 4.0));
    halo = max(halo, branchAmt * exp(-branchD * branchD * 60.0) * 0.8);

    // --- flicker: harsh flare right at the start, then fast decay ---
    float flare = fbm(vec2(uTime * 11.0, uSeed + 1.7), 3);
    float flicker = uBoltIntensity * (0.62 + 0.38 * flare);

    // a soft falloff toward the bottom so the bolt tip dissolves into the ground glow
    float tipFade = 1.0 - smoothstep(0.86, 1.0, p.y);

    vec3 col = uCoreColor * core * 2.6
             + uGlowColor * halo * uGlowBoost
             + uBranchColor * branchAmt * 0.35;
    col *= flicker * (0.55 + 0.45 * tipFade) * 1.6;

    float alpha = core + halo * 0.72 + branchAmt * 0.25;
    alpha *= flicker * (0.6 + 0.4 * tipFade);
    alpha = clamp(alpha, 0.0, 1.0);
    gl_FragColor = vec4(col, alpha);
  }
`;

/* Build the bolt material (shared lighting + per-instance extras). */
export function makeBoltMaterial(shared, {
  seed = 1.3,
  coreWidth = 0.075,
  glowWidth = 0.55,
  glowBoost = 1.6,
  coreColor = 0xffffff,
  glowColor = 0x9fdcff,
  branchColor = 0xffd9b0,
} = {}) {
  const extras = {
    uBoltIntensity: { value: 0.0 },
    uSeed: { value: seed },
    uCoreWidth: { value: coreWidth },
    uGlowWidth: { value: glowWidth },
    uGlowBoost: { value: glowBoost },
    uCoreColor: { value: new THREE.Color(coreColor) },
    uGlowColor: { value: new THREE.Color(glowColor) },
    uBranchColor: { value: new THREE.Color(branchColor) },
  };
  const mat = makeMaterial({
    shared,
    extras,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    renderOrder: 13,
  });
  // give the bolt its own time so shared lighting stays untouched
  mat.uniforms.uTime = { value: 0 };
  mat.uniforms.uBoltIntensity = extras.uBoltIntensity;
  return mat;
}
