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
import { getCylinder, torsoCylinderOf } from './hitbox3d.js';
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
      attribute vec3 aBendDir;   // per-instance: (dirX, dirZ, amount) — blade bend out of a figure's way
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

        // blade bend out of a figure's way: base stays in place, tips flex away
        float bendAmt = aBendDir.z * (vHeight * vHeight * 1.1);
        wp.x += aBendDir.x * bendAmt;
        wp.z += aBendDir.y * bendAmt;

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

export function loadBrush(defs) {
  if (!ctx.sky || !ctx.sky.shared) return null;
  if (!defs || !defs.length) return null;
  clearBrush();
  const shared = ctx.sky.shared;

  // group defs by blade-count variant (light/medium/dense)
  const byBlades = new Map();
  for (const d of defs) {
    const blades = d.blades || 12;
    if (!byBlades.has(blades)) byBlades.set(blades, []);
    byBlades.get(blades).push(d);
  }

  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const meshes = [];

  for (const [blades, list] of byBlades) {
    const geo = buildClumpGeometry(blades);
    const mesh = new THREE.InstancedMesh(geo, makeGrassMaterial(shared), list.length);
    // origin data for the blade-bend pass (base positions stay in place)
    mesh.userData.defs = list.map((d) => ({
      x: d.x, y: (d.y !== undefined ? d.y : GROUND_Y), z: d.z,
      scale: d.scale || 1, yaw: d.yaw !== undefined ? d.yaw : Math.random() * Math.PI * 2,
    }));
    // per-instance bend attribute (dirX, dirZ, amount), zero until the figure pass runs
    const bend = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3);
    mesh.geometry.setAttribute('aBendDir', bend);
    mesh.userData.bendAttr = bend;
    // persistent bend state per clump (direction + amount) for smooth recovery
    mesh.userData.state = {
      dirX: new Float32Array(list.length),
      dirZ: new Float32Array(list.length),
      amount: new Float32Array(list.length),
    };
    const defs = mesh.userData.defs;
    for (let i = 0; i < defs.length; i++) {
      const d = defs[i];
      const s = d.scale;
      rotation.setFromAxisAngle(new THREE.Vector3(0, 1, 0), d.yaw);
      position.set(d.x, d.y, d.z);
      scl.set(s, s * 0.9, s);
      matrix.compose(position, rotation, scl);
      mesh.setMatrixAt(i, matrix);
      const tint = 0.45 + Math.random() * 0.55;
      mesh.setColorAt(i, new THREE.Color().setRGB(tint, tint * 1.05, tint * 0.85));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.name = `grass:brush:${blades}`;
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    ctx.scene.add(mesh);
    meshes.push(mesh);
  }
  ctx.brush = meshes;
  return meshes;
}

export function clearBrush() {
  if (!ctx.brush) return;
  for (const mesh of ctx.brush) {
    ctx.scene.remove(mesh);
    mesh.geometry.dispose();
    if (mesh.material) mesh.material.dispose();
  }
  ctx.brush = null;
}

/* ---- bend grass out of man/woman hitboxes ---- */
// NPC figures + the player are man/woman figures with a torso cylinder
// (arms ignored). The clump base stays in place; the blades flex away
// from the cylinder as the figure approaches.
const GRASS_MARGIN = 0.35;   // extra footprint clearance around the cylinder
const MAX_BEND_AMOUNT = 1.4; // tips shy away by up to ~1.4 blade-lengths

function figureCylinders() {
  const cyl = [];
  for (const npc of ctx.npcs || []) {
    const c = getCylinder(npc.group);
    if (c) cyl.push(c);
  }
  if (ctx.playerGroup) {
    const p = torsoCylinderOf(ctx.playerGroup, 0.28);
    if (p) cyl.push(p);
  }
  return cyl;
}

export function updateGrass(dt) {
  if (!ctx.brush) return ctx.brush;
  const cyls = figureCylinders();

  for (const mesh of ctx.brush) {
    const defs = mesh.userData.defs;
    const attr = mesh.userData.bendAttr;
    const st = mesh.userData.state;
    if (!defs || !attr || !st) continue;
    const arr = attr.array;
    for (let i = 0; i < defs.length; i++) {
      const d = defs[i];
      // target bend (outward direction + strength from figures)
      let dirX = 0, dirZ = 0, amount = 0;
      for (const cyl of cyls) {
        const dx = d.x - cyl.cx, dz = d.z - cyl.cz;
        const dist = Math.hypot(dx, dz);
        const need = cyl.radius + GRASS_MARGIN;
        if (dist < need) {
          const strength = 1 - dist / need;         // 1 at center → 0 at edge
          const nx = dist > 0.0001 ? dx / dist : 1;
          const nz = dist > 0.0001 ? dz / dist : 0;
          dirX += nx * strength;
          dirZ += nz * strength;
          amount = Math.max(amount, strength);
        }
      }
      // target direction: outward from the figure while it is nearby; otherwise keep
      // the last meaningful direction (the tips stay flexed until the amount fades)
      const mag = Math.hypot(dirX, dirZ);
      let targetDirX = 0, targetDirZ = 0;
      if (mag > 0.0001 && amount > 0) {
        targetDirX = dirX / mag; targetDirZ = dirZ / mag;
      }
      const target = amount * MAX_BEND_AMOUNT;

      // ease direction slowly toward the target — never snaps sideways; when the
      // figure has left, the stored direction is kept so the tips keep flexing
      // until the amount fades
      let dirX2, dirZ2;
      if (mag > 0.0001 && amount > 0) {
        const dirRate = Math.min(1, dt * 2.5);
        const sDirX = st.dirX[i] + (targetDirX - st.dirX[i]) * dirRate;
        const sDirZ = st.dirZ[i] + (targetDirZ - st.dirZ[i]) * dirRate;
        const sMag = Math.hypot(sDirX, sDirZ);
        dirX2 = sMag > 0.0001 ? sDirX / sMag : st.dirX[i];
        dirZ2 = sMag > 0.0001 ? sDirZ / sMag : st.dirZ[i];
      } else {
        dirX2 = st.dirX[i]; dirZ2 = st.dirZ[i];
      }
      const nx = dirX2, nz = dirZ2;
      const prev = st.amount[i];
      let cur;
      if (target >= prev) {
        // approach — fast ease-in
        cur = THREE.MathUtils.lerp(prev, target, Math.min(1, dt * 6));
      } else {
        // recovery — exponential decay (~10 s time constant)
        const tau = 10;
        cur = target + (prev - target) * Math.exp(-dt / tau);
      }

      st.dirX[i] = nx; st.dirZ[i] = nz; st.amount[i] = cur;
      const base = i * 3;
      arr[base] = nx;
      arr[base + 1] = nz;
      arr[base + 2] = cur;
    }
    attr.needsUpdate = true;
  }
  return ctx.brush;
}
