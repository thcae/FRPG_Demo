/* ====================================================================
   Fire — reusable fire effect: billboard flame shader + particle pair.

   A single fire = one camera-facing flame billboard (procedural flame
   shader from shaders/fire_shader.js) plus an optional paired particle
   emitter set (embers / smoke / sparks) via the reusable particle
   system.

   Presets:
     torch       — small, quiet: embers + occasional smoke
     campfire    — large, lively: embers + smoke + sparks
     oven        — low, steady: embers + short smoke plume
     enemy-burn  — attached to an actor: sparks + smoke, flame follows
     flame-fall  — area/vertical flame: cluster of flames + rising sparks

   Usage:
     spawnFire(presetOrSpec, positionOrRef, overrides) -> handle
     updateFire(dt, camera)  — called each frame
     disposeFire(id) / clearFires()

   The handle carries the flame billboard + emitters so systems can
   attach/detach it independently.
   =============================================================== */
import * as THREE from 'three';
import { ctx } from './state.js';
import { addFireFlame, updateFireFlame, disposeFireFlame, makeFireMaterial } from './shaders/fire_shader.js';
import { addEmitter, removeEmitter } from './particles.js';

/* ---- registry ---- */
const fires = [];

function nextId() { return `fire-${Math.random().toString(36).slice(2, 8)}`; }

/* ---- presets ---- */
const PRESETS = {
  torch: {
    scale: [0.40, 0.95],
    positionOffset: [0, 0, 0],
    intensity: 1.0, flicker: 0.85, wobble: 0.65,
    embers: { rate: 26, lifetime: [1.4, 2.6], size: [0.10, 0.22], speed: 1.35, spread: 0.05, colorStart: 0xffb347, colorEnd: 0xff4a0a },
    smoke: { rate: 5, lifetime: [3.0, 5.0], size: [0.45, 0.85], speed: 0.55, spread: 0.22, alpha: 0.30 },
  },
  campfire: {
    scale: [0.95, 1.9],
    intensity: 1.15, flicker: 0.9, wobble: 0.75,
    embers: { rate: 55, lifetime: [1.2, 2.4], size: [0.12, 0.30], speed: 1.9, spread: 0.28, colorStart: 0xffc15a, colorEnd: 0xff4a0a },
    smoke: { rate: 14, lifetime: [2.6, 4.6], size: [0.6, 1.1], speed: 0.75, spread: 0.4, alpha: 0.34 },
    sparks: { rate: 30, lifetime: [0.4, 0.9], size: [0.09, 0.20], speed: 6.0, spread: 0.35, colorStart: 0xffdf7b, colorEnd: 0xff7a1a },
  },
  oven: {
    scale: [0.55, 1.05],
    intensity: 1.0, flicker: 0.9, wobble: 0.55,
    embers: { rate: 38, lifetime: [1.4, 2.6], size: [0.10, 0.24], speed: 1.45, spread: 0.18, colorStart: 0xffc15a, colorEnd: 0xff4a0a },
    smoke: { rate: 8, lifetime: [2.6, 4.4], size: [0.5, 0.9], speed: 0.62, spread: 0.3, alpha: 0.32 },
  },
  'enemy-burn': {
    scale: [0.75, 1.7],
    positionOffset: [0, 0.55, 0],   // flame sits across the actor's torso
    intensity: 1.05, flicker: 0.9, wobble: 0.6,
    follow: true,
    embers: { rate: 45, lifetime: [1.2, 2.3], size: [0.11, 0.26], speed: 1.7, spread: 0.42, colorStart: 0xffdf7b, colorEnd: 0xff4a0a },
    smoke: { rate: 18, lifetime: [2.0, 3.6], size: [0.55, 0.95], speed: 0.62, spread: 0.5, alpha: 0.36 },
    sparks: { rate: 26, lifetime: [0.3, 0.7], size: [0.07, 0.16], speed: 5.5, spread: 0.30, colorStart: 0xffe29b, colorEnd: 0xff8a1a },
  },
  'flame-fall': {
    scale: [0.85, 2.3],
    intensity: 1.15, flicker: 0.95, wobble: 0.85,
    cluster: 7,                             // flames across the impact area
    clusterRadius: 1.6,
    embers: { rate: 80, lifetime: [1.6, 2.9], size: [0.12, 0.30], speed: 2.3, spread: 1.0, colorStart: 0xffc15a, colorEnd: 0xff4a0a },
    smoke: { rate: 16, lifetime: [2.4, 4.2], size: [0.6, 1.1], speed: 0.7, spread: 0.9, alpha: 0.36 },
    sparks: { rate: 55, lifetime: [0.4, 0.8], size: [0.09, 0.22], speed: 6.5, spread: 0.8, colorStart: 0xffdf7b, colorEnd: 0xff7a1a },
  },
};

