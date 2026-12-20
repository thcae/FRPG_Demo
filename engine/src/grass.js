/* ====================================================================
   Grass — instanced blade clumps with a custom shader.
   One InstancedMesh holds every clump. Blades are tapered, slightly
   bent quad strips with a per-vertex color gradient (dark base → bright
   tip). Sway is derived from the world position (phase varies per clump)
   using the shared lighting block's uTime; tint variation comes from
   instanceColor. Lighting matches the rest of the custom shader system.
   No particle emission.
   ================================================================== */
import * as THREE from 'three';
import { ctx, MAP_SIZE, GROUND_Y } from './state.js';
import { makeMaterial } from './shaders/library.js';

/* ---- clump geometry: tapered, slightly-bent blade quad strips ---- */
const SEGMENTS = 4;
const BLADES = 16;   // max blades per clump — variants use fewer

function buildClumpGeometry(blades) {
  const pos = [];
  const aHeight = [];
  const aColor = [];
  const aBend = [];
  const index = [];
  let vert = 0;

  const baseColor = new THREE.Color(0x20301a);   // dark green root
  const tipColor = new THREE.Color(0x9ab648);    // bright yellow-green tip

  for (let b = 0; b < blades; b++) {
    const angle = (b / blades) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
    const bladeLen = 0.40 + Math.random() * 0.38;          // 0.40 .. 0.78 world units
    const halfWidth = 0.011 + Math.random() * 0.014;
    const sway = 0.09 + Math.random() * 0.14;              // bend amount
    const bendDir = Math.random() * Math.PI * 2;

    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const baseShift = 0.05 + Math.random() * 0.16;
    const bx = dx * baseShift;
    const bz = dz * baseShift;

    const tx = Math.cos(angle + Math.PI / 2);
    const tz = Math.sin(angle + Math.PI / 2);

    for (let s = 0; s <= SEGMENTS; s++) {
      const t = s / SEGMENTS;
      const y = t * bladeLen;
      const w = halfWidth * (1.0 - t * 0.74);
      const bendAmt = sway * t * t;
      const lx = dx * Math.sin(bendDir) * bendAmt;
      const lz = dz * Math.cos(bendDir) * bendAmt;
      const px = bx + lx;
      const pz = bz + lz;

      const left = [px - tx * w, y, pz - tz * w];
      const right = [px + tx * w, y, pz + tz * w];

      const tint = 0.78 + Math.random() * 0.28;
      const col = baseColor.clone().lerp(tipColor, t).multiplyScalar(tint);

      pos.push(left[0], left[1], left[2]);
      pos.push(right[0], right[1], right[2]);
      aHeight.push(t, t);
      aColor.push(col.r, col.g, col.b, col.r, col.g, col.b);
      aBend.push(bendAmt, bendAmt);
    }

    const base = vert;
    for (let s = 0; s < SEGMENTS; s++) {
      const a = base + s * 2;
      const b2 = base + s * 2 + 2;
      index.push(a, b2, a + 1, a + 1, b2, b2 + 1);
    }
    vert += (SEGMENTS + 1) * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aHeight', new THREE.Float32BufferAttribute(aHeight, 1));
  geo.setAttribute('aColor', new THREE.Float32BufferAttribute(aColor, 3));
  geo.setAttribute('aBend', new THREE.Float32BufferAttribute(aBend, 1));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

function makeGrassMaterial(shared) {
  const extras = {
    uOpacity: { value: 1.0 },
    uBaseColor: { value: new THREE.Color(0x16220f) },
    uTipColor: { value: new THREE.Color(0x9eb44a) },
    uWindStrength: { value: 0.5 },
    uWindSpeed: { value: 1.7 },
    uTipLift: { value: 0.85 },
  };
  return makeMaterial({
    shared,
    extras,
    vertexShader: /* glsl */`
      attribute float aHeight;
      attribute vec3 aColor;
      attribute float aBend;
      varying vec3 vColor;
      varying vec3 vTint;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying float vHeight;
      varying float vBend;
      uniform float uWindStrength;
      uniform float uWindSpeed;
      uniform float uTime;
      void main() {
        vColor = aColor;
        vHeight = aHeight;
        vBend = aBend;
        vTint = instanceColor;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;

        // wind sway: clump-level oscillation (per-instance phase from world pos)
        float phase = wp.x * 0.043 + wp.z * 0.037;
        float w = uWindStrength * (sin(uTime * uWindSpeed + phase * 3.1)
                                 - 0.45 * sin(uTime * 2.3 * uWindSpeed + phase * 5.7));
        // tip sway grows quadratically with height + per-blade bend
        float sway = w * (vHeight * vHeight * 0.38 + vBend * 0.35);
        wp.x += sway * 0.55;
        wp.z += sway * 0.28;

        // blades always face up — a flat normal drives the diffuse term
        vNormal = vec3(0.0, 1.0, 0.0);
        vec4 mv = viewMatrix * wp;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      varying vec3 vColor;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying float vHeight;
      varying float vBend;
      varying vec3 vTint;
      uniform vec3 uBaseColor;
      uniform vec3 uTipColor;
      uniform float uOpacity;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunIntensity;
      uniform vec3 uMoonDir;
      uniform vec3 uMoonColor;
      uniform float uMoonIntensity;
      uniform float uFlash;
      uniform float uTime;
      void main() {
        // deep-green root → bright yellow-green tip, authored gradient mixed in
        vec3 grad = mix(uBaseColor, uTipColor, smoothstep(0.0, 0.92, vHeight));
        vec3 col = mix(vColor, grad, 0.42);
        col *= (0.62 + 0.38 * vHeight);
        col *= vTint;

        // sun diffuse (blades face up) + ambient bounce + moon backlight
        vec3 sunDir = normalize(uSunDir);
        float sun = clamp(dot(normalize(vNormal), sunDir), 0.0, 1.0);
        float moon = clamp(dot(normalize(vNormal), normalize(uMoonDir)), 0.0, 1.0);
        vec3 lit = col * (0.34 + 0.66 * sun * uSunIntensity);
        lit += col * 0.12;
        lit += uMoonColor * moon * uMoonIntensity * 0.55 * (0.55 + 0.45 * vHeight);
        // sun-warm tint on the bright tip
        lit += uSunColor * sun * 0.20 * smoothstep(0.55, 1.0, vHeight);
        // lightning pulse through the blades
        lit += vec3(1.0, 0.97, 0.82) * uFlash * 0.55;

        // alpha fade at the root so the blade foot softens against the ground
        float rootFade = smoothstep(0.0, 0.12, vHeight);
        lit *= 0.55 + 0.45 * rootFade;
        float alpha = float(uOpacity) * (0.85 + 0.15 * rootFade);
        gl_FragColor = vec4(lit, alpha);
      }
    `,
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide,
  });
}

export function loadGrass() {
  if (!ctx.sky || !ctx.sky.shared) return null;

  const shared = ctx.sky.shared;
  const COUNT = 5200;
  const half = MAP_SIZE / 2;

  // Three clump-density variants: light (~8 blades), medium (~12), dense (~16)
  const variants = [
    { blades: 8,  max: 1800, name: 'grass:light' },
    { blades: 12, max: 2200, name: 'grass:medium' },
    { blades: 16, max: 1800, name: 'grass:dense' },
  ];
  const meshes = [];
  const variantMesh = new Map();
  for (const v of variants) {
    const geo = buildClumpGeometry(v.blades);
    const mesh = new THREE.InstancedMesh(geo, makeGrassMaterial(shared), v.max);
    variantMesh.set(v.blades, mesh);
    meshes.push(mesh);
  }

  // Randomly assign each clump to a variant, with a spread so clumps vary
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const scl = new THREE.Vector3();

  let placedPer = new Map();
  for (const v of variants) placedPer.set(v.blades, 0);

  for (let i = 0; i < COUNT; i++) {
    const x = (Math.random() * 2 - 1) * half;
    const z = (Math.random() * 2 - 1) * half;
    if (Math.abs(x) > half - 40 || Math.abs(z) > half - 40) continue;
    // random clump density: ~30% light, ~45% medium, ~25% dense
    const roll = Math.random();
    const blades = roll < 0.30 ? 8 : (roll < 0.75 ? 12 : 16);
    const mesh = variantMesh.get(blades);
    const placed = placedPer.get(blades);
    if (placed >= (blades === 8 ? 1800 : blades === 12 ? 2200 : 1800)) continue;

    const yaw = Math.random() * Math.PI * 2;
    const s = 0.72 + Math.random() * 0.82;
    rotation.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    position.set(x, GROUND_Y, z);
    scl.set(s, s * 0.9, s);
    matrix.compose(position, rotation, scl);
    mesh.setMatrixAt(placed, matrix);
    const tint = 0.45 + Math.random() * 0.55;
    mesh.setColorAt(placed, new THREE.Color().setRGB(tint, tint * 1.05, tint * 0.85));
    placedPer.set(blades, placed + 1);
  }

  for (const v of variants) {
    const mesh = variantMesh.get(v.blades);
    const placed = placedPer.get(v.blades);
    mesh.count = placed;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.name = v.name;
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    ctx.scene.add(mesh);
  }

  ctx.grass = meshes;
  return meshes;
}

export function updateGrass(dt) {
  return ctx.grass;
}
