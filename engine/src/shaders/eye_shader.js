/* ====================================================================
   Eye shaders — mana-god eyes in the sky.
   Custom billboard shader: glowing sclera ellipse, sparkle pupil,
   mana halo, time-driven flicker. Each eye has its own mana color.
   Shared lighting block drives day/night sync; the Sky system mutates
   per-material extras every frame. No canvas textures.
   ==================================================================== */
import * as THREE from 'three';
import { makeMaterial, BILLBOARD_VERT } from './library.js';

/* ---- eye disc: sclera ellipse + star pupil + halo ---- */
export function makeEyeMaterial(shared, { tint = 0xffffff, pupil = 0x141428 } = {}) {
  const extras = {
    uScleraColor: { value: new THREE.Color(tint) },
    uHaloColor: { value: new THREE.Color(tint) },
    uPupilColor: { value: new THREE.Color(pupil) },
    uCoreSize: { value: 0.55 },
    uHaloIntensity: { value: 1.35 },
    uOpacity: { value: 1.0 },
    uFlicker: { value: 0.0 },       // blink / pulse shimmer: 0..1
    uFlickerSeed: { value: Math.random() * 100.0 },
  };
  return makeMaterial({
    shared,
    extras,
    vertexShader: BILLBOARD_VERT,
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      uniform vec3 uScleraColor;
      uniform vec3 uHaloColor;
      uniform vec3 uPupilColor;
      uniform float uCoreSize;
      uniform float uHaloIntensity;
      uniform float uOpacity;
      uniform float uFlicker;
      uniform float uFlickerSeed;
      uniform float uTime;
      uniform float uFlash;
      void main() {
        // panel coords in [-1, 1]
        vec2 p = (vUv - 0.5) * 2.0;
        // slight tilt like a glance
        float ca = cos(-0.18), sa = sin(-0.18);
        p = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);
        // sclera ellipse (slightly wider than tall)
        vec2 q = vec2(p.x, p.y / 0.62);
        float d = length(q);
        // time-driven shimmer
        float flick = 0.82 + 0.18 * sin(uTime * 2.1 + uFlickerSeed);
        flick *= 0.88 + 0.12 * sin(uTime * 5.3 + uFlickerSeed * 1.7);
        // sclera core
        float core = smoothstep(uCoreSize, uCoreSize * 0.72, d);
        // darker limb edge
        float edge = smoothstep(uCoreSize * 0.74, uCoreSize, d);
        vec3 limb = uScleraColor * 0.35;
        vec3 sclera = mix(uScleraColor, limb, edge);
        // faint highlight band (top)
        float band = exp(-pow(p.y - 0.26, 2.0) * 18.0) * core;
        sclera += vec3(0.9, 0.95, 1.0) * band * 0.30;
        // sparkle pupil: 4-ray star, dark with bright tip
        vec2 pp = p / vec2(0.55, 0.34);
        pp = vec2(pp.x * ca - pp.y * sa, pp.x * sa + pp.y * ca);
        float starShape = 0.0;
        for (int i = 0; i < 4; i++) {
          float ang = float(i) * 1.5707963;
          vec2 dir = vec2(cos(ang), sin(ang));
          float proj = dot(pp, dir);
          float perp = length(pp - dir * proj);
          float ray = exp(-perp * perp * 22.0) * smoothstep(-0.05, 0.9, proj);
          starShape = max(starShape, ray);
        }
        float pupilBody = exp(-dot(pp, pp) * 9.0);
        float pupil = max(pupilBody * 1.15, starShape);
        vec3 pupilCol = uPupilColor + vec3(1.0, 0.9, 0.4) * uFlash * 0.4;
        // pupil glow tip (tiny bright dot)
        float tip = exp(-dot(pp, pp) * 25.0);
        pupilCol = mix(pupilCol, vec3(1.0, 0.98, 0.9), tip * 0.6);
        vec3 col = mix(sclera, pupilCol, pupil);
        // outer halo
        float halo = exp(-d * d * 3.2) * uHaloIntensity;
        col += uHaloColor * halo * flick;
        // pulse ring (thin bright rim at ellipse boundary)
        float ring = smoothstep(0.55, 0.95, d) * smoothstep(1.0, 0.55, d);
        col += uHaloColor * ring * 0.35 * flick;
        // lightning pulse
        col += uHaloColor * uFlash * 1.3;
        // blink shimmer (uFlicker 0 open -> 1 closed): squeeze alpha out
        float alpha = (core * 0.98 + halo * 0.85 + pupil * 0.55) * uOpacity * flick;
        alpha *= 1.0 - uFlicker * 0.55;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    renderOrder: 11,
  });
}

/* ---- per-frame uniform extras for an eye ---- */
export function updateEyeMaterial(mat, { sclera, halo, pupil, opacity, flicker = 0 } = {}) {
  const u = mat.uniforms;
  if (u.uScleraColor) u.uScleraColor.value.copy(sclera);
  if (u.uHaloColor) u.uHaloColor.value.copy(halo);
  if (u.uPupilColor && pupil) u.uPupilColor.value.copy(pupil);
  if (u.uOpacity) u.uOpacity.value = opacity;
  if (u.uFlicker) u.uFlicker.value = flicker;
}
