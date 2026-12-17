/* ====================================================================
   Weather — a time-driven weather system built on the particle engine
   and the engine time system (state.ingameTime).

   Tiers (worsening): clear → slightly cloudy → cloudy → little rain → lot of rain → lightning storm
   - Clouds are particle emitters hovering high above the player.
   - Rain drops are spawned only from the cloud layer, so rain never
     starts without clouds above it (clear tiers have neither).
   - Rain is layered: falling streaks that reach the ground and erupt in
     micro-splashes (specks + ripple ring), a faint falling-mist layer, and a
     soft wet-ground haze under the player.
   - Tier changes are driven by the ingame clock: a weather slot
     advances every WEATHER_SLOT_INGAME_SECONDS ingame seconds, and the
     tier follows a random walk across the slot with a bias toward clear.
   - Lightning storm (tier 5): denser/darker clouds, heavy rain, and a
     periodic jagged lightning bolt that strikes from the cloud layer
     to the ground, with a bright flash and a lingering ground impact.
   ================================================================= */
import * as THREE from 'three';
import { ctx, state, MAP_SIZE } from './state.js';
import { addEmitter, removeEmitter, getPetalTexture, getRippleTexture, getSpriteTexture } from './particles.js';
import { GROUND_Y } from './state.js';

export const WEATHER_TIERS = ['clear', 'slightly cloudy', 'cloudy', 'little rain', 'lot of rain', 'lightning storm'];

const WEATHER_SLOT_INGAME_SECONDS = 900; // one weather slot = 15 ingame minutes (= 225 real seconds)

// Cloud layout. Everything here must stay inside what the renderer can show:
//   - camera far plane is 2000 (main.js) and the sky dome radius is 780 (sky.js),
//     so cloud layers sit well below the dome and the cover stays within a
//     bit over one map-width of the player.
//   - each cloud is a big soft sprite, so a few dozen per layer fill the sky.
//     (Thousands of tiny sprites spread over ~10x the map look like confetti,
//     are mostly past the far plane, and cost a lot of per-frame CPU/overdraw.)
const CLOUD_SPREAD = 60;
const CLOUD_EXTENT = MAP_SIZE * 1.2;   // half-width of the cloud cover (world units)
const CLOUD_BASE_SPEED = 3.5;  // wind drift speed (units/sec) at the lowest cover
const CLOUD_SPEED_STEP = 1.0;  // each cover is a bit faster the higher it is
const CLOUD_MAX_PARTICLES = 160; // per layer; must exceed the largest cloudCount below

const TIER_SPEC = {
  0: { cloudCount: 0,   cloudSize: [0, 0],     cloudAlpha: 0,   cloudColor: 0xffffff, rainRate: 0,   rainGravity: 0,  rainLifetime: null },
  1: { cloudCount: 28,  cloudSize: [110, 190], cloudAlpha: 0.55, cloudColor: 0xf2f7fc, rainRate: 0,   rainGravity: 0,  rainLifetime: null },
  2: { cloudCount: 60,  cloudSize: [130, 220], cloudAlpha: 0.62, cloudColor: 0xdde6f0, rainRate: 0,   rainGravity: 0,  rainLifetime: null },
  3: { cloudCount: 95,  cloudSize: [150, 250], cloudAlpha: 0.68, cloudColor: 0xc6d3e2, rainRate: 450,  rainGravity: 22, rainLifetime: [2.5, 4.0] },
  4: { cloudCount: 130, cloudSize: [170, 280], cloudAlpha: 0.74, cloudColor: 0x9fb0c4, rainRate: 1300, rainGravity: 24, rainLifetime: [2.5, 4.2] },
  5: { cloudCount: 160, cloudSize: [185, 300], cloudAlpha: 0.80, cloudColor: 0x5d6f86, rainRate: 1700, rainGravity: 26, rainLifetime: [2.6, 4.4] },
};

