/* ====================================================================
   Flame Wall — active fire skill: choose 2 ground points and create a
   wall of fire along the segment between them. Damages enemies touching it.
   Flame handles are reused from fire.js; emitters are disposed on expiry.
   ==================================================================== */
import * as THREE from 'three';
import { ctx, state, FLAME_WALL_DURATION, FLAME_WALL_RADIUS, FLAME_WALL_COOLDOWN, FLAME_WALL_DAMAGE, FLAME_WALL_TICK, flameWallMaxLength } from './state.js';
import { spawnFire, disposeFire } from './fire.js';
import { mouseNdc, sampleGroundY } from './placement.js';
import { selectedSlot } from './ui.js';
import { killEnemyBody } from './entities.js';
import { notify } from './resources.js';


export function isFlameWallTargeting() { return !!state.flameWallTargeting; }

export function cancelFlameWallTargeting() { state.flameWallTargeting = null; }

/* ---- targeting ---- */
export function activateFlameWall() {
  if (state.attackCd > 0) return false;
  state.flameWallTargeting = { points: [] };
  return true;
}

function groundHit(clientX, clientY) {
  if (!ctx.camera) return null;
  const ndc = new THREE.Vector2((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(ndc, ctx.camera);
  const o = raycaster.ray.origin, d = raycaster.ray.direction;
  if (Math.abs(d.y) < 1e-5) return null;
  const t = (0 - o.y) / d.y;
  if (t < 0 || t > 80) return null;
  return { x: o.x + d.x * t, z: o.z + d.z * t };
}

export function beginFlameWallPoint(clientX, clientY) {
  if (!state.flameWallTargeting) return false;
  const hit = groundHit(clientX, clientY);
  if (!hit) return false;
  const pts = state.flameWallTargeting.points;
  pts.push(hit);
  if (pts.length >= 2) {
    placeFlameWall();
    state.flameWallTargeting = null;
  }
  return true;
}

/* ---- targeting preview (first point -> mouse hover) ---- */
let previewGroup = null;
let previewLine = null;
let previewRing = null;
let previewEnd = null;

function makeRing(color) {
  const geo = new THREE.RingGeometry(0.38, 0.55, 32);
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 15;
  mesh.frustumCulled = false;
  return mesh;
}

function mouseGroundHit() {
  if (!ctx.camera) return null;
  const ndc = new THREE.Vector2(mouseNdc.x, mouseNdc.y);
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(ndc, ctx.camera);
  const o = raycaster.ray.origin, d = raycaster.ray.direction;
  if (Math.abs(d.y) < 1e-5) return null;
  const t = (0 - o.y) / d.y;
  if (t < 0 || t > 80) return null;
  return { x: o.x + d.x * t, z: o.z + d.z * t };
}

function ensurePreview() {
  if (previewGroup) return;
  previewGroup = new THREE.Group();
  previewLine = new THREE.Line(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3)),
    new THREE.LineBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.95, depthTest: false }),
  );
  previewLine.frustumCulled = false;
  previewLine.renderOrder = 15;
  previewRing = makeRing(0xffb64a);
  previewEnd = makeRing(0xffe98f);
  previewGroup.add(previewLine, previewRing, previewEnd);
  if (ctx.scene) ctx.scene.add(previewGroup);
}

function cleanupPreview() {
  if (!previewGroup) return;
  if (ctx.scene) ctx.scene.remove(previewGroup);
  previewGroup.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) o.material.dispose();
  });
  previewGroup = null; previewLine = null; previewRing = null; previewEnd = null;
}

export function updateFlameWallPreview() {
  const t = state.flameWallTargeting;
  if (!t || t.points.length === 0) { cleanupPreview(); return; }
  const a = t.points[0];
  let end = mouseGroundHit();
  if (!end) { cleanupPreview(); return; }
  const maxLen = flameWallMaxLength();
  const dir = { x: end.x - a.x, z: end.z - a.z };
  const d = Math.hypot(dir.x, dir.z);
  if (d > maxLen) {
    dir.x *= maxLen / d;
    dir.z *= maxLen / d;
    end = { x: a.x + dir.x, z: a.z + dir.z };
  }
  ensurePreview();
  const ay = sampleGroundY(a.x, a.z) + 0.06;
  const ey = sampleGroundY(end.x, end.z) + 0.06;
  previewRing.position.set(a.x, ay, a.z);
  previewEnd.position.set(end.x, ey, end.z);
  const pos = previewLine.geometry.attributes.position;
  pos.set([a.x, ay, a.z, end.x, ey, end.z], 0);
  pos.needsUpdate = true;
}