/* ---- particle spec builders shared with the particle system ---- */
function emberSpec(p) {
  const base = {
    rate: p.rate ?? 40,
    lifetime: p.lifetime ?? [1.4, 2.6],
    size: p.size ?? [0.10, 0.22],
    alpha: p.alpha ?? 1.0,
    colorStart: p.colorStart ?? 0xffc15a,
    colorEnd: p.colorEnd ?? 0xff4a0a,
    gravity: -1.2,          // embers drift up
    drag: 0.25,
    spread: p.spread ?? 0.2,
    spreadX: p.spread ?? 0.2, spreadY: 0.05, spreadZ: p.spread ?? 0.2,
    speed: p.speed ?? 1.5,
    direction: new THREE.Vector3(0, 1, 0),
    blending: THREE.AdditiveBlending,
    texture: undefined,     // soft dot from particles.js
    fadeIn: 0.18,
  };
  return { ...base, id: `embers-${Math.random().toString(36).slice(2, 8)}` };
}

function smokeSpec(p) {
  const base = {
    rate: p.rate ?? 8,
    lifetime: p.lifetime ?? [2.6, 4.4],
    size: p.size ?? [0.5, 0.9],
    alpha: p.alpha ?? 0.32,
    colorStart: 0x7a7a7a,
    colorEnd: 0x2c2c2c,
    gravity: -1.35,
    drag: 0.28,
    spread: p.spread ?? 0.3,
    spreadX: p.spread ?? 0.3, spreadY: 0.06, spreadZ: p.spread ?? 0.3,
    speed: p.speed ?? 0.6,
    direction: new THREE.Vector3(0, 1, 0),
    blending: THREE.NormalBlending,
    sizeGrowth: 1.4,
    fadeIn: 0.35,
  };
  return { ...base, id: `smoke-${Math.random().toString(36).slice(2, 8)}` };
}

function sparkSpec(p) {
  const base = {
    rate: p.rate ?? 30,
    lifetime: p.lifetime ?? [0.3, 0.8],
    size: p.size ?? [0.09, 0.20],
    alpha: p.alpha ?? 1.0,
    colorStart: p.colorStart ?? 0xffdf7b,
    colorEnd: p.colorEnd ?? 0xff7a1a,
    gravity: 2.6,
    drag: 0.05,
    spread: p.spread ?? 0.4,
    spreadX: p.spread ?? 0.4, spreadY: 0.10, spreadZ: p.spread ?? 0.4,
    speed: p.speed ?? 6.0,
    direction: new THREE.Vector3(0, 1, 0),
    blending: THREE.AdditiveBlending,
    fadeIn: 0.12,
  };
  return { ...base, id: `sparks-${Math.random().toString(36).slice(2, 8)}` };
}

/* ---- fire spec normalization ---- */
function normalizeSpec(presetOrSpec, overrides = {}) {
  if (typeof presetOrSpec === 'string') {
    if (!PRESETS[presetOrSpec]) throw new Error(`Unknown fire preset: ${presetOrSpec}`);
    return { preset: presetOrSpec, ...PRESETS[presetOrSpec], ...overrides };
  }
  return { preset: presetOrSpec.preset ?? 'custom', ...presetOrSpec, ...overrides };
}

