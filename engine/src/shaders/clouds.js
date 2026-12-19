/* ====================================================================
   Cloud layer — fluffy cumulus-style 3D masses.

   Each cloud cluster is a THREE.Group of vertex-noise-displaced
   spheres (~18 puffs) that clump into a wide, lumpy, irregular mass
   with a bright top, a cool shadowed base, and hazy/soft edges. They
   are lit by the shared sun/moon lighting block, drift with the wind,
   wrap around, never re-spawning.
   ==================================================================== */
import * as THREE from 'three';
import { makeMaterial } from './library.js';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* Per-puff vertex displacement noise (cheap value noise in JS). */
function puffNoise(x, y, z, seed) {
  const n = Math.sin(x * 2.31 + seed * 1.7) * Math.cos(y * 1.93 + seed * 0.6) * Math.sin(z * 2.07 + seed * 1.1);
  const m = Math.sin((x + y + z) * 3.11 + seed);
  return n * 0.65 + m * 0.35;
}

function displacedGeometry(rnd, seed, detail = 26) {
  const geom = new THREE.SphereGeometry(1, detail, Math.max(10, Math.round(detail * 0.78)));
  const pos = geom.attributes.position;
  const nrm = geom.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const d = 0.22 * puffNoise(x + seed * 3.1, y + seed * 1.3, z + seed * 2.2, seed)
      + 0.08 * Math.sin(x * 5.3 + y * 4.1 + seed * 7.0);
    pos.setXYZ(i, x + nrm.getX(i) * d, y + nrm.getY(i) * d, z + nrm.getZ(i) * d);
  }
  geom.computeVertexNormals();
  return geom;
}

