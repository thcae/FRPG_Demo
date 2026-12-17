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

// cloud altitude and spread; clouds drift horizontally above the player
const CLOUD_SPREAD = 60;
const CLOUD_BASE_SPEED = 3.5;  // wind drift speed (units/sec) at the lowest cover
const CLOUD_SPEED_STEP = 1.0;  // each cover is a bit faster the higher it is
const CLOUD_RATE = [1.5, 2.5, 4.0, 5.5]; // particles/sec per tier
const CLOUD_MAX_PARTICLES = 2000;

const TIER_SPEC = {
  0: { cloudRate: 0,  cloudSize: [0, 0],  cloudAlpha: 0,   cloudColor: 0xffffff, rainRate: 0,   rainGravity: 0,  rainLifetime: null },
  1: { cloudRate: CLOUD_RATE[0], cloudSize: [14, 26], cloudAlpha: 0.55, cloudColor: 0xf2f7fc, rainRate: 0,   rainGravity: 0,  rainLifetime: null },
  2: { cloudRate: CLOUD_RATE[1], cloudSize: [18, 32], cloudAlpha: 0.62, cloudColor: 0xdde6f0, rainRate: 0,   rainGravity: 0,  rainLifetime: null },
  3: { cloudRate: CLOUD_RATE[2], cloudSize: [18, 34], cloudAlpha: 0.68, cloudColor: 0xc6d3e2, rainRate: 45,  rainGravity: 22, rainLifetime: [2.5, 4.0] },
  4: { cloudRate: CLOUD_RATE[3], cloudSize: [20, 38], cloudAlpha: 0.74, cloudColor: 0x9fb0c4, rainRate: 130, rainGravity: 24, rainLifetime: [2.5, 4.2] },
};

/* Puffy cloud sprite: soft cluster of blobs drawn once, reused by every cloud particle. */
let cloudTex = null;
function getCloudTexture() {
  if (cloudTex) return cloudTex;
  const W = 256, H = 160;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx2 = canvas.getContext('2d');
  // Keep the blob cluster inside the shader's circular mask (radius 0.5)
  // so the puffy silhouette survives the soft-edge cut.
  const blobs = [
    { x: 0.5, y: 0.5, r: 0.40 }, { x: 0.32, y: 0.56, r: 0.26 }, { x: 0.68, y: 0.56, r: 0.26 },
    { x: 0.40, y: 0.36, r: 0.24 }, { x: 0.60, y: 0.36, r: 0.24 }, { x: 0.5, y: 0.44, r: 0.34 },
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
const CLOUD_ALTITUDES = [400, 700, 1000, 1300, 1600];  // spacing 300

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
  return { x: -MAP_SIZE / 2 - 20, y: altitude, z: 0 };
}

function makeCloudSpec(tier, altitude, index) {
  const spec = TIER_SPEC[tier];
  const speed = CLOUD_BASE_SPEED + index * CLOUD_SPEED_STEP;
  const lifetime = [(MAP_SIZE * 10) / speed - 15, (MAP_SIZE * 10) / speed + 20]; // 10x crossing time at that speed
  return {
    id: `${cloudEmitterId}-${altitude}`,
    position: cloudOrigin(altitude),
    rate: spec.cloudRate,
    lifetime: lifetime,
    size: spec.cloudSize,
    alpha: spec.cloudAlpha,
    colorStart: spec.cloudColor,
    colorEnd: spec.cloudColor,
    gravity: 0,
    drag: 0,
    spreadX: 30,              // slight x scatter at spawn (left edge)
    spreadY: 14,              // vertical thickness of the cover
    spreadZ: MAP_SIZE * 10,       // spans 10x the map width on both sides
    speed: speed,
    direction: new THREE.Vector3(1, 0.02, 0),
    uniformVelocity: true, // singular cover: all clouds drift in unison
    fadeIn: 5.0,   // smooth fade in over the first seconds
    sizeGrowth: 0.30,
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
  const tierRate = TIER_SPEC[tier].cloudRate;
  for (const [i, altitude] of CLOUD_ALTITUDES.entries()) {
    const cloud = addEmitter(makeCloudSpec(tier, altitude, i));
    if (cloud) {
      const prepopulateCount = Math.min(
        CLOUD_MAX_PARTICLES,
        Math.round(tierRate * 2400) // fill the whole cover, not just the spawn edge
      );
      cloud.prepopulate(prepopulateCount, {
        x0: -MAP_SIZE * 5,
        x1: MAP_SIZE * 5,
        y: altitude,
        ySpread: 14,
        z0: -MAP_SIZE * 5,
        z1: MAP_SIZE * 5,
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
