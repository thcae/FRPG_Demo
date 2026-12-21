/* ====================================================================
   Ore Rocks — grouped clusters of low-poly rocks (Blender GLB).
   Iron plus silver / gold / mythril / adamantite, one group per type.
   Loaded once, cloned into THREE.Group instances placed in the map.
   ==================================================================== */
import * as THREE from 'three';
import { ctx, TIME_SCALE, INGAME_DAY_SECONDS } from './state.js';
import { loadGLB, applyStemBarkTexture } from './world.js';
import { setBox } from './hitbox3d.js';

/* ---- shared ---- */
const ROCK_HEIGHT = 1.7;
const HITBOX_RADIUS = 1.0;

// 5 cluster offsets per ore type (slightly staggered), around each cluster center.
const ORE_OFFSETS = [
  { dx: 0,  dz: 0,  yaw: 0.5,  scale: 1.0 },
  { dx: 4,  dz: -4, yaw: 1.9,  scale: 0.75 },
  { dx: -4, dz: 5,  yaw: 2.9,  scale: 1.25 },
  { dx: 5,  dz: 5,  yaw: 3.9,  scale: 0.9 },
  { dx: -2, dz: -4, yaw: 5.1,  scale: 0.65 },
];

function clusterDefs(center) {
  return ORE_OFFSETS.map(o => ({ x: center.x + o.dx, z: center.z + o.dz, yaw: o.yaw, scale: o.scale }));
}

// One config per rock type (placement data comes from the loaded map).
const ROCK_CONFIGS = [
  { name: 'iron', path: './models/iron_rock.glb', color: 0x9c7c4b, emissive: 0x000000 },
  { name: 'silver', path: './models/silver_rock.glb', color: 0xc6c9cc, emissive: 0x0a0a0c },
  { name: 'gold', path: './models/gold_rock.glb', color: 0xd9b23e, emissive: 0x2a1f00 },
  { name: 'mythril', path: './models/mythril_rock.glb', color: 0x7a9bd4, emissive: 0x0a1520 },
  { name: 'adamantite', path: './models/adamantite_rock.glb', color: 0x6f6f76, emissive: 0x0a0a0e },
  { name: 'coal', path: './models/coal_rock.glb', color: 0x292424, emissive: 0x000000 },
];

// Resolve a rock's placement list from a map entry: `defs` or a `center` (cluster offsets).
function resolveDefs(entry) {
  if (entry.defs) return entry.defs;
  if (entry.center) return clusterDefs(entry.center);
  return [];
}

// Compute a 3D box from the source model's actual bounding box.
function setOreBox(inst, source) {
  setBox(inst);
}

// Respawn queue: mined ore rocks reappear after one ingame day.
export function queueOreRockRespawn(name, def, baseMesh) {
  if (!ctx.treeRespawns) ctx.treeRespawns = [];
  ctx.treeRespawns.push({ type: `ore:${name}`, def, baseMesh, delay: INGAME_DAY_SECONDS });
}

function spawnOreRock(cfg, def, baseMesh) {
  const mesh = baseMesh ? baseMesh.clone(true) : buildFallbackRock(cfg.color, cfg.emissive);
  const inst = mesh;
  inst.position.set(def.x, -0.2 * def.scale, def.z);
  inst.rotation.y = def.yaw;
  inst.scale.setScalar(def.scale);
  setOreBox(inst, baseMesh || buildFallbackRock(cfg.color, cfg.emissive));
  inst.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return inst;
}

// Respawn mined ore rocks after their ingame-day delay.
export function updateOreRocks(dt) {
  const idt = dt * TIME_SCALE;
  if (!ctx.treeRespawns) return;
  for (let i = ctx.treeRespawns.length - 1; i >= 0; i--) {
    const r = ctx.treeRespawns[i];
    if (!r.type.startsWith('ore:')) continue;
    r.delay -= idt;
    if (r.delay <= 0) {
      const name = r.type.slice(4);
      const cfg = ROCK_CONFIGS.find(c => c.name === name);
      const group = ctx.ironRocks && name === 'iron' ? ctx.ironRocks : ctx.oreRocks?.[name];
      if (cfg && group) group.add(spawnOreRock(cfg, r.def, r.baseMesh));
      ctx.treeRespawns.splice(i, 1);
    }
  }
}

// simple low-poly fallback rock (only if the GLB failed to load)
function buildFallbackRock(oreColor, emissive) {
  const g = new THREE.Group();
  const rock = new THREE.MeshStandardMaterial({ color: 0x6b6567, roughness: 0.9, metalness: 0 });
  const ore = new THREE.MeshStandardMaterial({ color: oreColor, roughness: 0.3, metalness: 0.9, emissive });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 1.1, 7), rock);
  body.position.y = 0.55;
  body.castShadow = true;
  g.add(body);
  for (const [x, y, z, r] of [[0.3, 0.9, 0.3, 0.25], [-0.35, 0.75, 0.2, 0.3], [0, 1.05, -0.35, 0.22]]) {
    const chunk = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), ore);
    chunk.position.set(x, y, z);
    chunk.castShadow = true;
    g.add(chunk);
  }
  return g;
}

// Load one grouped cluster of rocks (all instances of one type, one THREE.Group).
async function loadRockGroup(cfg, entry) {
  const mesh = await loadGLB(cfg.path, ROCK_HEIGHT);
  if (mesh) await applyStemBarkTexture(mesh, './textures/stone.png', 1.0, /rockcluster/i);
  const defs = resolveDefs(entry);
  const group = new THREE.Group();
  group.name = `${cfg.name}_rocks`;

  for (const def of defs) {
    const clone = mesh ? mesh.clone(true) : null;
    const inst = clone || buildFallbackRock(cfg.color, cfg.emissive);
    inst.position.set(def.x, -0.2 * def.scale, def.z);
    inst.rotation.y = def.yaw;
    inst.scale.setScalar(def.scale);
    setOreBox(inst, mesh || buildFallbackRock(cfg.color, cfg.emissive));
    inst.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    group.add(inst);
  }

  ctx.scene.add(group);
  window[`__${cfg.name}Rocks`] = group;
  ctx.baseOreMeshes[cfg.name] = mesh;
  console.log('[engine]', cfg.name, 'rocks loaded:', defs.length, 'in one group');
  return group;
}

// Load and place every iron + ore cluster listed in the map.
export async function loadOreRocks(map) {
  const groups = {};
  for (const entry of (map.oreRocks || [])) {
    const cfg = ROCK_CONFIGS.find(c => c.name === entry.name);
    if (!cfg) { console.warn('[engine] ore rock unknown type:', entry.name); continue; }
    groups[cfg.name] = await loadRockGroup(cfg, entry);
  }

  ctx.ironRocks = groups.iron ?? null;
  for (const name of ['silver', 'gold', 'mythril', 'adamantite', 'coal']) ctx.oreRocks[name] = groups[name] ?? null;
}
