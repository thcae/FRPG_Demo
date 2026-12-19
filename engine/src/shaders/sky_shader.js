/* ====================================================================
   Sky shaders — sun disc, sun glow, moon disc + moon glow, sky dome.
   All use the shared lighting block: one source of truth for
   sun/moon/lightning.
   ================================================================= */
import * as THREE from 'three';
import { makeMaterial, BILLBOARD_VERT, BILLBOARD_FRAG } from './library.js';

/* ---- sun / moon glow: billboard plane with radial falloff ---- */
export function makeGlowMaterial(shared, { coreSize = 0.55, haloIntensity = 1.0 } = {}) {
  const extras = {
    uCoreColor: { value: new THREE.Color(0xffe9b0) },
    uHaloColor: { value: new THREE.Color(0xffc98a) },
    uCoreSize: { value: coreSize },
    uHaloIntensity: { value: haloIntensity },
    uOpacity: { value: 1.0 },
    uPhase: { value: 0.0 },      // sun: 0; moon: phase (0 = dark, 1 = full)
  };
  return makeMaterial({
    shared,
    extras,
    vertexShader: BILLBOARD_VERT,
    fragmentShader: BILLBOARD_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    renderOrder: 10,
  });
}

/* ---- sun / moon disc: soft core with tiny limb edge ---- */
export function makeDiscMaterial(shared) {
  const extras = {
    uCoreColor: { value: new THREE.Color(0xfff2d8) },
    uHaloColor: { value: new THREE.Color(0xffe9b0) },
    uCoreSize: { value: 0.62 },
    uHaloIntensity: { value: 0.18 },
    uOpacity: { value: 1.0 },
    uPhase: { value: 0.0 },
  };
  return makeMaterial({
    shared,
    extras,
    vertexShader: BILLBOARD_VERT,
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      uniform vec3 uCoreColor;
      uniform vec3 uHaloColor;
      uniform float uCoreSize;
      uniform float uHaloIntensity;
      uniform float uOpacity;
      uniform float uPhase;
      uniform float uFlash;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(p);
        float core = smoothstep(uCoreSize, uCoreSize * 0.72, d);
        // darker limb edge: slightly darker at the boundary
        float edge = smoothstep(uCoreSize * 0.72, uCoreSize, d);
        vec3 limb = uHaloColor * 0.45;
        vec3 col = mix(uCoreColor, limb, edge);
        // moon phase: eclipse-darkening (phase 0 = dark disc half, 1 = full)
        col = col * (0.55 + 0.45 * uPhase) + uHaloColor * uPhase * 0.10;
        col += uHaloColor * uFlash * 1.5;
        gl_FragColor = vec4(col, core * uOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    renderOrder: 11,
  });
}

/* ---- sky dome: gradient + sun glow halo ---- */
export function makeDomeMaterial(shared) {
  const extras = {
    uZenith: { value: new THREE.Color(0x7fb2d9) },
    uHorizon: { value: new THREE.Color(0xcfe3f0) },
    uBelow: { value: new THREE.Color(0x0b1530) },
    uGlow: { value: 0.0 },
    uGlowSpread: { value: 1.6 },
    uOpacity: { value: 1.0 },
  };
  return makeMaterial({
    shared,
    extras,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      varying vec3 vDir;
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uBelow;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uGlow;
      uniform float uGlowSpread;
      uniform float uOpacity;
      uniform float uFlash;
      uniform vec3 uStrikePos;
      uniform float uStrikeStrength;
      uniform float uTime;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        float t = pow(clamp(h, 0.0, 1.0), 0.55);
        vec3 col = mix(uHorizon, uZenith, t);
        if (h < 0.0) col = mix(uHorizon, uBelow, clamp(-h * 4.5, 0.0, 1.0));
        // subtle warm haze hugging the horizon
        float haze = 1.0 - clamp(abs(h) / 0.35, 0.0, 1.0);
        col += uSunColor * haze * 0.10 * (0.5 + uGlow);
        float cosAngle = dot(d, normalize(uSunDir));
        float halo = pow(clamp(cosAngle, 0.0, 1.0), uGlowSpread);
        float wide = pow(clamp(cosAngle, 0.0, 1.0), 3.0) * 0.45;
        float band = 1.0 - clamp(abs(h) / 0.45, 0.0, 1.0);
        col += uSunColor * (halo * 1.15 + wide) * (0.35 + band * 1.1) * uGlow;
        // lightning: soft glow rising from the strike point — fades with
        // angular distance from the strike, then a gentle full-dome tint
        vec3 strikeDir = normalize(vec3(uStrikePos.x, 380.0, uStrikePos.z));
        float strikeCos = dot(d, strikeDir);
        float glow = exp(-pow(max(0.0, 1.0 - strikeCos), 2.0) * 28.0) * uStrikeStrength;
        float wrap = smoothstep(0.0, 0.28, uFlash);
        col += uSunColor * (glow * (0.85 + 0.35 * glow) * 1.15 + uFlash * 0.16 * wrap);
        // subtle dither to avoid banding in the glow falloff
        col += hash21(gl_FragCoord.xy + uTime * 2.1) * 0.012;
        gl_FragColor = vec4(col, uOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    renderOrder: 9,
  });
}
