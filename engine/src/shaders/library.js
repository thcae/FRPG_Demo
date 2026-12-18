/* ====================================================================
   Shader library — shared building blocks for the custom shader system.

   - GLSL helpers: hash / value noise / fbm (used by cloud & sun shaders)
   - makeMaterial(): builds a THREE.ShaderMaterial that wires a shared
     lighting uniform block plus per-material extras — one source of truth
     for sun/moon/lightning.

   Shaders consume the shared block; the Sky system mutates it every frame.
   ================================================================= */
import * as THREE from 'three';

export const GLSL_HELPERS = /* glsl */ `
  float hash21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + vec3(33.33, 33.33, 33.33));
    return fract(p3.x * p3.y * p3.z);
  }
  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i + vec2(0.0, 0.0));
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }
  float fbm(vec2 p, int octaves) {
    float v = 0.0;
    float amp = 0.5;
    for (int i = 0; i < octaves; i++) {
      v += amp * noise2(p);
      p = p * 2.03 + vec2(13.7, 7.3);
      amp *= 0.5;
    }
    return v;
  }
`;

/* Shared lighting uniform block — the Sky system mutates these per frame. */
export function makeSharedLighting() {
  return {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color(0xfff2d8) },
    uSunIntensity: { value: 1.0 },
    uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
    uMoonColor: { value: new THREE.Color(0x9fb8e0) },
    uMoonIntensity: { value: 0.0 },
    uElevation: { value: 45.0 },
    uMoonPhase: { value: 1.0 },
    // Lightning reaction — one uniform block for every shader
    uFlash: { value: 0.0 },
    uStrikePos: { value: new THREE.Vector3(0, 0, 0) },
    uStrikeStrength: { value: 0.0 },
  };
}

/* Build a ShaderMaterial. `extras` are per-material uniforms; they merge
   with the shared block so updates flow from one system. */
export function makeMaterial({ shared, extras = {}, vertexShader, fragmentShader, transparent = false, depthWrite = true, side = THREE.FrontSide, blending = THREE.NormalBlending, fog = false, renderOrder = 0 }) {
  const m = new THREE.ShaderMaterial({
    uniforms: { ...shared, ...extras },
    vertexShader: `${GLSL_HELPERS}\n${vertexShader}`,
    fragmentShader: `${GLSL_HELPERS}\n${fragmentShader}`,
    transparent, depthWrite, side, blending, fog,
  });
  m.renderOrder = renderOrder;
  return m;
}

/* Billboard plane: position/orientation set per-frame via quaternion.
   Vertex shader just passes local x/y — scale comes from mesh scale. */
export const BILLBOARD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = vec2(position.x + 0.5, position.y + 0.5);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
  }
`;

/* Billboard fragment with radial falloff + soft glow. Additive by default. */
export const BILLBOARD_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform vec3 uCoreColor;
  uniform vec3 uHaloColor;
  uniform float uCoreSize;     // 0..1 core radius fraction
  uniform float uHaloIntensity;
  uniform float uOpacity;
  uniform float uPhase;        // moon: eclipse darkening
  uniform float uFlash;
  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float d = length(p);
    float core = smoothstep(uCoreSize, uCoreSize * 0.55, d);
    float halo = exp(-d * d * 3.0) * uHaloIntensity;
    // core color with eclipse tint
    vec3 coreCol = uCoreColor * (1.0 - uPhase * 0.85) + uHaloColor * uPhase * 0.18;
    vec3 col = coreCol * core + uHaloColor * halo;
    // lightning pulse through the glow
    col += uHaloColor * uFlash * 1.4;
    float alpha = (core * 1.0 + halo * 0.9) * uOpacity;
    gl_FragColor = vec4(col, alpha);
  }
`;
