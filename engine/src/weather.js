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
import { makeCloudLayer, updateCloudLayer, setCloudLayerProps, mulberry32 } from './shaders/clouds.js';
import { makeRainMaterial } from './shaders/rain_shader.js';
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
  3: { cloudCount: 95,  cloudSize: [150, 250], cloudAlpha: 0.68, cloudColor: 0xc6d3e2, rainRate: 1360,  rainGravity: 80, rainLifetime: [2.5, 4.0] },
  4: { cloudCount: 130, cloudSize: [170, 280], cloudAlpha: 0.74, cloudColor: 0x9fb0c4, rainRate: 3680,  rainGravity: 96, rainLifetime: [2.5, 4.2] },
  5: { cloudCount: 160, cloudSize: [185, 300], cloudAlpha: 0.80, cloudColor: 0x5d6f86, rainRate: 5120,  rainGravity: 104, rainLifetime: [2.6, 4.4] },
};

// ---- shader cloud layer (replaces particle cloud emitters) ----
const CLOUD_TIER_PROPS = {
  0: { opacity: 0.00, coverage: 0.90, color: 0xffffff, scale: 1.00 },
  1: { opacity: 0.70, coverage: 0.76, color: 0xf2f7fc, scale: 1.15 },
  2: { opacity: 0.82, coverage: 0.66, color: 0xdde6f0, scale: 1.40 },
  3: { opacity: 0.92, coverage: 0.55, color: 0xc6d3e2, scale: 1.65 },
  4: { opacity: 0.98, coverage: 0.50, color: 0x9fb0c4, scale: 1.95 },
  5: { opacity: 1.00, coverage: 0.42, color: 0x667790, scale: 2.30 },
};
let cloudLayers = null;

function ensureCloudLayers() {
  if (cloudLayers) return cloudLayers;
  const shared = ctx.sky?.lighting?.shared;
  cloudLayers = [];
  for (const altitude of CLOUD_ALTITUDES) {
    const layer = makeCloudLayer(shared, { altitude, size: MAP_SIZE * 1.6, count: 12, coverage: 0.66, opacity: 0.0, tint: 0xdde6f0 });   // 4x the area of the cover (2x linear span, more clusters)
    ctx.scene.add(layer);
    cloudLayers.push(layer);
  }
  return cloudLayers;
}

function pinCloudLayers() {
  // Keep the cloud cover anchored to the player so it stays around you
  // no matter where you look or move — the drift-wrap logic stays local.
  const layers = ensureCloudLayers();
  const p = state.pos;
  for (const layer of layers) {
    layer.position.set(p.x, 0, p.z);
  }
  return layers;
}

function updateCloudLayers(tier) {
  const layers = pinCloudLayers();
  const props = CLOUD_TIER_PROPS[tier] ?? CLOUD_TIER_PROPS[0];
  for (const layer of layers) {
    setCloudLayerProps(layer, { opacity: props.opacity, tint: props.color, scale: props.scale * 2 });   // worse tiers get bigger clouds (~2x max)
  }
}

function clearCloudLayers() {
  if (cloudLayers) for (const l of cloudLayers) l.visible = false;
}

const rainEmitterId = 'weather-rain';
const mistEmitterId = 'weather-mist';
const wetEmitterId = 'weather-wet';
const CLOUD_ALTITUDES = [180, 260, 340];  // all well inside the 780-radius sky dome

let currentTier = 0;
let currentSlot = -1;
let initialized = false;

function sampleCloudPosition() {
  // Rain origin: pick ANY live cloud cluster (the same cluster the shader layer
  // draws) and spawn drops just under its mass. All visible rain clouds are
  // eligible, not only the nearest few — so rain falls from every cloud.
  const layers = ensureCloudLayers();
  const candidates = [];
  for (const layer of layers) {
    if (!layer.visible) continue;
    const ox = layer.position.x, oz = layer.position.z;
    for (const c of layer.userData.clusters) {
      candidates.push({ x: c.group.position.x + ox, y: c.group.position.y, z: c.group.position.z + oz });
    }
  }
  if (candidates.length === 0) return null;
  const p = candidates[Math.floor(Math.random() * candidates.length)];
  const jitter = 55;
  return {
    x: p.x + (Math.random() * 2 - 1) * jitter,
    y: p.y - (25 + Math.random() * 20),
    z: p.z + (Math.random() * 2 - 1) * jitter,
  };
}