/* ---- wall placement ---- */
function distToSegment(p, a, b) {
  const px = p.x, pz = p.z;
  const abx = b.x - a.x, abz = b.z - a.z;
  const abLen = Math.hypot(abx, abz);
  if (abLen < 1e-6) return Math.hypot(p.x - a.x, p.z - a.z);
  const t = Math.max(0, Math.min(1, ((px - a.x) * abx + (pz - a.z) * abz) / (abLen * abLen)));
  const cx = a.x + abx * t, cz = a.z + abz * t;
  return Math.hypot(px - cx, pz - cz);
}

function placeFlameWall() {
  const pts = state.flameWallTargeting.points;
  let a = pts[0], b = pts[1];
  const maxLen = flameWallMaxLength();
  const rawDir = { x: b.x - a.x, z: b.z - a.z };
  const rawDist = Math.hypot(rawDir.x, rawDir.z);
  if (rawDist > maxLen) {
    rawDir.x *= maxLen / rawDist;
    rawDir.z *= maxLen / rawDist;
    b = { x: a.x + rawDir.x, z: a.z + rawDir.z };
  }
  const dist = Math.hypot(b.x - a.x, b.z - a.z);
  if (dist < 0.5) {
    state.flameWallTargeting = null;
    return null;
  }
  const segCount = Math.max(2, Math.ceil(dist / 1.2));
  const handles = [];
  for (let i = 0; i <= segCount; i++) {
    const t = i / segCount;
    const x = a.x + (b.x - a.x) * t;
    const z = a.z + (b.z - a.z) * t;
    const h = spawnFire('flame-fall', { x, y: 0, z }, {
      cluster: 1,
      clusterRadius: 0.2,
      scale: [0.45, 1.15],
      intensity: 1.15,
      flicker: 0.95,
      wobble: 0.7,
      embers: { rate: 45, lifetime: [1.2, 2.4], size: [0.10, 0.24], speed: 2.0, spread: 0.5, colorStart: 0xffc15a, colorEnd: 0xff4a0a },
      sparks: { rate: 20, lifetime: [0.3, 0.7], size: [0.08, 0.18], speed: 5.5, spread: 0.5, colorStart: 0xffdf7b, colorEnd: 0xff7a1a },
    });
    if (h) handles.push(h);
  }
  const wall = {
    flames: handles,
    a, b,
    remaining: FLAME_WALL_DURATION,
    duration: FLAME_WALL_DURATION,
    tick: 0,
  };
  state.flameWalls.push(wall);
  state.attackCd = FLAME_WALL_COOLDOWN;
  const slot = selectedSlot();
  state.slotCooldown[slot] = { remaining: FLAME_WALL_COOLDOWN, total: FLAME_WALL_COOLDOWN };
  return wall;
}

/* ---- per-frame tick: damage enemies touching the wall ---- */
export function updateFlameWall(dt) {
  for (let i = state.flameWalls.length - 1; i >= 0; i--) {
    const wall = state.flameWalls[i];
    wall.remaining -= dt;
    wall.tick -= dt;
    if (wall.tick <= 0 && ctx.enemy) {
      const d = distToSegment(ctx.enemy.pos ?? ctx.enemy, wall.a, wall.b);
      if (d < FLAME_WALL_RADIUS) {
        ctx.enemy.hp = Math.max(0, ctx.enemy.hp - FLAME_WALL_DAMAGE);
        notify(`<span class="toast-kind">🔥</span> Flame Wall — ${FLAME_WALL_DAMAGE} damage`, true);
        if (ctx.enemy.hp <= 0) {
          killEnemyBody(ctx.enemy);
        }
      }
      wall.tick = FLAME_WALL_TICK;
    }
    if (wall.remaining <= 0) {
      for (const h of wall.flames) disposeFire(h.id);
      state.flameWalls.splice(i, 1);
    }
  }
}

/* ---- cleanup ---- */
export function clearFlameWalls() {
  for (const wall of state.flameWalls) for (const h of wall.flames) disposeFire(h.id);
  state.flameWalls = [];
}