/* Puffy cloud sprite: lumpy, elongated cluster of blobs drawn once per
   variant, reused by every cloud particle. Several texture variants keep
   the cover from repeating the same shape. */
let cloudTex = null;   // first variant (kept for compatibility)
let cloudTexVariants = null;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildCloudCanvas(seed) {
  const W = 256, H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx2 = canvas.getContext('2d');
  const rnd = mulberry32(seed);
  // Soft, lumpy silhouette: elongated body with a puffy ridge along the top and a
  // flatter, slightly ragged base.
  ctx2.fillStyle = 'rgba(255,255,255,0)';
  ctx2.fillRect(0, 0, W, H);
  const bumps = [];
  // main wide base
  bumps.push({ x: 0.50, y: 0.60, r: 0.34 });
  bumps.push({ x: 0.36, y: 0.58, r: 0.24 });
  bumps.push({ x: 0.64, y: 0.58, r: 0.24 });
  // puffy crown bumps
  const n = 7 + Math.floor(rnd() * 3);
  for (let i = 0; i < n; i++) {
    const x = 0.18 + rnd() * 0.64;
    const y = 0.38 + rnd() * 0.12;
    const r = 0.12 + rnd() * 0.13;
    bumps.push({ x, y, r });
  }
  // ragged side lobes
  for (let i = 0; i < 4; i++) {
    const x = 0.10 + rnd() * 0.80;
    const y = 0.62 + rnd() * 0.10;
    const r = 0.08 + rnd() * 0.10;
    bumps.push({ x, y, r });
  }
  for (const b of bumps) {
    const bx = b.x * W, by = b.y * H, br = b.r * H;
    const g = ctx2.createRadialGradient(bx, by, br * 0.05, bx, by, br);
    g.addColorStop(0, 'rgba(255,255,255,0.92)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx2.fillStyle = g;
    ctx2.beginPath(); ctx2.arc(bx, by, br, 0, Math.PI * 2); ctx2.fill();
  }
  // flat-ish gray shading: slightly darker lower half, sunlit upper half.
  // Confined to the blob silhouette (only paint where alpha already exists),
  // so the square canvas stays transparent everywhere.
  ctx2.globalCompositeOperation = 'source-atop';
  const shade = ctx2.createLinearGradient(0, H * 0.25, 0, H * 0.85);
  shade.addColorStop(0, 'rgba(255,255,255,0.18)');
  shade.addColorStop(0.55, 'rgba(225,232,245,0.05)');
  shade.addColorStop(1, 'rgba(150,165,190,0.34)');
  ctx2.fillStyle = shade;
  ctx2.fillRect(0, 0, W, H);
  ctx2.globalCompositeOperation = 'source-over';
  return canvas;
}

function getCloudTextures() {
  if (cloudTexVariants) return cloudTexVariants;
  cloudTexVariants = [];
  for (let k = 0; k < 5; k++) {
    const tex = new THREE.CanvasTexture(buildCloudCanvas(1000 + k * 97));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    cloudTexVariants.push(tex);
  }
  cloudTex = cloudTexVariants[0];
  return cloudTexVariants;
}

function getCloudTexture() {
  return getCloudTextures()[0];
}

/* Rain streak sprite: a thin vertical fall line with a brighter head, so
   drops read as falling streaks instead of soft dots. */
let streakTex = null;
function getRainStreakTexture() {
  if (streakTex) return streakTex;
  const W = 32, H = 128;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(255,255,255,0.0)');
  grad.addColorStop(0.15, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  // narrow the body: punch a horizontal alpha mask via horizontal gradient
  g.globalCompositeOperation = 'destination-in';
  const mask = g.createLinearGradient(0, 0, W, 0);
  mask.addColorStop(0, 'rgba(0,0,0,0)');
  mask.addColorStop(0.35, 'rgba(0,0,0,0.9)');
  mask.addColorStop(0.65, 'rgba(0,0,0,0.9)');
  mask.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = mask;
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'source-over';
  // bright round head at the top
  g.fillStyle = 'rgba(255,255,255,0.95)';
  g.beginPath(); g.arc(W/2, H*0.14, W*0.22, 0, Math.PI*2); g.fill();
  streakTex = new THREE.CanvasTexture(canvas);
  streakTex.colorSpace = THREE.SRGBColorSpace;
  streakTex.generateMipmaps = false;
  streakTex.minFilter = THREE.LinearFilter;
  return streakTex;
}

const cloudEmitterId = 'weather-clouds';   // base prefix for all cloud covers
const rainEmitterId = 'weather-rain';
const mistEmitterId = 'weather-mist';
const wetEmitterId = 'weather-wet';
const CLOUD_ALTITUDES = [180, 260, 340];  // all well inside the 780-radius sky dome

let currentTier = 0;
let currentSlot = -1;
let initialized = false;

function originFor(pos) {
  // Rain spawn layer: at the cloud cover (~180 above the player), so drops
  // fall from the clouds and erupt in micro-splashes on contact.
  return { x: pos.x, y: pos.y + 160, z: pos.z };
}

function originForMist(pos) {
  return { x: pos.x, y: pos.y + 150, z: pos.z };
}

function originForWet(pos) {
  return { x: pos.x, y: GROUND_Y + 0.07, z: pos.z };
}

function cloudOrigin(altitude) {
  // Singular cover: clouds spawn at one side of the map (wind direction +x)
  // and drift the whole map before despawning. Absolute world coords, so the
  // cover spans the whole map rather than the player.
  return { x: -CLOUD_EXTENT, y: altitude, z: 0 };
}

function makeCloudSpec(tier, altitude, index) {
  const spec = TIER_SPEC[tier];
  const speed = CLOUD_BASE_SPEED + index * CLOUD_SPEED_STEP;
  const crossing = (CLOUD_EXTENT * 2) / speed;               // seconds to drift across the whole cover
  const lifetime = [crossing * 0.95, crossing * 1.05];
  return {
    id: `${cloudEmitterId}-${altitude}`,
    position: cloudOrigin(altitude),
    // steady-state number of live clouds in this layer = rate * lifetime = cloudCount
    rate: spec.cloudCount / crossing,
    lifetime: lifetime,
    size: spec.cloudSize,
    alpha: spec.cloudAlpha,
    colorStart: spec.cloudColor,
    colorEnd: spec.cloudColor,
    gravity: 0,
    drag: 0,
    spreadX: 30,              // slight x scatter at spawn (left edge)
    spreadY: 25,              // vertical thickness of the cover
    spreadZ: CLOUD_EXTENT,    // cover spans the full width on both sides
    speed: speed,
    direction: new THREE.Vector3(1, 0.0, 0),
    uniformVelocity: true, // singular cover: all clouds drift in unison
    fadeIn: 20.0,          // smooth fade in at the spawn edge
    fadeOutFrac: 0.12,     // only fade out over the last 12% of life (as they leave the cover)
    sizeGrowth: 0.10,
    texture: getCloudTextures()[index % 5],
    alphaOnly: true,
    blending: THREE.NormalBlending,
    maxParticles: CLOUD_MAX_PARTICLES,
    depthWrite: false,
    renderOrder: 12.5,
  };
}

function makeRainSpec(tier) {
  const spec = TIER_SPEC[tier];
  const rate = tier === 3 ? 340 : tier === 5 ? 1280 : 920;   // drops/sec — reaching the ground at ~3s
  const gravity = tier === 3 ? 20 : tier === 5 ? 26 : 24;
  const lifetime = tier === 3 ? [3.7, 4.0] : tier === 5 ? [3.4, 3.8] : [3.6, 3.9];
  return {
    id: rainEmitterId,
    position: originFor(state.pos),
    rate,
    lifetime,
    size: [0.08, 0.15],
    alpha: 0.85,
    colorStart: 0xd8e0e8,
    colorEnd: 0x6f7e90,
    gravity,
    drag: 0.0,
    spread: CLOUD_SPREAD * 0.95,
    speed: 2.6,
    direction: new THREE.Vector3(1, -1, 0),  // fall with wind lean, same direction as cloud drift (+x)
    uniformVelocity: true,  // all drops fall the same way
    texture: getRainStreakTexture(),
    fadeIn: 0.18,
    blending: THREE.NormalBlending,
    maxParticles: tier === 3 ? 3600 : 5600,
    depthWrite: false,
    renderOrder: 12.5,
    splash: {
      texture: getPetalTexture(),
      count: 5,
      spread: 0.22,
      size: [0.03, 0.075],
      speed: 2.6,
      gravity: 60,
      lifetime: [0.24, 0.44],
      alpha: 0.95,
      colorStart: 0xe6ecf2,
      colorEnd: 0x8395a6,
      fadeIn: 0.03,
      sizeGrowth: 0.0,
      maxParticles: tier === 3 ? 3200 : 4200,
      renderOrder: 12.6,
      ripple: {
        texture: getRippleTexture(),
        size: [0.09, 0.16],
        alpha: 0.55,
        lifetime: [0.28, 0.46],
        sizeGrowth: 2.8,
        colorStart: 0xdde5ec,
        colorEnd: 0x7d8ea0,
        fadeIn: 0.03,
        maxParticles: 640,
        renderOrder: 12.6,
      },
    },
  };
}

function makeMistSpec(tier) {
  // Faint falling-mist layer: sparse, slow, low-alpha streaks for depth.
  const rate = tier === 3 ? 12 : tier === 5 ? 32 : 22;
  return {
    id: mistEmitterId,
    position: originForMist(state.pos),
    rate,
    lifetime: [3.0, 4.6],
    size: [0.28, 0.50],
    alpha: 0.38,
    colorStart: 0xbcd3e6,
    colorEnd: 0x8fb0c8,
    gravity: 16,
    drag: 0.12,
    spread: CLOUD_SPREAD * 0.85,
    speed: 1.35,
    direction: new THREE.Vector3(1, -1, 0),  // slow drift leaning the same way as the wind/clouds (+x)
    texture: getRainStreakTexture(),
    fadeIn: 0.7,
    blending: THREE.NormalBlending,
    maxParticles: 90,
    depthWrite: false,
    renderOrder: 12.45,
  };
}

function makeWetSpec(tier) {
  // Soft haze above the ground beneath the player — a damp, wet read.
  const rate = tier === 3 ? 9 : tier === 5 ? 24 : 16;
  return {
    id: wetEmitterId,
    position: originForWet(state.pos),
    rate,
    lifetime: [2.5, 4.2],
    size: [2.2, 3.8],
    alpha: 0.10,
    colorStart: 0xa4c0d2,
    colorEnd: 0x6f8a9d,
    gravity: 0.0,
    drag: 0.0,
    spread: CLOUD_SPREAD * 0.62,
    speed: 0.10,
    direction: new THREE.Vector3(1, 1, 0),  // haze drifting the same way as the wind/clouds (+x)
    texture: getSpriteTexture(),
    fadeIn: 0.9,
    blending: THREE.NormalBlending,
    maxParticles: 34,
    depthWrite: false,
    renderOrder: 12.4,
  };
}

function reanchor(emitterId) {
  // Re-pin the static origin. Clouds pin to one side of the map (wind direction
  // +x), rain hovers over the player. The particle engine reads this origin once
  // per spawn.
  for (const e of ctx.particles || []) {
    if (!e.id.startsWith(`${cloudEmitterId}-`) && e.id !== emitterId) continue;
    const o = e.id.startsWith(`${cloudEmitterId}-`)
      ? cloudOrigin(parseInt(e.id.split('-').pop(), 10))
      : e.id === mistEmitterId
        ? originForMist(state.pos)
        : e.id === wetEmitterId
          ? originForWet(state.pos)
          : originFor(state.pos);
    e.origin = { ref: null, x: o.x, y: o.y, z: o.z };
  }
}

function removeCloudEmitters() {
  for (const e of [...(ctx.particles || [])]) {
    if (e.id.startsWith(`${cloudEmitterId}-`)) removeEmitter(e.id);
  }
}


/* -------------------------------------------------------------------
   Lightning storm — tier 5. A jagged bolt descends from the cloud layer
   to the ground with branches, a bright flash, an impact glow, and a
   lingering ground ripple. Fully procedural: a handful of canvas-texture
   bolts reused across strikes, with an additive glow sprite and a
   brief point light at the impact.
   ------------------------------------------------------------------- */
const LIGHTNING_ALTITUDE = 200;
const LIGHTNING_WIDTH = 3.2;   // bolt base width
const LIGHTNING_HEIGHT = 210;  // bolt pixel plane height (world units)

let boltTexVariants = null;

function getBoltTexture(variant) {
  if (!boltTexVariants) {
    boltTexVariants = [];
    for (let k = 0; k < 4; k++) boltTexVariants.push(buildBoltCanvas(7000 + k * 137));
    // keep a THREE.CanvasTexture set
    boltTexVariants = boltTexVariants.map(c => {
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.generateMipmaps = false;
      t.minFilter = THREE.LinearFilter;
      return t;
    });
  }
  return boltTexVariants[variant % boltTexVariants.length];
}

function buildBoltCanvas(seed) {
  const W = 96, H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d');
  const rnd = mulberry32(seed);
  // jagged main path: mostly vertical, jittered sideways
  const steps = 26;
  const pts = [];
  let x = W * 0.5;
  for (let i = 0; i <= steps; i++) {
    pts.push({ x, y: (i / steps) * H });
    x += (rnd() - 0.5) * W * 0.5;
    x = Math.max(W * 0.12, Math.min(W * 0.88, x));
  }
  // branches: 2-3 short jagged forks from mid-path points
  const branches = [];
  const nBranches = 2 + Math.floor(rnd() * 2);
  for (let b = 0; b < nBranches; b++) {
    const idx = Math.floor(steps * (0.25 + rnd() * 0.55));
    const base = pts[idx];
    const dir = rnd() < 0.5 ? -1 : 1;
    const len = (0.08 + rnd() * 0.16) * H;
    const branch = [base];
    let bx = base.x, by = base.y;
    for (let t = 1; t <= 5; t++) {
      bx += dir * (rnd() * W * 0.18);
      by += (len / 5);
      branch.push({ x: Math.max(W * 0.05, Math.min(W * 0.95, bx)), y: Math.min(H, by) });
    }
    branches.push(branch);
  }
  // outer glow stroke
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const pass of [
    { lw: 40, col: 'rgba(190,215,255,0.12)' },
    { lw: 18, col: 'rgba(215,232,255,0.38)' },
    { lw: 8,  col: 'rgba(255,255,255,0.88)' },
  ]) {
    g.strokeStyle = pass.col;
    g.lineWidth = pass.lw;
    g.beginPath();
    g.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
    g.stroke();
    for (const br of branches) {
      g.beginPath();
      g.moveTo(br[0].x, br[0].y);
      for (let i = 1; i < br.length; i++) g.lineTo(br[i].x, br[i].y);
      g.stroke();
    }
  }
  // bright core with a hint of warm yellow at the path center
  g.strokeStyle = 'rgba(255,255,255,1.0)';
  g.lineWidth = 5.6;
  g.shadowColor = 'rgba(170,200,255,0.9)';
  g.shadowBlur = 14;
  g.beginPath();
  g.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
  g.stroke();
  // faint warm cast along the bolt
  g.shadowBlur = 26;
  g.strokeStyle = 'rgba(255,236,180,0.55)';
  g.lineWidth = 9;
  g.beginPath();
  g.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
  g.stroke();
  return canvas;
}

let activeBolts = [];
let nextBoltAt = 0.8;


function spawnBolt() {
  const pos = state.pos;
  const spread = 55 + Math.random() * 40;
  const ang = Math.random() * Math.PI * 2;
  const ax = pos.x + Math.cos(ang) * spread;
  const az = pos.z + Math.sin(ang) * spread;
  const anchorDist = Math.hypot(ax - pos.x, az - pos.z);
  const variant = Math.floor(Math.random() * 4);
  const tex = getBoltTexture(variant);
  const geo = new THREE.PlaneGeometry(LIGHTNING_WIDTH * 3.4, LIGHTNING_HEIGHT);
  const mat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  const bolt = new THREE.Mesh(geo, mat);
  bolt.renderOrder = 13;
  bolt.frustumCulled = false;
  // vertical span: ground -> cloud layer (center at LIGHTNING_HEIGHT / 2)
  bolt.position.set(ax, LIGHTNING_HEIGHT / 2, az);
  bolt.rotation.y = Math.atan2(ctx.camera.position.x - ax, ctx.camera.position.z - az);
  ctx.scene.add(bolt);

  // bright flash sprite at the cloud end of the bolt
  const glowMat = new THREE.SpriteMaterial({
    map: getSpriteTexture(), transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, color: 0xbfd7ff,
  });
  const glow = new THREE.Sprite(glowMat);
  glow.scale.set(90, 90, 1);
  glow.renderOrder = 12.9;
  glow.frustumCulled = false;
  glow.position.set(ax, LIGHTNING_ALTITUDE + 10, az);
  ctx.scene.add(glow);

  // impact: flat glow sprite at the ground + a ripple ring
  const impactMat = new THREE.SpriteMaterial({
    map: getSpriteTexture(), transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, color: 0xeaf0ff,
  });
  const impact = new THREE.Sprite(impactMat);
  impact.scale.set(13, 13, 1);
  impact.renderOrder = 12.9;
  impact.frustumCulled = false;
  impact.position.set(ax, GROUND_Y + 0.4, az);
  ctx.scene.add(impact);

  const rippleGeo = new THREE.PlaneGeometry(1, 1);
  const rippleMat = new THREE.MeshBasicMaterial({
    map: getRippleTexture(), transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, color: 0xdfefff,
  });
  const ripple = new THREE.Mesh(rippleGeo, rippleMat);
  ripple.rotation.x = -Math.PI / 2;
  ripple.position.set(ax, GROUND_Y + 0.06, az);
  ripple.renderOrder = 12.8;
  ripple.frustumCulled = false;
  ripple.scale.set(4, 4, 1);
  ctx.scene.add(ripple);

  // a brief point light at the impact (adds a flash to the surrounding ground)
  const light = new THREE.PointLight(0xcddbff, 0, 140, 2);
  light.position.set(ax, GROUND_Y + 1.5, az);
  ctx.scene.add(light);

  activeBolts.push({
    bolt, glow, impact, ripple, light,
    life: 0,
    duration: 0.55,           // bolt fade window
    impactLife: 0,
    impactDuration: 1.3,      // ground flash/ripple fade window
    anchor: { x: ax, z: az },
    anchorDist,
  });
}

function updateLightning(dt) {
  if (!ctx.scene || ctx.camera == null) return;
  // schedule the next strike
  if (currentTier >= 5) {
    nextBoltAt -= dt;
    if (nextBoltAt <= 0) {
      spawnBolt();
      nextBoltAt = 2.2 + Math.random() * 4.5;
    }
  }
  // animate active bolts
  const cam = ctx.camera;
  for (let i = activeBolts.length - 1; i >= 0; i--) {
    const b = activeBolts[i];
    b.life += dt;
    b.impactLife += dt;
    // billboard the bolt toward the camera (keep vertical)
    if (cam) {
      b.bolt.rotation.y = Math.atan2(cam.position.x - b.anchor.x, cam.position.z - b.anchor.z);
    }
    // flicker: very bright right at the start with random flares, then a fast decay
    const t = b.life / b.duration;
    const flash = t < 0.18
      ? (Math.random() < 0.18 ? 0.35 : 1.0)
      : Math.max(0, 0.72 * (1 - (t - 0.18) / 0.82));
    b.bolt.material.opacity = flash;
    b.glow.material.opacity = flash * 0.9;
    b.glow.scale.setScalar(70 + flash * 40);
    b.glow.position.set(b.anchor.x, LIGHTNING_ALTITUDE + 10, b.anchor.z);
    // impact: quick glow then slow fade
    const it = b.impactLife / b.impactDuration;
    const impactOp = Math.max(0, 0.85 * (1 - it)) + (b.impactLife < 0.06 ? 0.35 : 0);
    b.impact.material.opacity = impactOp;
    b.impact.scale.setScalar(6 + it * 9);
    const rippleT = Math.min(1, b.impactLife / 0.5);
    b.ripple.material.opacity = Math.max(0, 0.6 * (1 - rippleT));
    b.ripple.scale.setScalar(4 + rippleT * 22);
    b.light.intensity = Math.max(0, 130 * (1 - it));
    if (b.life >= b.duration && b.impactLife >= b.impactDuration) {
      ctx.scene.remove(b.bolt, b.glow, b.impact, b.ripple, b.light);
      b.bolt.geometry.dispose();
      b.bolt.material.dispose(); // texture is reused across bolts; do not dispose it
      b.glow.material.dispose();
      b.impact.material.dispose();
      b.ripple.geometry.dispose();
      b.ripple.material.dispose();
      activeBolts.splice(i, 1);
    }
  }
}

function clearLightning() {
  for (const b of activeBolts) {
    ctx.scene.remove(b.bolt, b.glow, b.impact, b.ripple, b.light);
    b.bolt.geometry.dispose();
    b.bolt.material.dispose();
    b.glow.material.dispose();
    b.impact.material.dispose();
    b.ripple.geometry.dispose();
    b.ripple.material.dispose();
  }
  activeBolts = [];
  nextBoltAt = 0;
}

function cloudPresent(list) {
  return list.some(e => e.id.startsWith(`${cloudEmitterId}-`));
}

function applyTier(tier, keepExisting = false) {
  // Weather changed: keep existing clouds. Stop them from emitting new
  // particles (their rate is pinned to 0), so they drift naturally to the
  // end of their life and despawn, while new clouds spawn in behind them.
  if (keepExisting) {
    for (const e of ctx.particles || []) {
      if (e.id.startsWith(`${cloudEmitterId}-`)) e.spec.rate = 0;
    }
  } else {
    removeCloudEmitters();
  }
  removeEmitter(rainEmitterId);
  removeEmitter(mistEmitterId);
  removeEmitter(wetEmitterId);
  if (tier === 0) return;
  const cloudCount = Math.min(CLOUD_MAX_PARTICLES, TIER_SPEC[tier].cloudCount);
  for (const [i, altitude] of CLOUD_ALTITUDES.entries()) {
    const cloud = addEmitter(makeCloudSpec(tier, altitude, i));
    if (cloud && !keepExisting) {
      // Initial fill only: prepopulate the whole cover right away so the
      // cover is already in steady state. On a tier change the new cover
      // spawns from the spawn edge and drifts across, instead of popping in.
      cloud.prepopulate(cloudCount, {
        x0: -CLOUD_EXTENT,
        x1: CLOUD_EXTENT,
        y: altitude,
        ySpread: 25,
        z0: -CLOUD_EXTENT,
        z1: CLOUD_EXTENT,
        ageByX: true,
      });
    }
  }
  reanchor(cloudEmitterId);
  if (tier >= 3) {
    const rain = addEmitter(makeRainSpec(tier));
    if (rain) reanchor(rainEmitterId);
    const mist = addEmitter(makeMistSpec(tier));
    if (mist) reanchor(mistEmitterId);
    const wet = addEmitter(makeWetSpec(tier));
    if (wet) reanchor(wetEmitterId);
  }
}

function removeDeadCloudEmitters() {
  // Kill cloud emitters whose particles have all finished (the natural
  // despawn moment after a tier change).
  for (const e of [...(ctx.particles || [])]) {
    if (e.id.startsWith(`${cloudEmitterId}-`) && (e.spec.rate ?? 0) <= 0 && e.aliveCount === 0) {
      removeEmitter(e.id);
    }
  }
}

function pickSlotTier(slotIndex) {
  const r = Math.random();
  if (r < 0.55) return r < 0.25 ? 0 : r < 0.42 ? 1 : 2;  // mostly clear/mild
  if (r < 0.80) return 2;
  if (r < 0.92) return slotIndex % 2 === 0 ? 3 : 4;
  return 5;
}

function slotIndexForTime(ingameTime) {
  return Math.floor(ingameTime / WEATHER_SLOT_INGAME_SECONDS);
}

export function getWeatherTier() {
  return currentTier;
}

export function getWeatherLabel() {
  return WEATHER_TIERS[currentTier];
}

export function initWeather() {
  if (!ctx.scene) return;
  currentSlot = slotIndexForTime(state.ingameTime);
  currentTier = pickSlotTier(currentSlot);
  applyTier(currentTier);
  initialized = true;
}

export function clearWeather() {
  removeCloudEmitters();
  removeEmitter(rainEmitterId);
  removeEmitter(mistEmitterId);
  removeEmitter(wetEmitterId);
  clearLightning();
  currentTier = 0;
  currentSlot = -1;
  initialized = false;
}

export function updateWeather(dt) {
  if (!initialized) {
    if (ctx.scene) initWeather();
    else return;
  }
  if (state.editorMode) return; // freeze while the map editor is open
  if (manualTier !== null) {
    reanchor(cloudEmitterId);
    reanchor(rainEmitterId);
    reanchor(mistEmitterId);
    reanchor(wetEmitterId);
    removeDeadCloudEmitters();
    if (manualTier > 0 && !cloudPresent(ctx.particles || [])) applyTier(manualTier, true);
    updateLightning(dt);
    return;
  }
  const slot = slotIndexForTime(state.ingameTime);
  if (slot !== currentSlot) {
    currentSlot = slot;
    const newTier = pickSlotTier(slot);
    if (newTier !== currentTier) {
      currentTier = newTier;
      applyTier(newTier, true);
    }
  }
  reanchor(cloudEmitterId);
  removeDeadCloudEmitters();
  reanchor(rainEmitterId);
  reanchor(mistEmitterId);
  reanchor(wetEmitterId);
  // re-create emitters (e.g. after a map clear)
  if (currentTier > 0 && !cloudPresent(ctx.particles || [])) applyTier(currentTier);
  updateLightning(dt);
}

/* Manual weather override — used by the F9 time/weather menu.
   When set, the tier is pinned (no slot-based re-pick). */
let manualTier = null;

export function setWeatherOverride(tier) {
  manualTier = tier;
  currentTier = tier;
  applyTier(tier, true);
  initialized = true;
}

export function clearWeatherOverride() {
  manualTier = null;
  currentSlot = slotIndexForTime(state.ingameTime);
  const newTier = pickSlotTier(currentSlot);
  currentTier = newTier;
  applyTier(newTier, true);
}

export function isWeatherOverride() {
  return manualTier !== null;
}
