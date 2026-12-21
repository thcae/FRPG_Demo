/* ====================================================================
   Oak Trees — a grouped cluster of 5 low-poly oak trees (Blender GLB).
   Loaded once, cloned into a THREE.Group and placed in the map.
   ==================================================================== */
import * as THREE from 'three';
import { ctx, state, TIME_SCALE, INGAME_DAY_SECONDS } from './state.js';
import { loadGLB, applyStemBarkTexture, applyLeafColors } from './world.js';
import { setBox } from './hitbox3d.js';

/* ---- oak tree definitions come from the loaded map ---- */

export const OAK_HEIGHT = 5.0;

/* ---- growth ---- */
export const GROW_START = 0.15;   // small seed size as a fraction of final scale
export const GROW_TIME = 3600;  // ingame seconds to reach full size — one ingame hour (3600 ingame s = 900 real s)

/* ---- hitbox base radius (trunk only) ---- */
export const HITBOX_RADIUS = 0.5;

/* ---- respawn queue: cut-down trees regrow after a delay ---- */
// trunk-only box: the player should not enter the tree's canopy.
function setTrunkBox(inst, radius) {
  const dims = { hx: radius, hz: radius, height: 2.0, cx: 0, cz: 0, bottomLocal: 0 };
  inst.userData.dims = dims;
  setBox(inst, dims, inst.scale.x);
}

export function queueOakRespawn(def, baseMesh) {
  if (!ctx.treeRespawns) ctx.treeRespawns = [];
  ctx.treeRespawns.push({ type: 'oak', def, baseMesh, delay: INGAME_DAY_SECONDS });
}

function spawnOakTree(inst_def, baseMesh) {
  const mesh = baseMesh ? baseMesh.clone(true) : buildFallbackOakTree();
  const inst = mesh;
  // max growth is ~25% higher than the original, with small per-tree variation
  const targetScale = inst_def.scale * 1.25 * (0.85 + Math.random() * 0.3);
  inst.position.set(inst_def.x, 0, inst_def.z);
  inst.rotation.y = inst_def.yaw;
  inst.userData.targetScale = targetScale;
  inst.userData.growth = 0;
  inst.userData.delay = Math.random() * 4;
  inst.userData.birthTime = state.ingameTime + inst.userData.delay;
  inst.scale.setScalar(targetScale * GROW_START);
  setTrunkBox(inst, HITBOX_RADIUS);
  inst.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return inst;
}

export function updateOakTrees(dt, group) {
  if (!group) return;
  const idt = dt * TIME_SCALE;  // ingame seconds

  // process pending respawns
  if (ctx.treeRespawns) {
    for (let i = ctx.treeRespawns.length - 1; i >= 0; i--) {
      const r = ctx.treeRespawns[i];
      if (r.type !== 'oak') continue;
      r.delay -= idt;
      if (r.delay <= 0) {
        const inst = spawnOakTree(r.def, r.baseMesh);
        group.add(inst);
        ctx.treeRespawns.splice(i, 1);
      }
    }
  }
  for (const inst of group.children) {
    if (inst.userData.birthTime === undefined) inst.userData.birthTime = state.ingameTime + (inst.userData.delay || 0);
    const t = Math.max(0, Math.min(1, (state.ingameTime - inst.userData.birthTime) / GROW_TIME));
    inst.userData.growth = t;
    const s = inst.userData.targetScale * (GROW_START + (1 - GROW_START) * t);
    inst.scale.setScalar(s);
    setTrunkBox(inst, HITBOX_RADIUS);
  }
}

// Place the oak cluster from the loaded map in the scene.
export async function loadOakTrees(map) {
  const defs = map.oaks || [];
  const mesh = await loadGLB('./models/oak_tree.glb', OAK_HEIGHT);
  if (mesh) await applyStemBarkTexture(mesh, './textures/bark_oak.png', 1.0);
  if (mesh) applyLeafColors(mesh, { 'leaf_dark': 0x2c4a24, 'leaf': 0x44603a, 'leaf_light': 0x5e7a44 });
  const group = new THREE.Group();
  group.name = 'oak_trees';

  for (const def of defs) {
    const clone = mesh ? mesh.clone(true) : null;
    const inst = clone || buildFallbackOakTree();
    inst.position.set(def.x, 0, def.z);
    inst.rotation.y = def.yaw;
    inst.userData.targetScale = def.scale;
    inst.userData.growth = 0;
    inst.userData.delay = Math.random() * 4;
    inst.userData.birthTime = state.ingameTime + inst.userData.delay;
    inst.scale.setScalar(def.scale * GROW_START);
    setTrunkBox(inst, HITBOX_RADIUS);
    inst.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    group.add(inst);
  }

  ctx.scene.add(group);
  ctx.oakTrees = group;
  ctx.baseOakMesh = mesh;
  window.__oakTrees = group;
  console.log('[engine] oak trees loaded:', defs.length, 'in one group');
}

// simple low-poly fallback oak tree (only if the GLB failed to load)
function buildFallbackOakTree() {
  const g = new THREE.Group();
  const bark = new THREE.MeshStandardMaterial({ color: 0x4a331f, roughness: 0.85, metalness: 0 });
  const leaf = new THREE.MeshStandardMaterial({ color: 0x44603a, roughness: 0.75, metalness: 0 });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, 2.0, 7), bark);
  trunk.position.y = 1.0;
  trunk.castShadow = true;
  const canopy = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4, 0), leaf);
  canopy.position.y = 3.6;
  canopy.castShadow = true;
  g.add(trunk, canopy);
  return g;
}
