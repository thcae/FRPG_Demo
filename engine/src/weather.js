/* ====================================================================
   Weather — a time-driven weather system built on the particle engine
   and the engine time system (state.ingameTime).

   Tiers (worsening): clear → slightly cloudy → cloudy → little rain → lot of rain
   - Clouds are particle emitters hovering high above the player.
   - Rain particles are spawned only from the cloud layer, so rain never
     starts without clouds above it (clear tiers have neither).
   - Tier changes are driven by the ingame clock: a weather slot
     advances every WEATHER_SLOT_INGAME_SECONDS ingame seconds, and the
     tier follows a random walk across the slot with a bias toward clear.
   ================================================================= */
import * as THREE from 'three';
import { ctx, state, MAP_SIZE } from './state.js';
import { addEmitter, removeEmitter } from './particles.js';

export const WEATHER_TIERS = ['clear', 'slightly cloudy', 'cloudy', 'little rain', 'lot of rain'];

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
  3: { cloudCount: 95,  cloudSize: [150, 250], cloudAlpha: 0.68, cloudColor: 0xc6d3e2, rainRate: 45,  rainGravity: 22, rainLifetime: [2.5, 4.0] },
  4: { cloudCount: 130, cloudSize: [170, 280], cloudAlpha: 0.74, cloudColor: 0x9fb0c4, rainRate: 130, rainGravity: 24, rainLifetime: [2.5, 4.2] },
};

/* Puffy cloud sprite: soft cluster of blobs drawn once, reused by every cloud particle. */
let cloudTex = null;
function getCloudTexture() {
  if (cloudTex) return cloudTex;
  // Square on purpose: particles are point sprites (always square), so a
  // non-square canvas would be stretched into teardrop shapes.
  const W = 256, H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx2 = canvas.getContext('2d');
  // Keep the blob cluster inside the shader's circular mask (radius 0.5)
  // so the puffy silhouette survives the soft-edge cut.
  const blobs = [
    { x: 0.50, y: 0.50, r: 0.24 }, { x: 0.34, y: 0.58, r: 0.16 }, { x: 0.66, y: 0.58, r: 0.16 },
    { x: 0.42, y: 0.44, r: 0.15 }, { x: 0.60, y: 0.44, r: 0.14 }, { x: 0.50, y: 0.52, r: 0.22 },
    { x: 0.27, y: 0.62, r: 0.10 }, { x: 0.73, y: 0.62, r: 0.10 },
  ];
  for (const b of blobs) {
    const bx = b.x * W, by = b.y * H, br = b.r * H;
    const g = ctx2.createRadialGradient(bx, by, br * 0.05, bx, by, br);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx2.fillStyle = g;
    ctx2.beginPath(); ctx2.arc(bx, by, br, 0, Math.PI * 2); ctx2.fill();
  }
  // soft rim shading (slightly grayer bottom)
  const rim = ctx2.createLinearGradient(0, 0, 0, H);
  rim.addColorStop(0, 'rgba(255,255,255,0)');
  rim.addColorStop(0.7, 'rgba(210,220,235,0.10)');
  rim.addColorStop(1, 'rgba(160,175,200,0.28)');
  ctx2.fillStyle = rim;
  ctx2.fillRect(0, 0, W, H);
  cloudTex = new THREE.CanvasTexture(canvas);
  cloudTex.colorSpace = THREE.SRGBColorSpace;
  // NPOT canvas: disable mipmaps (NPOT mipmapping fails upload)
  cloudTex.generateMipmaps = false;
  cloudTex.minFilter = THREE.LinearFilter;
  return cloudTex;
}

const cloudEmitterId = 'weather-clouds';   // base prefix for all cloud covers
const rainEmitterId = 'weather-rain';
const CLOUD_ALTITUDES = [180, 260, 340];  // all well inside the 780-radius sky dome

let currentTier = 0;
let currentSlot = -1;
let initialized = false;

function originFor(pos) {
  // Cloud layer is a fixed world-height offset above the player.
  return { x: pos.x, y: pos.y + CLOUD_ALTITUDES[0], z: pos.z };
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
    texture: getCloudTexture(),
    blending: THREE.NormalBlending,
    maxParticles: CLOUD_MAX_PARTICLES,
    depthWrite: false,
    renderOrder: 12.5,
  };
}

function makeRainSpec(tier) {
  const spec = TIER_SPEC[tier];
  return {
    id: rainEmitterId,
    position: originFor(state.pos),
    rate: spec.rainRate,
    lifetime: spec.rainLifetime,
    size: [0.28, 0.52],
    alpha: 0.75,
    colorStart: 0x9cc3e2,
    colorEnd: 0x5a84a8,
    gravity: spec.rainGravity,
    drag: 0.0,
    spread: CLOUD_SPREAD * 0.9,
    speed: 0.3,
    direction: new THREE.Vector3(0, 1, 0),
    blending: THREE.NormalBlending,
    maxParticles: 220,
    depthWrite: false,
    renderOrder: 12.5,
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
      : originFor(state.pos);
    e.origin = { ref: null, x: o.x, y: o.y, z: o.z };
  }
}

function removeCloudEmitters() {
  for (const e of [...(ctx.particles || [])]) {
    if (e.id.startsWith(`${cloudEmitterId}-`)) removeEmitter(e.id);
  }
}

function cloudPresent(list) {
  return list.some(e => e.id.startsWith(`${cloudEmitterId}-`));
}

function applyTier(tier) {
  removeCloudEmitters();
  removeEmitter(rainEmitterId);
  if (tier === 0) return;
  const cloudCount = Math.min(CLOUD_MAX_PARTICLES, TIER_SPEC[tier].cloudCount);
  for (const [i, altitude] of CLOUD_ALTITUDES.entries()) {
    const cloud = addEmitter(makeCloudSpec(tier, altitude, i));
    if (cloud) {
      // fill the whole cover immediately (not just the spawn edge); ageByX
      // gives each cloud the age it would have if it had drifted from the
      // spawn edge, so the cover is already in steady state.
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
  }
}

function pickSlotTier(slotIndex) {
  const r = Math.random();
  if (r < 0.55) return r < 0.25 ? 0 : r < 0.42 ? 1 : 2;  // mostly clear/mild
  if (r < 0.80) return 2;
  return slotIndex % 2 === 0 ? 3 : 4;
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
    if (manualTier > 0 && !cloudPresent(ctx.particles || [])) applyTier(manualTier);
    return;
  }
  const slot = slotIndexForTime(state.ingameTime);
  if (slot !== currentSlot) {
    currentSlot = slot;
    const newTier = pickSlotTier(slot);
    if (newTier !== currentTier) {
      currentTier = newTier;
      applyTier(newTier);
    }
  }
  reanchor(cloudEmitterId);
  reanchor(rainEmitterId);
  // re-create emitters (e.g. after a map clear)
  if (currentTier > 0 && !cloudPresent(ctx.particles || [])) applyTier(currentTier);
}

/* Manual weather override — used by the F9 time/weather menu.
   When set, the tier is pinned (no slot-based re-pick). */
let manualTier = null;

export function setWeatherOverride(tier) {
  manualTier = tier;
  currentTier = tier;
  applyTier(tier);
  initialized = true;
}

export function clearWeatherOverride() {
  manualTier = null;
  currentSlot = slotIndexForTime(state.ingameTime);
  const newTier = pickSlotTier(currentSlot);
  currentTier = newTier;
  applyTier(newTier);
}

export function isWeatherOverride() {
  return manualTier !== null;
}
