/* ====================================================================
   Night sky shader — procedural, no canvas texture.
   Zenith gradient, starfield with twinkle, Milky-Way band, nebulae,
   Polaris glint, horizon fade, and sun/moon occlusion mask.
   ================================================================= */
import * as THREE from 'three';
import { makeMaterial } from './library.js';

/* Custom 3D hash. */
const NIGHT_GLSL = /* glsl */`
  float hash3(vec3 p) {
    vec3 p3 = fract(p * vec3(0.1031, 0.1032, 0.1033) + vec3(0.21, 0.32, 0.49));
    p3 += dot(p3, p3.yzx + vec3(33.33, 33.33, 33.33));
    return fract(p3.x * p3.y * p3.z);
  }
  vec3 hashVec3(vec3 p) {
    return vec3(hash3(p), hash3(p + vec3(1.37, 2.71, 3.13)), hash3(p + vec3(5.19, 6.77, 7.31)));
  }
`;

/* Build the night-sky dome shader. */
export function makeNightSkyMaterial(shared, { opacity = 1.0 } = {}) {
  const extras = {
    uZenith:   { value: new THREE.Color(0x050a1c) },
    uHorizon:  { value: new THREE.Color(0x1c2038) },
    uBelow:    { value: new THREE.Color(0x04060f) },
    uMilky:    { value: new THREE.Color(0xd6dcef) },
    uNebula:   { value: 0.45 },
    uPolaris:  { value: 0.7 },
    uOpacity:  { value: opacity },
    uStarBoost:{ value: 0.0 },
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
      ${NIGHT_GLSL}
      varying vec3 vDir;
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uBelow;
      uniform vec3 uMilky;
      uniform float uNebula;
      uniform float uPolaris;
      uniform float uOpacity;
      uniform float uStarBoost;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform vec3 uMoonDir;
      uniform float uTime;
      uniform float uFlash;
      uniform vec3 uStrikePos;
      uniform float uStrikeStrength;
      uniform float uElevation;
      void main() {
        vec3 dir = normalize(vDir);
        float h = dir.y;
        // Zenith/horizon gradient
        float t = pow(clamp(h, 0.0, 1.0), 0.55);
        vec3 col = mix(uHorizon, uZenith, t);
        if (h < 0.0) col = mix(uHorizon, uBelow, clamp(-h * 4.5, 0.0, 1.0));

        // ---- sun/moon occlusion: stars vanish near the sun and moon ----
        float cosS = dot(dir, normalize(uSunDir));
        float cosM = dot(dir, normalize(uMoonDir));
        float occ = (1.0 - smoothstep(0.66, 0.86, cosS))
                  * (1.0 - smoothstep(0.72, 0.92, cosM));
        float horizFade = smoothstep(-0.02, 0.22, h);

        // ---- starfield: two magnitude tiers, fine cell grid ----
        vec3 p = dir * 96.0;
        vec3 cell = floor(p);
        float mag = hash3(cell + vec3(0.11, 0.17, 0.23));
        vec3 rand = hashVec3(cell);
        // bright family (mag < 0.76), faint family (mag < 0.55)
        float starFaint = 1.0 - smoothstep(0.38, 0.55, mag);
        float starBright = 1.0 - smoothstep(0.62, 0.76, mag);
        vec3 starPos = cell + rand;
        float dist = distance(p, starPos);
        // faint family: tiny, soft — high density
        float faint = (1.0 - smoothstep(0.03, 0.22, dist)) * starFaint * 0.85;
        // bright family: core + halo
        float bright = (1.0 - smoothstep(0.02, 0.11, dist)) * starBright;
        float halo = (1.0 - smoothstep(0.07, 0.34, dist)) * starBright * 0.55;
        // color tint: warm / cold / white
        float tint = hash3(cell + vec3(2.03, 3.29, 4.41));
        vec3 starCol = (tint < 0.33) ? vec3(1.00, 0.90, 0.72)
                     : (tint < 0.66) ? vec3(0.84, 0.92, 1.00)
                     : vec3(1.00, 0.97, 0.97);
        // twinkle: bright stars twinkle more
        float twinkle = 0.72 + 0.28 * sin(uTime * (1.4 + mag * 2.6) + tint * 23.0);
        vec3 stars = starCol * faint * twinkle
                   + starCol * 1.15 * bright * twinkle
                   + starCol * 1.15 * halo;
        stars *= occ * horizFade;
        // extra brightness during flash — applied to the star's own core/halo
        // shape (not the whole grid cell, which lit up as huge square blocks)
        // and respecting the sun/moon occlusion + horizon fade.
        stars += starCol * (bright + halo) * uStarBoost * occ * horizFade;

        // ---- Milky-Way band (clumpy diagonal arc) ----
        vec3 bandAxis = normalize(vec3(1.0, 0.38, 0.32));
        float along = dot(dir, bandAxis);
        vec3 delta = dir - bandAxis * along;
        float off = length(delta);
        float bandShape = (1.0 - smoothstep(0.10, 0.46, off)) * smoothstep(-0.35, 0.55, along);
        float clumps = fbm(vec2(along * 5.6 + 2.0, off * 7.2), 3);
        float density = smoothstep(0.30, 0.55, clumps);
        vec3 milky = uMilky * bandShape * density * 0.9;
        milky *= occ * horizFade;

        // ---- nebula patches ----
        vec3 nbA = normalize(vec3(0.42, 0.30, 0.58));
        vec3 nbB = normalize(vec3(-0.55, 0.42, 0.42));
        vec3 nbC = normalize(vec3(0.15, 0.72, -0.55));
        vec3 nbD = normalize(vec3(0.72, 0.18, -0.62));
        float neb = exp(-pow(distance(dir, nbA) * 32.0, 2.0)) * 0.20
                  + exp(-pow(distance(dir, nbB) * 34.0, 2.0)) * 0.17
                  + exp(-pow(distance(dir, nbC) * 36.0, 2.0)) * 0.15
                  + exp(-pow(distance(dir, nbD) * 38.0, 2.0)) * 0.13;
        vec3 nebCol = uMilky * neb * uNebula;
        nebCol *= occ * horizFade;

        // ---- Polaris: fixed bright glint just under the zenith ----
        vec3 polarisDir = normalize(vec3(0.0, 0.92, 0.22));
        float dp = distance(dir, polarisDir);
        vec3 axis1 = normalize(cross(polarisDir, vec3(0.0, 1.0, 0.0)));
        vec3 axis2 = normalize(cross(polarisDir, axis1));
        vec3 rel = dir - polarisDir;
        float u = dot(rel, axis1);
        float v = dot(rel, axis2);
        float core = (1.0 - smoothstep(0.010, 0.030, abs(u))) * (1.0 - smoothstep(0.010, 0.030, abs(v)));
        float glint = (1.0 - smoothstep(0.004, 0.035, abs(u))) * (1.0 - smoothstep(0.02, 0.22, abs(v)))
                    + (1.0 - smoothstep(0.004, 0.035, abs(v))) * (1.0 - smoothstep(0.02, 0.22, abs(u)));
        float phalo = exp(-dp * dp * 120.0) * 0.9;
        vec3 polaris = vec3(1.00, 0.92, 0.74) * (core * 1.6 + glint * 0.6 + phalo * 0.5) * uPolaris;
        polaris *= occ;   // don't draw Polaris over the sun/moon

        vec3 starsAndSky = col + stars + milky + nebCol + polaris;

        // ---- lightning: soft glow rising from the strike point ----
        vec3 strikeDir = normalize(vec3(uStrikePos.x, 380.0, uStrikePos.z));
        float strikeCos = dot(dir, strikeDir);
        float strikeGlow = exp(-pow(max(0.0, 1.0 - strikeCos), 2.0) * 26.0) * uStrikeStrength;
        starsAndSky += (uSunColor * 0.35 + vec3(0.30, 0.38, 0.55)) * uFlash * 0.45
                     * (0.35 + 0.65 * strikeGlow)
                     + uSunColor * strikeGlow * 0.6;

        // subtle dither to avoid banding
        float dither = hash21(gl_FragCoord.xy + uTime * 1.7) * 0.02;
        starsAndSky += dither;

        gl_FragColor = vec4(starsAndSky, uOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.NormalBlending,
    renderOrder: 9,
  });
}
