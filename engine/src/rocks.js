/* ====================================================================
   Rocks — a grouped cluster of 5 low-poly rocks (Blender GLB).
   Loaded once, cloned into a THREE.Group and placed in the map.
   ==================================================================== */
import * as THREE from 'three';
import { ctx, TIME_SCALE, INGAME_DAY_SECONDS } from './state.js';
import { loadGLB, applyStemBarkTexture } from './world.js';
import { setBox } from './hitbox3d.js';

/* ---- rock definitions come from the loaded map ---- */

export const ROCK_HEIGHT = 1.7;

/* ---- hitbox base radius ---- */
export const HITBOX_RADIUS = 1.0;

/* ---- respawn queue: mined rocks reappear after one ingame day ---- */
// Compute a 3D box from the source model's actual bounding box.
function setRockBox(inst, source) {
  setBox(inst);
}

export function queueRockRespawn(def, baseMesh) {
  if (!ctx.treeRespawns) ctx.treeRespawns = [];
  ctx.treeRespawns.push({ type: 'rock', def, baseMesh, delay: INGAME_DAY_SECONDS });
}

function spawnRock(inst_def, baseMesh) {
  const mesh = baseMesh ? baseMesh.clone(true) : buildFallbackRock();
  const inst = mesh;
  inst.position.set(inst_def.x, -0.2 * inst_def.scale, inst_def.z);
  inst.rotation.y = inst_def.yaw;
  inst.scale.setScalar(inst_def.scale);
  setRockBox(inst, mesh || buildFallbackRock());
  inst.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return inst;
}

// Respawn mined rocks after their ingame-day delay.
export function updateRocks(dt) {
  const group = ctx.rocks;
  if (!group) return;
  const idt = dt * TIME_SCALE;
  if (ctx.treeRespawns) {
    for (let i = ctx.treeRespawns.length - 1; i >= 0; i--) {
      const r = ctx.treeRespawns[i];
      if (r.type !== 'rock') continue;
      r.delay -= idt;
      if (r.delay <= 0) {
        group.add(spawnRock(r.def, r.baseMesh));
        ctx.treeRespawns.splice(i, 1);
      }
    }
  }
}

// Place the rock cluster from the loaded map in the scene.
export async function loadRocks(map) {
  const defs = map.rocks || [];
  const mesh = await loadGLB('./models/rock.glb', ROCK_HEIGHT);
  if (mesh) await applyStemBarkTexture(mesh, './textures/stone.png', 1.0, /rockcluster/i);
  const group = new THREE.Group();
  group.name = 'rocks';

  for (const def of defs) {
    const clone = mesh ? mesh.clone(true) : null;
    const inst = clone || buildFallbackRock();
    inst.position.set(def.x, -0.2 * def.scale, def.z);
    inst.rotation.y = def.yaw;
    inst.scale.setScalar(def.scale);
    setRockBox(inst, mesh || buildFallbackRock());
    inst.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    group.add(inst);
  }

  ctx.scene.add(group);
  ctx.rocks = group;
  ctx.baseRockMesh = mesh;
  window.__rocks = group;
  console.log('[engine] rocks loaded:', defs.length, 'in one group');
}

// simple low-poly fallback rock (only if the GLB failed to load)
function buildFallbackRock() {
  const g = new THREE.Group();
  const rock = new THREE.MeshStandardMaterial({ color: 0x6b6567, roughness: 0.9, metalness: 0 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x4f4a4e, roughness: 0.95, metalness: 0 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 1.1, 7), rock);
  body.position.y = 0.55;
  body.castShadow = true;
  const shard = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.55, 5), dark);
  shard.position.set(0.45, 0.35, 0.1);
  shard.rotation.z = 0.5;
  shard.castShadow = true;
  g.add(body, shard);
  return g;
}
