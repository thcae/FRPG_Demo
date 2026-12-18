/* ====================================================================
   Rain shader — a fully procedural falling streak drawn in GLSL.

   Each drop is a THREE.Points point (gl_PointSize scaled by depth) rendered
   as a tapered, vertical streak: bright head (leading edge, at the bottom
   of the point), fading tail at the top, narrow horizontal band, subtle
   sparkle. Reads the shared lighting block (uFlash, uSunColor, sun/moon dir)
   so it stays consistent with clouds/sky. No canvas textures.
   ================================================================= */
import * as THREE from 'three';
import { makeMaterial } from './library.js';

const VERT = /* glsl */`
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aAlpha;
  uniform float uScale;
  uniform float uMaxPoint;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float depth = -mv.z;
    if (depth < 1.0 || aSize <= 0.0) {
      gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
      gl_PointSize = 1.0;
      return;
    }
    // streak point size: the drop's rendered "length" (in world units -> pixels)
    gl_PointSize = clamp(aSize * uScale / depth, 2.0, min(90.0, uMaxPoint));
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */`
  varying vec3 vColor;
  varying float vAlpha;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uMoonDir;
  uniform vec3 uMoonColor;
  uniform float uSunIntensity;
  uniform float uMoonIntensity;
  uniform float uFlash;
  uniform float uTime;
  void main() {
    // gl_PointCoord: [0,1], y = 0 top, y = 1 bottom
    vec2 p = gl_PointCoord - vec2(0.5);

    // narrow horizontal band: rain is a thin line
    float band = smoothstep(0.46, 0.05, abs(p.x));

    // vertical taper: bright head near the bottom (leading edge), fading tail up
    float yHead = p.y + 0.5;  // 0 top .. 1 bottom
    float head = smoothstep(0.12, 0.02, 1.0 - yHead);
    float tail = smoothstep(0.90, 0.30, yHead);
    float taper = head + tail * 0.65;

    // subtle internal sparkle along the streak
    float sparkle = 0.85 + 0.15 * sin(uTime * 17.0 + p.y * 22.0);

    // light response: faint sun tint through the streak
    vec3 n = vec3(0.0, 1.0, 0.35);
    float sun = clamp(dot(n, normalize(uSunDir)), 0.0, 1.0);
    float moon = clamp(dot(n, normalize(uMoonDir)), 0.0, 1.0);
    vec3 col = vColor
      * (0.55 + 0.45 * sun * uSunIntensity)
      + uSunColor * sun * uSunIntensity * 0.35
      + uMoonColor * moon * uMoonIntensity * 0.25;
    col += uSunColor * uFlash * 0.55;

    float alpha = band * taper * sparkle * vAlpha;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function makeRainMaterial(shared, { uScale = 1.0, uMaxPoint = 64.0, uColor = 0xd8e0e8 } = {}) {
  const extras = {
    uScale: { value: uScale },
    uMaxPoint: { value: uMaxPoint },
    uOriginColor: { value: new THREE.Color(uColor) },
  };
  const mat = makeMaterial({
    shared,
    extras,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    renderOrder: 12.5,
  });
  return mat;
}
