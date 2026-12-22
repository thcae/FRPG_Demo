/* ====================================================================
   Fire shader — procedural flame billboard.

   A camera-facing shader quad that draws a stylized realistic flame:
   fbm tongues scrolling upward, flicking with time, tapered into a
   teardrop, with a layered color gradient (deep orange -> yellow ->
   white core). Additive-ish blended, depthWrite false, renders above
   the scene without occluding it.

   One material instance per fire. The mesh is positioned so its local
   y=0 anchors at the flame base; the caller orients the billboard
   (quaternion = camera) each frame.

   Exported:
     makeFireMaterial(shared?, extras?) -> THREE.ShaderMaterial
     addFireFlame(parent, opts) -> { flame, setPosition(x,y,z) }
   =============================================================== */
import * as THREE from 'three';
import { makeMaterial } from './library.js';

const VERT = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = vec2(position.x + 0.5, position.y + 0.5);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */`
  varying vec2 vUv;
  uniform float uTime;
  uniform float uIntensity;     // 0..1 overall brightness / size scale
  uniform float uFlicker;       // 0..1 flicker strength
  uniform float uWobble;        // 0..1 wind sway amplitude (in uv units)
  uniform float uSeed;          // 0..100 per-flame offset
  uniform vec3 uCoreColor;      // hot core (near-white yellow)
  uniform vec3 uMidColor;       // mid yellow/orange
  uniform vec3 uEdgeColor;      // deep orange edge
  uniform vec3 uGlowColor;      // outer additive halo
  uniform float uOpacity;       // global alpha multiplier
  void main() {
    float y = vUv.y;                     // 0 bottom .. 1 top
    float x = vUv.x;

    // fbm tongue field: noise scrolls upward and wiggles sideways
    float n = fbm(vec2(x * 3.4 + uSeed * 0.017, y * 2.6 - uTime * 1.9), 3);
    float tongue = fbm(vec2(x * 5.5 + uSeed * 0.03, y * 4.5 - uTime * 2.6), 3);

    // wobble: sideways drift of the body
    float sway = (n - 0.5) * (uWobble * (0.24 + 0.22 * y));
    float flick = 1.0 - uFlicker * (0.55 + 0.45 * tongue);

    // teardrop width: fat base, narrowing toward the tip
    float width = mix(0.55, 0.06, pow(y, 1.25));
    float dx = (x - 0.5 + sway + (tongue - 0.5) * 0.16 * (1.0 - y * 0.5)) / max(width, 0.001);
    float body = smoothstep(1.0, 0.28, abs(dx));

    // vertical falloff with a fade near the very bottom (base sits on the fuel)
    float baseFade = smoothstep(0.0, 0.10, y);
    float tipFade = smoothstep(1.0, 0.45, y) * 0.55 + 0.45;
    float shape = body * baseFade * tipFade * (0.72 + 0.28 * n);

    // color gradient by height + internal temperature
    float heat = y * 0.62 + tongue * 0.55 + flick * 0.28;
    vec3 col = mix(uEdgeColor, uMidColor, smoothstep(0.18, 0.55, heat));
    col = mix(col, uCoreColor, smoothstep(0.55, 0.95, heat));

    // flicker / wobble multiply the body brightness
    col *= (0.85 + 0.45 * uIntensity) * (0.88 + 0.32 * flick);

    // outer glow halo around the silhouette
    float halo = exp(-dx * dx * 5.0) * (1.0 - y * 0.7);
    col += uGlowColor * halo * 0.55 * uIntensity;

    float alpha = shape * uIntensity * uOpacity;
    if (alpha <= 0.003) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

/* ---- material factory ---- */
export function makeFireMaterial(shared = {}, overrides = {}) {
  const extras = {
    uTime: { value: 0.0 },
    uIntensity: { value: overrides.uIntensity ?? 1.0 },
    uFlicker: { value: overrides.uFlicker ?? 0.85 },
    uWobble: { value: overrides.uWobble ?? 0.65 },
    uSeed: { value: overrides.uSeed ?? Math.random() * 100 },
    uCoreColor: { value: new THREE.Color(overrides.uCoreColor ?? 0xfff3c9) },
    uMidColor: { value: new THREE.Color(overrides.uMidColor ?? 0xffb347) },
    uEdgeColor: { value: new THREE.Color(overrides.uEdgeColor ?? 0xff6a1a) },
    uGlowColor: { value: new THREE.Color(overrides.uGlowColor ?? 0xff5a14) },
    uOpacity: { value: overrides.uOpacity ?? 1.0 },
  };
  const m = makeMaterial({
    shared: shared,
    extras,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
    renderOrder: 11.0,
  });
  return m;
}

/* ---- flame billboard builder ---- */
export function addFireFlame(parent, { position = [0, 0, 0], scale = [0.8, 1.6, 1.0], material = null, renderOrder = 11.0 } = {}) {
  const mat = material ?? makeFireMaterial();
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  const [w, h] = [scale[0], scale[1]];
  mesh.scale.set(w, h, 1);
  // local y=+0.5 is the tip; position the mesh so the base (local y=-0.5)
  // sits at the given position (the flame rises from the fuel).
  mesh.position.set(position[0], position[1] + h * 0.5, position[2]);
  mesh.renderOrder = renderOrder;
  mesh.frustumCulled = false;
  mesh.name = 'fire:flame';
  parent.add(mesh);
  return { mesh, material: mat };
}

/* ---- per-frame update helper: camera-facing + uniform push ---- */
export function updateFireFlame(flame, { time, camera, intensity, flicker, wobble } = {}) {
  if (!flame) return;
  const { mesh, material } = flame;
  if (camera) mesh.quaternion.copy(camera.quaternion);
  if (time !== undefined) material.uniforms.uTime.value = time;
  if (intensity !== undefined) material.uniforms.uIntensity.value = intensity;
  if (flicker !== undefined) material.uniforms.uFlicker.value = flicker;
  if (wobble !== undefined) material.uniforms.uWobble.value = wobble;
}

export function disposeFireFlame(flame) {
  if (!flame) return;
  if (flame.mesh.parent) flame.mesh.parent.remove(flame.mesh);
  flame.mesh.geometry.dispose();
  flame.material.dispose();
}