/* Shared cloud shader: translucent sphere with sun-lit gradient and hazy edges */
function makeCloudMaterial(shared, { tint = 0xdde6f0, opacity = 0.4 } = {}) {
  const extras = {
    uOpacity: { value: opacity },
    uTintColor: { value: new THREE.Color(tint) },
    uSunColor: { value: new THREE.Color(0xfff2d8) },
    uShadowColor: { value: new THREE.Color(tint).multiplyScalar(0.55) },
    uLightColor: { value: new THREE.Color(tint) },
    uDetail: { value: 1.0 },
  };
  return makeMaterial({
    shared,
    extras,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    renderOrder: 12.5,
    blending: THREE.NormalBlending,
    vertexShader: /* glsl */`
      varying vec3 vLocal;
      varying vec3 vNormal;
      varying vec3 vViewNormal;
      varying vec3 vWorldPos;
      uniform float uTime;
      void main() {
        vLocal = position;
        vNormal = normal;
        vViewNormal = normalize((viewMatrix * modelMatrix * vec4(normal, 0.0)).xyz);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      varying vec3 vLocal;
      varying vec3 vNormal;
      varying vec3 vViewNormal;
      varying vec3 vWorldPos;
      uniform vec3 uTintColor;
      uniform vec3 uSunColor;
      uniform vec3 uShadowColor;
      uniform vec3 uLightColor;
      uniform vec3 uSunDir;
      uniform vec3 uMoonDir;
      uniform vec3 uMoonColor;
      uniform float uSunIntensity;
      uniform float uMoonIntensity;
      uniform float uOpacity;
      uniform float uFlash;
      uniform vec3 uStrikePos;
      uniform float uStrikeStrength;
      uniform float uDetail;
      uniform float uTime;
      void main() {
        vec3 n = normalize(vNormal);
        float sun = clamp(dot(n, normalize(uSunDir)), 0.0, 1.0);
        float moon = clamp(dot(n, normalize(uMoonDir)), 0.0, 1.0);
        float top = vLocal.y * 0.5 + 0.5;            // 0 bottom .. 1 top
        vec3 col = mix(uShadowColor, uLightColor, top);
        col = col * (0.45 + 0.55 * sun * uSunIntensity);
        col += uSunColor * sun * 0.55;
        col += uMoonColor * moon * uMoonIntensity * 0.5;
        // soft rim/edge fade on the silhouette: dim near the rim
        float rim = abs(n.y);
        col *= 0.75 + 0.25 * rim;
        // hazy edge: dissolve with fbm noise instead of a sharp smoothstep
        float r = length(vLocal);
        float edge = smoothstep(0.18, 1.05, r);
        float ragged = fbm(vWorldPos.xz * 0.06 + vec2(uTime * 0.25), 3);
        edge = clamp(edge + (ragged - 0.5) * 0.55, 0.0, 1.0);
        col *= 1.0 - edge * 0.72;
        // fresnel-style haze: fade out toward the silhouette edge
        float facing = abs(normalize(vViewNormal).z);
        float haze = pow(facing, 1.8);               // 1 facing, fades to edges
        // lightning: warm flash through puffs — flat ambient bounce
        col += uSunColor * uFlash * 0.30;
        // strike-point distance falloff: bright/warm glow peaking near the
        // strike, fading with distance
        float dStrike = length(vWorldPos - uStrikePos);
        float fall = exp(-dStrike * dStrike / 6500.0) * uStrikeStrength;
        col += uSunColor * fall * (0.55 + 0.45 * sun) * 1.35;
        col *= (1.0 + fall * 0.30);
        float alpha = uOpacity * (0.35 + 0.65 * top) * (1.0 - edge * 0.88) * haze;
        alpha += fall * 0.55 * (0.4 + 0.6 * top) * haze;
        // soften the center too so interior stays feathery
        alpha += 0.06 * uOpacity * (1.0 - edge);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/* Build one cloud cluster: lumpy, wide, flat mass (~18 puffs). */
export function makeCloudCluster(shared, rnd, { altitude = 200, scale = 1, tint = 0xdde6f0 } = {}) {
  const group = new THREE.Group();
  const mat = makeCloudMaterial(shared, { tint, opacity: 0.0 });
  const puffs = [];
  const clusterSeed = rnd() * 100;
  const nPuffs = 15 + Math.floor(rnd() * 5);
  // irregular horizontal clumping: a big central blob plus side-wings
  for (let i = 0; i < nPuffs; i++) {
    const isTop = i < Math.ceil(nPuffs * 0.28);
    const side = i > Math.floor(nPuffs * 0.6);
    const puffScale = (0.38 + rnd() * 0.62) * scale;
    const squash = 0.42 + rnd() * 0.38;
    const offX = (rnd() * 2 - 1) * 78 * scale * (side ? 1.35 : 1.0);
    const offY = (rnd() * 0.45 - 0.05) * 24 * scale + (isTop ? 20 * scale : 0.0);
    const offZ = (rnd() * 2 - 1) * 34 * scale;
    const geom = displacedGeometry(rnd, clusterSeed + i * 7.3);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(offX, offY, offZ);
    mesh.scale.set(64 * puffScale, 28 * puffScale * squash, 40 * puffScale);
    mesh.rotation.y = rnd() * Math.PI * 2;
    mesh.renderOrder = 12.5;
    mesh.frustumCulled = false;
    group.add(mesh);
    puffs.push(mesh);
  }
  return { group, mat, puffs, phase: rnd() * Math.PI * 2, wobble: 0.4 + rnd() * 0.7 };
}

/* Create a cloud layer: a THREE.Group of clustered cloud masses. */
export function makeCloudLayer(shared, { altitude = 200, size = 1100, count = 6, opacity = 0.0, coverage = 0.5, tint = 0xdde6f0 } = {}) {
  const group = new THREE.Group();
  const extent = size * 0.5;
  const rnd = mulberry32(Math.floor(altitude * 1000) ^ 0x2f0b);
  const tintColor = new THREE.Color(tint);
  const clusters = [];
  const n = Math.max(3, Math.round(count * (0.55 + coverage * 1.15)));
  for (let i = 0; i < n; i++) {
    const bx = (rnd() * 2 - 1) * extent;
    const bz = (rnd() * 2 - 1) * extent * 0.85;
    const altitudeJit = (rnd() - 0.5) * 40;
    const scale = 0.85 + rnd() * 1.05;
    const cluster = makeCloudCluster(shared, rnd, { altitude: altitude + altitudeJit, scale, tint: tintColor });
    cluster.group.position.set(bx, altitude + altitudeJit, bz);
    cluster.group.userData = { altitude: altitude + altitudeJit };
    const drift = 1.6 + rnd() * 2.2;
    group.add(cluster.group);
    clusters.push({ group: cluster.group, drift, phase: cluster.phase, wobble: cluster.wobble, altitude: altitude + altitudeJit, mat: cluster.mat });
  }
  group.userData = { clusters, extent, altitude };
  group.frustumCulled = false;
  group.renderOrder = 12.5;
  group.visible = opacity > 0.001;
  return group;
}

/* Per-frame drift: each cluster flows with the wind, wraps around the extent,
   and bobs gently. */
export function updateCloudLayer(layer, dt, time) {
  if (!layer || !layer.visible) return;
  const u = layer.userData;
  const extent = u.extent;
  const t = time ?? 0;
  for (const c of u.clusters) {
    c.group.position.x += c.drift * dt;
    if (c.group.position.x > extent) c.group.position.x -= extent * 2;
    if (c.group.position.x < -extent) c.group.position.x += extent * 2;
    c.group.position.y = c.altitude + Math.sin(t * 0.45 + c.phase) * c.wobble;
    c.mat.uniforms.uTime.value = t;
    c.mat.uniforms.uDetail.value = 1.0;
  }
}

/* Apply the tier opacity/tint/scale to one layer (called by weather.js). */
export function setCloudLayerProps(layer, { opacity = 1, tint = 0xdde6f0, scale = 1 } = {}) {
  if (!layer) return;
  const u = layer.userData;
  if (!u || !u.clusters) return;
  const tintColor = new THREE.Color(tint);
  for (const c of u.clusters) {
    const mat = c.mat;
    mat.uniforms.uOpacity.value = opacity;
    mat.uniforms.uTintColor.value.copy(tintColor);
    mat.uniforms.uLightColor.value.copy(tintColor);
    mat.uniforms.uShadowColor.value.copy(tintColor).multiplyScalar(0.55);
    c.group.scale.setScalar(scale);
  }
  layer.visible = opacity > 0.001;
}