/* ---- main API ---- */
export function spawnFire(presetOrSpec, positionOrRef, overrides = {}) {
  if (!ctx.scene) return null;
  const spec = normalizeSpec(presetOrSpec, overrides);
  const followRef = spec.follow ? (positionOrRef?.object ?? positionOrRef) : null;
  const position = followRef ? null : resolvePosition(positionOrRef);

  const handle = {
    id: nextId(),
    spec,
    flames: [],
    emitters: [],
    followRef,
    origin: null,
  };

  // flame billboard(s): single, or a radial cluster for flame-fall
  const isCluster = !!spec.cluster;
  const count = Math.max(1, spec.cluster ?? 1);
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + Math.random() * 0.5;
    const radius = (spec.clusterRadius ?? 0.6) * (0.55 + Math.random() * 0.45);
    const offX = isCluster ? Math.cos(angle) * radius : 0;
    const offZ = isCluster ? Math.sin(angle) * radius : 0;
    const sx = (spec.scale?.[0] ?? 0.8) * (isCluster ? (0.6 + Math.random() * 0.45) : 1.0);
    const sy = (spec.scale?.[1] ?? 1.4) * (isCluster ? (0.55 + Math.random() * 0.5) : 1.0);
    const pos = followRef
      ? { x: 0, y: 0, z: 0 }
      : { x: (position.x ?? 0) + offX, y: (position.y ?? 0), z: (position.z ?? 0) + offZ };
    const mat = makeFireMaterial({}, {
      uIntensity: spec.intensity ?? 1.0,
      uFlicker: spec.flicker ?? 0.85,
      uWobble: spec.wobble ?? 0.65,
      uSeed: Math.random() * 100,
    });
    const flame = addFireFlame(ctx.scene, {
      position: [pos.x, pos.y + (spec.positionOffset?.[1] ?? 0), pos.z],
      scale: [sx, sy, 1.0],
      material: mat,
    });
    handle.flames.push(flame);
  }

  // paired particle emitters — origin driven by a sampler so the area
  // (flame-fall cluster) and actor-follow (enemy-burn) spread correctly.
  const clusterRadius = spec.clusterRadius ?? 0.6;
  const followHeight = spec.positionOffset?.[1] ?? 0.4;

  const samplerFor = (kind) => {
    if (followRef) {
      return () => {
        const base = followRef.position ?? followRef;
        return {
          x: base.x,
          y: base.y + followHeight + 0.05,
          z: base.z,
        };
      };
    }
    if (spec.cluster) {
      return () => {
        const ang = Math.random() * Math.PI * 2;
        const r = Math.random() * clusterRadius;
        const base = position ?? { x: 0, y: 0, z: 0 };
        return {
          x: base.x + Math.cos(ang) * r,
          y: (base.y ?? 0) + 0.12,
          z: base.z + Math.sin(ang) * r,
        };
      };
    }
    return () => ({
      x: (position?.x ?? 0) + (Math.random() - 0.5) * (spec.embers?.spread ?? 0.2) * 2,
      y: (position?.y ?? 0) + 0.10,
      z: (position?.z ?? 0) + (Math.random() - 0.5) * (spec.embers?.spread ?? 0.2) * 2,
    });
  };

  if (spec.embers) {
    const s = emberSpec(spec.embers);
    s.originSampler = samplerFor('embers');
    const e = addEmitter(s);
    if (e) handle.emitters.push(e);
  }
  if (spec.smoke) {
    const s = smokeSpec(spec.smoke);
    s.originSampler = samplerFor('smoke');
    const e = addEmitter(s);
    if (e) handle.emitters.push(e);
  }
  if (spec.sparks) {
    const s = sparkSpec(spec.sparks);
    s.originSampler = samplerFor('sparks');
    const e = addEmitter(s);
    if (e) handle.emitters.push(e);
  }

  handle.origin = followRef ? { follow: followRef } : { pos: position };
  fires.push(handle);
  ctx.fires = ctx.fires || [];
  ctx.fires.push(handle);
  return handle;
}

function resolvePosition(ref) {
  const pos = ref?.position ?? ref;
  return {
    x: pos?.x ?? 0,
    y: (pos?.y ?? 0) + (ref?.height ? ref.height : 0),
    z: pos?.z ?? 0,
  };
}

export function updateFire(dt, camera) {
  const time = ctx.clock?.elapsedTime ?? 0;
  for (let i = fires.length - 1; i >= 0; i--) {
    const f = fires[i];
    if (!ctx.scene) { fires.splice(i, 1); continue; }

    // follow actor: shift follow flame group
    if (f.followRef) {
      const r = f.followRef;
      const base = r.position ?? r.object?.position ?? r;
      for (const flame of f.flames) {
        const h = flame.mesh.scale.y;
        if (!flame.mesh.parent || flame.mesh.parent !== ctx.scene) continue;
        flame.mesh.position.set(
          (base.x ?? 0) + (f.spec.positionOffset?.[0] ?? 0),
          (base.y ?? 0) + (f.spec.positionOffset?.[1] ?? 0) + h * 0.5,
          (base.z ?? 0) + (f.spec.positionOffset?.[2] ?? 0),
        );
      }
    }

    for (const flame of f.flames) {
      const intensity = (f.spec.intensity ?? 1.0) * (0.82 + 0.18 * Math.sin(time * 1.3 + (flame.mesh.position.x % 4)));
      updateFireFlame(flame, {
        time, camera,
        intensity,
        flicker: f.spec.flicker,
        wobble: f.spec.wobble,
      });
    }
  }
}

export function disposeFire(id) {
  const i = fires.findIndex(f => f.id === id);
  if (i === -1) return false;
  const f = fires[i];
  fires.splice(i, 1);
  ctx.fires = ctx.fires?.filter(h => h.id !== id) ?? [];
  for (const flame of f.flames) disposeFireFlame(flame);
  for (const e of f.emitters) removeEmitter(e.id);
  return true;
}

export function clearFires() {
  for (const f of [...fires]) disposeFire(f.id);
}

/* ---- status helpers for external systems ---- */
export function getFire(id) { return fires.find(f => f.id === id) ?? null; }

export function listFires() { return fires.slice(); }