function makeRainSpec(tier) {
  const spec = TIER_SPEC[tier];
  const rate = tier === 3 ? 1360 : tier === 5 ? 5120 : 3680;   // drops/sec — 4x the original rate
  const gravity = tier === 3 ? 80 : tier === 5 ? 104 : 96;   // 4x the original gravity — accelerate twice as fast again
  const lifetime = tier === 3 ? [4.6, 5.2] : tier === 5 ? [4.4, 5.0] : [4.6, 5.4];
  return {
    id: rainEmitterId,
    position: { x: state.pos.x, y: 180, z: state.pos.z },
    originSampler: sampleCloudPosition,
    material: makeRainMaterial(ctx.sky?.lighting?.shared, { uScale: 1.0, uMaxPoint: 64.0, uColor: 0xd8e0e8 }),
    rate,
    lifetime,
    size: [0.08, 0.15],
    alpha: 0.9,
    colorStart: 0xd8e0e8,
    colorEnd: 0x6f7e90,
    gravity,
    drag: 0.0,
    spreadX: 55, spreadY: 14, spreadZ: 55,
    spread: 55,
    speed: 5.2,
    direction: new THREE.Vector3(1, -1, 0),  // fall with wind lean, same direction as cloud drift (+x)
    uniformVelocity: true,  // all drops fall the same way
    fadeIn: 0.18,
    blending: THREE.NormalBlending,
    maxParticles: tier === 3 ? 14400 : 22400,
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
      maxParticles: tier === 3 ? 12800 : 16800,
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

function reanchor(emitterId) {
  // No-op: rain now spawns from live cloud clusters (originSampler),
  // so there is no static origin to re-pin.
}

function removeCloudEmitters() {
  for (const e of [...(ctx.particles || [])]) {
    if (e.id.startsWith('weather-clouds-')) removeEmitter(e.id);
  }
}


/* -------------------------------------------------------------------
   Lightning storm — tier 5. A jagged procedural bolt descends from the
   cloud layer to the ground (fully procedural shader), with a bright
   flash, impact sparks/haze/ripple fired through the particle system,
   and a brief point light at the impact. The bolt is billboarded toward
   the camera.
   ------------------------------------------------------------------- */
import { makeBoltMaterial } from './shaders/lightning_shader.js';

const LIGHTNING_ALTITUDE = 200;
const LIGHTNING_WIDTH = 3.4;   // bolt plane width (world units)
const LIGHTNING_HEIGHT = 210;  // bolt span: ground -> cloud layer (world units)

const boltSparksId = 'weather-bolt-sparks';
const boltHazeId = 'weather-bolt-haze';

let activeBolts = [];
let nextBoltAt = 0.8;

function makeSparkSpec(anchor) {
  return {
    id: boltSparksId,
    position: { x: anchor.x, y: GROUND_Y + 0.05, z: anchor.z },
    rate: 300,                    // sparks/sec, one-shot burst
    duration: 0.4,
    lifetime: [0.3, 0.6],
    size: [0.07, 0.20],
    alpha: 1.0,
    colorStart: 0xe8f2ff,
    colorEnd: 0x6fa8ff,
    gravity: 42,
    drag: 0.05,
    spread: 1.0,
    speed: 5.2,
    direction: new THREE.Vector3(0, 1, 0),
    spreadX: 0.55, spreadY: 0.4, spreadZ: 0.55,
    texture: getPetalTexture(),
    fadeIn: 0.04,
    blending: THREE.AdditiveBlending,
    maxParticles: 380,
    depthWrite: false,
    renderOrder: 13.2,
  };
}

function makeHazeSpec(anchor) {
  return {
    id: boltHazeId,
    position: { x: anchor.x, y: GROUND_Y + 0.3, z: anchor.z },
    rate: 22,
    duration: 1.2,
    lifetime: [0.9, 1.5],
    size: [1.4, 2.6],
    alpha: 0.30,
    colorStart: 0xcfe4ff,
    colorEnd: 0x7fa8d8,
    gravity: 2.0,
    drag: 1.15,
    spread: 2.5,
    speed: 1.2,
    direction: new THREE.Vector3(0, 1, 0),
    texture: getSpriteTexture(),
    fadeIn: 0.35,
    blending: THREE.AdditiveBlending,
    maxParticles: 90,
    depthWrite: false,
    renderOrder: 13.15,
  };
}

function spawnBolt() {
  const pos = state.pos;
  const spread = 55 + Math.random() * 40;
  const ang = Math.random() * Math.PI * 2;
  const ax = pos.x + Math.cos(ang) * spread;
  const az = pos.z + Math.sin(ang) * spread;
  const anchorDist = Math.hypot(ax - pos.x, az - pos.z);
  const seed = Math.random() * 1000;
  const parentShared = ctx.sky?.lighting?.shared;
  const geo = new THREE.PlaneGeometry(LIGHTNING_WIDTH, LIGHTNING_HEIGHT);
  const mat = makeBoltMaterial(parentShared, { seed, coreWidth: 0.075 + Math.random() * 0.02 });
  const bolt = new THREE.Mesh(geo, mat);
  bolt.renderOrder = 13;
  bolt.frustumCulled = false;
  bolt.position.set(ax, LIGHTNING_HEIGHT / 2, az);
  bolt.rotation.y = Math.atan2(ctx.camera.position.x - ax, ctx.camera.position.z - az);
  ctx.scene.add(bolt);

  // brief point light at the impact (bright flash on the surrounding ground)
  const light = new THREE.PointLight(0xd8e6ff, 0, 150, 2);
  light.position.set(ax, GROUND_Y + 1.5, az);
  ctx.scene.add(light);

  // flat expanding ripple ring at the impact point
  const rippleMat = new THREE.MeshBasicMaterial({
    map: getRippleTexture(), transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, color: 0xdfefff,
  });
  const ripple = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), rippleMat);
  ripple.rotation.x = -Math.PI / 2;
  ripple.position.set(ax, GROUND_Y + 0.06, az);
  ripple.renderOrder = 13.05;
  ripple.frustumCulled = false;
  ripple.scale.set(3, 3, 1);
  ctx.scene.add(ripple);

  // spark + haze particle bursts
  const sparks = addEmitter(makeSparkSpec({ x: ax, z: az }));
  const haze = addEmitter(makeHazeSpec({ x: ax, z: az }));

  // feed the shared shader-lighting system a strike (drives clouds + dome)
  try { ctx.sky?.lighting?.lightningStrike(ax, az, 1.0); } catch (e) {}

  activeBolts.push({
    bolt, light, ripple,
    life: 0, impactLife: 0,
    duration: 0.55,            // bolt fade window
    impactDuration: 1.3,        // ripple fade window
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
    const t = b.life / b.duration;
    // flicker: bright right at the start, then a fast decay
    const flash = t < 0.18
      ? (Math.random() < 0.18 ? 0.35 : 1.0)
      : Math.max(0, 0.72 * (1 - (t - 0.18) / 0.82));
    b.bolt.material.uniforms.uBoltIntensity.value = flash;
    b.bolt.material.uniforms.uTime.value = (b.bolt.material.uniforms.uTime.value ?? 0) + dt;
    b.light.intensity = Math.max(0, 140 * (1 - Math.min(1, b.life / b.duration)));
    // ripple ring: expand while fading
    const rt = Math.min(1, b.impactLife / 0.5);
    b.ripple.material.opacity = Math.max(0, 0.62 * (1 - rt));
    b.ripple.scale.set(3 + rt * 22, 3 + rt * 22, 1);
    if (b.life >= b.duration && b.impactLife >= b.impactDuration) {
      ctx.scene.remove(b.bolt, b.light, b.ripple);
      b.bolt.geometry.dispose();
      b.bolt.material.dispose();
      b.ripple.geometry.dispose();
      b.ripple.material.dispose();
      activeBolts.splice(i, 1);
    }
  }
}

function clearLightning() {
  for (const b of activeBolts) {
    ctx.scene.remove(b.bolt, b.light, b.ripple);
    b.bolt.geometry.dispose();
    b.bolt.material.dispose();
    b.ripple.geometry.dispose();
    b.ripple.material.dispose();
  }
  activeBolts = [];
  removeEmitter(boltSparksId);
  removeEmitter(boltHazeId);
  nextBoltAt = 0;
}


function applyTier(tier, keepExisting = false) {
  removeCloudEmitters();
  removeEmitter(rainEmitterId);
  removeEmitter(mistEmitterId);
  removeEmitter(wetEmitterId);
  // shader cloud layer: opacity/coverage by tier (no spawning/prepopulate)
  updateCloudLayers(tier);
  if (tier === 0) return;
  if (tier >= 3) {
    // drop the anchor — the sampler reads live cluster positions
    addEmitter(makeRainSpec(tier));
  }
}

function removeDeadCloudEmitters() {
  // Shader cloud layers have no emitters; particle clouds are gone.
  for (const e of [...(ctx.particles || [])]) {
    if (e.id.startsWith('weather-clouds-')) removeEmitter(e.id);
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
  clearCloudLayers();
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
    reanchor(rainEmitterId);
    reanchor(mistEmitterId);
    reanchor(wetEmitterId);
    removeDeadCloudEmitters();
    const hasRain = (ctx.particles || []).some((e) => e.id === rainEmitterId);
    if (manualTier >= 3 && !hasRain) addEmitter(makeRainSpec(manualTier));
    if (manualTier === 0) {
      removeEmitter(rainEmitterId);
      clearCloudLayers();
    }
    updateLightning(dt);
    if (cloudLayers) {
      pinCloudLayers();
      const t = ctx.sky?.lighting?.time ?? 0;
      for (const l of cloudLayers) updateCloudLayer(l, dt, t);
    }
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
  removeDeadCloudEmitters();
  reanchor(rainEmitterId);
  reanchor(mistEmitterId);
  reanchor(wetEmitterId);
  // re-create emitters only if missing (e.g. after a map clear) —
  // re-adding every frame would wiping out the particle buffer each tick.
  const hasRain = (ctx.particles || []).some((e) => e.id === rainEmitterId);
  if (currentTier >= 3 && !hasRain) addEmitter(makeRainSpec(currentTier));
  if (currentTier === 0) {
    removeEmitter(rainEmitterId);
    clearCloudLayers();
  }
  updateLightning(dt);
  if (cloudLayers) {
    pinCloudLayers();
    const t = ctx.sky?.lighting?.time ?? 0;
    for (const l of cloudLayers) updateCloudLayer(l, dt, t);
  }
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
