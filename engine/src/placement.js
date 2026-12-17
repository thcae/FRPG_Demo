/* ====================================================================
   Placement — build-menu items (hammer in hand / map editor) shown as a
   ghost, placed with LMB in free-mouse mode (mouse position) or in front
   of the player in pointer-lock (TAB) mode.
   Buildings snap to grid cells and stack onto support; models, chests,
   NPCs and enemies are placed free on the ground (no snapping).
   ==================================================================== */
import * as THREE from 'three';
import { ctx, state, MAP_SIZE, PLAYER_HEIGHT } from './state.js';
import { loadGLB } from './world.js';
import { GLTFLoader } from 'three/addons/GLTFLoader.js';
import { makeEnemy, makeNPC, makeChest } from './entities.js';
import { makeDoorInstance, DOOR_OPEN_ANGLE } from './doors.js';
import { setBox, setBoxMulti } from './hitbox3d.js';
import { attachOvenLabel } from './labels.js';

const TILE_SIZE = 2.0;
const CELL_EPS = 0.05;

export const BUILD_SPECS = {
  /* ---- buildings (snap to grid, stack on support) ---- */
  workbench:       { label: 'Crafting Table',  glb: './models/workbench.glb', snapTile: false, kind: 'building',   targetHeight: 1.4 },
  smithy_oven:     { label: 'Smithy Oven',     glb: './models/smithy_oven.glb', snapTile: false, kind: 'building',   targetHeight: 2.2 },
  tile_floor:      { label: 'Floor',           tile: 'Tile_Floor_Wood',  snapTile: true, kind: 'building' },
  tile_wall:       { label: 'Solid Wall',      tile: 'Tile_Wall_Wood',   snapTile: true, kind: 'building' },
  tile_window:     { label: 'Window Wall',     tile: 'Tile_Wall_Window', snapTile: true, kind: 'building' },
  tile_door:       { label: 'Door Wall',       tile: 'Tile_Wall_Door',   snapTile: true, kind: 'building' },
  prop_door:       { label: 'Door Prop',       tile: 'Prop_Door_Wood',   snapTile: true, kind: 'building' },
  tile_roof_slope: { label: 'Roof Slope',      tile: 'Tile_Roof_Slope',  snapTile: true, kind: 'building' },
  tile_corner:     { label: 'Corner Post',     tile: 'Tile_Corner_Post', snapTile: true, kind: 'building' },
  tile_stairs:     { label: 'Stairs',          tile: 'Tile_Stairs_Wood', snapTile: true, kind: 'building' },
  tile_gable:      { label: 'Roof Gable',      tile: 'Tile_Roof_Gable',  snapTile: true, kind: 'building' },
  /* ---- models (free placement on the ground) ---- */
  model_male:      { label: 'Male Base Model', glb: './models/fantasy_base_male.glb',  snapTile: false, kind: 'model', targetHeight: PLAYER_HEIGHT },
  model_female:    { label: 'Female Base Model', glb: './models/fantasy_base_female.glb', snapTile: false, kind: 'model', targetHeight: PLAYER_HEIGHT },
  model_player:    { label: 'Legacy Hero',     glb: './models/player.glb',             snapTile: false, kind: 'model', targetHeight: PLAYER_HEIGHT },
  /* ---- entities: chests (free placement on the ground) ---- */
  chest_normal:    { label: 'Chest',           glb: './models/chest.glb',              snapTile: false, kind: 'entity', chestType: 'normal', targetHeight: 1.0 },
  chest_loot:      { label: 'Loot Chest',      glb: './models/loot_chest.glb',         snapTile: false, kind: 'entity', chestType: 'loot',   targetHeight: 1.0 },
  /* ---- NPCs (free placement on the ground) ---- */
  npc_shop:        { label: 'Shopkeeper',      glb: './models/fantasy_base_male.glb',  snapTile: false, kind: 'npc',   role: 'shop',  targetHeight: PLAYER_HEIGHT },
  npc_quest:       { label: 'Questgiver',      glb: './models/fantasy_base_male.glb',  snapTile: false, kind: 'npc',   role: 'quest', targetHeight: PLAYER_HEIGHT },
  /* ---- enemies (free placement on the ground) ---- */
  enemy_rat:       { label: 'Rat',             glb: './models/rat.glb',                snapTile: false, kind: 'enemy', height: 0.55, targetHeight: 0.55 },
};

// Items that anchor to terrain/ground rather than stacking onto a tile below
// Floor is now allowed to stack on top of wall tiles (and other supports)
const GROUND_LEVEL_ITEMS = new Set();

// Items that are free-placed (no grid snap)
const FREE_PLACED_ITEMS = new Set(
  Object.entries(BUILD_SPECS)
    .filter(([, spec]) => spec.kind !== 'building')
    .map(([id]) => id)
);

const WALL_ITEMS = new Set(['tile_wall', 'tile_window', 'tile_door', 'tile_gable']);

let baseModels = {};
let tileHeights = {};
let tileTops = {};
let ghost = null;
let ghostItem = null;
let ghostValid = false;
let ghostCell = null;
let placementRotation = 0;
let footprint = null;

export function rotatePlacement(dir = 1) {
  if (!ghostItem) return 0;
  placementRotation = (placementRotation + dir * Math.PI / 2) % (Math.PI * 2);
  return placementRotation;
}

export function getPlacementRotation() { return placementRotation; }

const ghostMatValid = new THREE.MeshStandardMaterial({
  color: 0x58f2a0, transparent: true, opacity: 0.55, roughness: 0.6, metalness: 0.0,
  emissive: 0x1b5a2e, emissiveIntensity: 0.35, depthWrite: false,
});
const ghostMatInvalid = new THREE.MeshStandardMaterial({
  color: 0xf25858, transparent: true, opacity: 0.55, roughness: 0.6, metalness: 0.0,
  emissive: 0x5a1b1b, emissiveIntensity: 0.35, depthWrite: false,
});

export const mouseNdc = { x: 0, y: 0 };

function setGhostMaterial(mat) {
  if (!ghost) return;
  ghost.traverse((o) => {
    if (o.isMesh) {
      o.material = mat;
      o.castShadow = false;
      o.receiveShadow = false;
    }
  });
}

function cloneAsGhost(obj, valid = true) {
  const clone = obj.clone(true);
  const mat = valid ? ghostMatValid : ghostMatInvalid;
  clone.traverse((o) => {
    if (o.isMesh) {
      o.material = mat;
      o.castShadow = false;
      o.receiveShadow = false;
    }
  });
  return clone;
}

async function loadTileset() {
  const loader = new GLTFLoader();
  const gltf = await new Promise((res, rej) =>
    loader.load('./models/fantasy_wood_tileset.glb', res, undefined, rej)
  );
  const map = {};
  tileHeights = {};
  tileTops = {};

  for (const obj of gltf.scene.children) {
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    const w = box.max.x - box.min.x;
    const d = box.max.z - box.min.z;
    const h = box.max.y - box.min.y;

    // Shift the geometry locally: center X/Z around the origin and seat the
    // lowest vertex exactly at local y = 0. We move geometry (not object
    // position) so the placed/ghost instances at (x, y, z) keep the bottom
    // exactly at y. This avoids the floor/low tiles sinking below the ground.
    const dx = -(box.min.x + box.max.x) / 2;
    const dy = -box.min.y;
    const dz = -(box.min.z + box.max.z) / 2;
    obj.traverse((o) => {
      if (o.isMesh && o.geometry) {
        o.geometry.translate(dx, dy, dz);
      }
    });
    obj.position.set(0, 0, 0);
    obj.rotation.set(0, 0, 0);
    obj.updateMatrixWorld(true);

    map[obj.name] = { object: obj, width: w, depth: d, height: h };
    tileHeights[obj.name] = h;
    tileTops[obj.name] = h;
  }
  return map;
}

export async function preloadPlacementModels() {
  const workbench = await loadGLB('./models/workbench.glb', 1.4);
  const oven = await loadGLB('./models/smithy_oven.glb', 2.2);
  let tileset = null;
  try {
    tileset = await loadTileset();
  } catch (e) {
    console.warn('[placement] tileset load failed:', e);
  }
  const male = await loadGLB('./models/fantasy_base_male.glb', PLAYER_HEIGHT);
  const female = await loadGLB('./models/fantasy_base_female.glb', PLAYER_HEIGHT);
  const player = await loadGLB('./models/player.glb', PLAYER_HEIGHT);
  const chest = await loadGLB('./models/chest.glb', 1.0);
  const lootChest = await loadGLB('./models/loot_chest.glb', 1.0);
  const rat = await loadGLB('./models/rat.glb', 0.55);
  baseModels = {
    workbench, smithy_oven: oven, tileset,
    model_male: male, model_female: female, model_player: player,
    chest_normal: chest, chest_loot: lootChest,
    npc_shop: male, npc_quest: male,
    enemy_rat: rat,
  };
}


/* Register a hammer-placed workbench / smithy oven into the operational
   systems (ctx.workbenches / ctx.smithyOvens) so it opens the crafting / smithy
   panels, ticks jobs, and collides with the player. */
function registerWorkbenchOrOven(itemId, x, y, z, yaw = 0) {
  const spec = BUILD_SPECS[itemId];
  if (!spec || itemId !== 'workbench' && itemId !== 'smithy_oven') return null;
  const source = itemId === 'workbench' ? baseModels.workbench : baseModels.smithy_oven;
  if (!source) {
    console.warn('[placement] no model available for', itemId);
    return null;
  }
  const real = source.clone(true);
  real.traverse((o) => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
  });
  real.position.set(x, y, z);
  real.rotation.y = yaw;
  real.userData = { itemId, height: heightFor(itemId), top: topFor(itemId) };
  setBox(real);
  ctx.scene.add(real);
  if (itemId === 'workbench') {
    ctx.workbenches = ctx.workbenches || [];
    ctx.workbenches.push(real);
    window.__workbenches = ctx.workbenches;
  } else {
    ctx.smithyOvens = ctx.smithyOvens || [];
    ctx.smithyOvens.push(real);
    window.__smithyOvens = ctx.smithyOvens;
    attachOvenLabel(real);
  }
  return real;
}

function heightFor(itemId) {
  const spec = BUILD_SPECS[itemId];
  if (!spec) return 1;
  if (spec.glb) {
    const base = baseModels[itemId] || (spec.kind === 'npc' ? baseModels.model_male : null);
    if (!base) return spec.targetHeight || 1;
    const box = new THREE.Box3().setFromObject(base);
    return box.max.y - box.min.y;
  }
  const entry = baseModels.tileset && baseModels.tileset[spec.tile];
  return entry ? entry.height : 1;
}

function topFor(itemId) {
  return heightFor(itemId);
}

/* Target ring shown under the ghost — the exact spot where the model lands. */
function ensureFootprint() {
  if (!footprint) {
    const geo = new THREE.RingGeometry(0.85, 1.1, 40);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x58f2a0, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false,
    });
    footprint = new THREE.Mesh(geo, mat);
    footprint.rotation.x = -Math.PI / 2;
    footprint.visible = false;
    ctx.scene.add(footprint);
  }
  return footprint;
}
export function enterPlacement(itemId) {
  const spec = BUILD_SPECS[itemId];
  if (!spec) return false;
  exitPlacement();

  let source = null;
  if (spec.glb) {
    source = baseModels[itemId];
    if (!source && spec.kind === 'npc' && baseModels.model_male) {
      source = baseModels.model_male;
    }
  } else {
    const entry = baseModels.tileset && baseModels.tileset[spec.tile];
    source = entry ? entry.object : null;
  }
  if (!source) {
    console.warn('[placement] no model available for', itemId);
    return false;
  }

  ghost = cloneAsGhost(source, true);
  placementRotation = 0;
  ghost.rotation.y = placementRotation;
  ghost.scale.setScalar(1);
  ghostItem = itemId;
  ghostValid = true;
  state.placement = { itemId, valid: true };
  ctx.scene.add(ghost);
  ensureFootprint();
  return true;
}

export function exitPlacement() {
  if (ghost) {
    ctx.scene.remove(ghost);
    ghost = null;
    ghostItem = null;
  }
  state.placement = null;
  ghostValid = false;
  ghostCell = null;
  placementRotation = 0;
  if (footprint) footprint.visible = false;
}

export function isPlacementOpen() {
  return !!ghostItem;
}

function sampleGroundY(x, z) {
  if (typeof ctx.getGroundHeight === 'function') {
    const h = ctx.getGroundHeight(x, z);
    if (Number.isFinite(h)) return h;
  }
  if (ctx.terrain && typeof ctx.terrain.getHeightAt === 'function') {
    const h = ctx.terrain.getHeightAt(x, z);
    if (Number.isFinite(h)) return h;
  }
  return 0;
}

function groundPlaneHit(origin, dir, fallbackY = 0) {
  if (Math.abs(dir.y) < 1e-5) return null;
  const t = (fallbackY - origin.y) / dir.y;
  if (t < 0 || t > 60) return null;
  return new THREE.Vector3(origin.x + dir.x * t, fallbackY, origin.z + dir.z * t);
}

function snapCell(x, z) {
  return {
    x: Math.round(x / TILE_SIZE) * TILE_SIZE,
    z: Math.round(z / TILE_SIZE) * TILE_SIZE,
  };
}

function getAllPlacedObjects() {
  return [
    ...(ctx.placedBuildings || []),
    ...(ctx.workbenches || []),
    ...(ctx.smithyOvens || []),
  ];
}

/* Returns the highest top surface (inst.position.y + height) on the exact cell (x, z) */
function cellSupportTopY(x, z, groundY) {
  let highestY = groundY;
  for (const inst of getAllPlacedObjects()) {
    if (!inst || !inst.position) continue;
    const sameCell =
      Math.abs(inst.position.x - x) <= CELL_EPS &&
      Math.abs(inst.position.z - z) <= CELL_EPS;
    if (!sameCell) continue;

    const itemId = inst.userData && inst.userData.itemId;
    const h =
      (inst.userData && Number.isFinite(inst.userData.height) && inst.userData.height) ||
      (itemId ? heightFor(itemId) : 0);

    const topY = inst.position.y + h;
    if (topY > highestY) highestY = topY;
  }
  return highestY;
}

// Returns all non-building placed instances (models, chests, NPCs, enemies)
function getNonBuildingObjects() {
  const models = (ctx.placedModels || []).map(m => ({ inst: m, itemId: m.userData?.itemId }));
  const chests = (ctx.chests || []).map(c => ({ inst: c.group, itemId: c.type === 'loot' ? 'chest_loot' : 'chest_normal' }));
  const npcs = (ctx.npcs || []).map(n => ({ inst: n.group, itemId: n.role === 'shop' ? 'npc_shop' : 'npc_quest' }));
  const enemies = (ctx.editorEnemies || []).map(e => ({ inst: e.group, itemId: 'enemy_rat' }));
  return [...models, ...chests, ...npcs, ...enemies];
}

/* Prevents placing duplicate overlapping items at the exact same (x, z, y) */
function hasDuplicateAt(itemId, x, y, z) {
  for (const entry of getAllPlacedObjects()) {
    if (!entry || !entry.position) continue;
    const samePos =
      Math.abs(entry.position.x - x) <= CELL_EPS &&
      Math.abs(entry.position.z - z) <= CELL_EPS &&
      Math.abs(entry.position.y - y) <= 0.12;
    if (!samePos) continue;
    const otherId = entry.userData && entry.userData.itemId;
    if (otherId === itemId) return true;
  }
  for (const entry of getNonBuildingObjects()) {
    const inst = entry.inst;
    if (!inst || !inst.position) continue;
    const samePos =
      Math.abs(inst.position.x - x) <= CELL_EPS &&
      Math.abs(inst.position.z - z) <= CELL_EPS &&
      Math.abs(inst.position.y - y) <= 0.12;
    if (!samePos) continue;
    if (entry.itemId === itemId) return true;
  }
  return false;
}

export function updatePlacement(dt) {
  if (!ghostItem || !ghost) return;
  const spec = BUILD_SPECS[ghostItem];
  if (!spec) return;

  let aim = null;
  const grabbed = window.__ui && window.__ui.isGrabbed();

  if (grabbed) {
    const facing = new THREE.Vector3(Math.sin(state.camYaw), 0, Math.cos(state.camYaw));
    const dist = 3.2;
    const px = state.pos.x + facing.x * dist;
    const pz = state.pos.z + facing.z * dist;
    aim = new THREE.Vector3(px, sampleGroundY(px, pz), pz);
  } else {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(mouseNdc.x, mouseNdc.y), ctx.camera);

    // Intersect placed buildings first if present, otherwise ground plane
    const targets = getAllPlacedObjects();
    const hits = targets.length ? ray.intersectObjects(targets, true) : [];
    if (hits.length > 0 && hits[0].distance <= 60) {
      aim = hits[0].point.clone();
    } else {
      const approxGround = sampleGroundY(state.pos.x, state.pos.z);
      aim = groundPlaneHit(ray.ray.origin, ray.ray.direction.clone().normalize(), approxGround);
      if (!aim) {
        const facing = new THREE.Vector3(Math.sin(state.camYaw), 0, Math.cos(state.camYaw));
        const px = state.pos.x + facing.x * 3.2;
        const pz = state.pos.z + facing.z * 3.2;
        aim = new THREE.Vector3(px, sampleGroundY(px, pz), pz);
      }
    }
  }
  if (!aim) return;

  const bound = MAP_SIZE / 2 - 2;
  const clampedX = THREE.MathUtils.clamp(aim.x, -bound, bound);
  const clampedZ = THREE.MathUtils.clamp(aim.z, -bound, bound);

  const free = FREE_PLACED_ITEMS.has(ghostItem);
  let x, z, y, hasSupport = true;
  if (ghostItem === 'prop_door') {
    // Doors are only placeable inside a Door Wall (the door frame)
    const doorWalls = getAllPlacedObjects().filter(inst => inst.userData && inst.userData.itemId === 'tile_door');
    let nearest = null;
    let nearestDist = Infinity;
    for (const inst of doorWalls) {
      const d = Math.hypot(inst.position.x - aim.x, inst.position.z - aim.z);
      if (d < nearestDist) { nearestDist = d; nearest = inst; }
    }
    if (!nearest) {
      x = clampedX; z = clampedZ;
      y = sampleGroundY(x, z);
      hasSupport = false;
    } else {
      x = nearest.position.x;
      z = nearest.position.z;
      y = nearest.position.y;
      placementRotation = nearest.rotation.y || 0;
      hasSupport = true;
    }
  } else if (free) {
    x = clampedX;
    z = clampedZ;
    y = sampleGroundY(x, z);
  } else if (WALL_ITEMS.has(ghostItem)) {
    // Walls/gables sit on the cell edge (not the cell center) — the nearest
    // cell edge to the aim point, aligned along that edge. They sit on the
    // top of whatever supports the cell, or on the ground if nothing does.
    const cell = snapCell(clampedX, clampedZ);
    const half = TILE_SIZE / 2;
    const edges = [
      { axis: 'x', x: cell.x, z: cell.z + half, rot: 0 },
      { axis: 'x', x: cell.x, z: cell.z - half, rot: 0 },
      { axis: 'z', x: cell.x + half, z: cell.z, rot: Math.PI / 2 },
      { axis: 'z', x: cell.x - half, z: cell.z, rot: Math.PI / 2 },
    ];
    let bestEdge = edges[0];
    let bestEdgeDist = Infinity;
    for (const e of edges) {
      const d = Math.hypot(e.x - aim.x, e.z - aim.z);
      if (d < bestEdgeDist) { bestEdgeDist = d; bestEdge = e; }
    }
    x = bestEdge.x;
    z = bestEdge.z;
    placementRotation = bestEdge.rot;
    const groundY = sampleGroundY(x, z);
    // support: walls must sit on a floor — never on the ground. Find the
    // floor(s) occupying the same grid cell and sit on their top edge.
    let floorTop = 0;
    for (const inst of getAllPlacedObjects()) {
      if (!inst || !inst.position) continue;
      if (Math.abs(inst.position.x - cell.x) > CELL_EPS || Math.abs(inst.position.z - cell.z) > CELL_EPS) continue;
      const itemId = inst.userData && inst.userData.itemId;
      if (itemId !== 'tile_floor') continue;
      const h =
        (inst.userData && Number.isFinite(inst.userData.height) && inst.userData.height) ||
        heightFor(itemId);
      const t = inst.position.y + h;
      if (t > floorTop) floorTop = t;
    }
    if (floorTop > 1e-3) {
      // wall sits on the floor edge — the nearest floor top in the cell
      y = floorTop;
      hasSupport = true;
    } else {
      y = groundY;
      hasSupport = false;
    }
  } else {
    // Grid tiles: snap to the cell under the aim point and sit on the top of
    // whatever supports that cell. With no support they sit on the ground.
    const cell = snapCell(clampedX, clampedZ);
    x = cell.x;
    z = cell.z;
    const groundY = sampleGroundY(x, z);
    const sameCell = getAllPlacedObjects().filter(inst =>
      inst && inst.position &&
      Math.abs(inst.position.x - x) <= CELL_EPS &&
      Math.abs(inst.position.z - z) <= CELL_EPS
    );
    if (ghostItem === 'tile_floor') {
      // Floor may sit on the ground, or on top of a wall — aligned with the
      // floor below that the wall is sitting on (cell center + the wall top).
      const wallsNear = getAllPlacedObjects().filter(inst => {
        if (!inst || !inst.position) return false;
        const iid = inst.userData && inst.userData.itemId;
        if (!WALL_ITEMS.has(iid)) return false;
        // wall may sit at the edge of the cell, so match by distance to the cell center
        return Math.hypot(inst.position.x - cell.x, inst.position.z - cell.z) <= TILE_SIZE + CELL_EPS;
      });
      if (wallsNear.length) {
        // the floor below that the wall rests on
        const floorBelow = sameCell.find(inst => inst.userData && inst.userData.itemId === 'tile_floor');
        const floorX = floorBelow ? floorBelow.position.x : cell.x;
        const floorZ = floorBelow ? floorBelow.position.z : cell.z;
        let wallTop = 0;
        for (const w of wallsNear) {
          const iid = w.userData && w.userData.itemId;
          const h =
            (w.userData && Number.isFinite(w.userData.height) && w.userData.height) ||
            heightFor(iid);
          const t = w.position.y + h;
          if (t > wallTop) wallTop = t;
        }
        x = floorX;
        z = floorZ;
        y = wallTop > 1e-3 ? wallTop : groundY;
        hasSupport = true;
      } else {
        // Find a raised level coming from a neighbor cell (walkway extension).
        // This works even when the cell already contains a floor one floor
        // down — the new floor sits at the neighbor's elevated level.
        let adjacentLevel = null;
        const cellFloorCenters = [
          [cell.x + TILE_SIZE, cell.z], [cell.x - TILE_SIZE, cell.z],
          [cell.x, cell.z + TILE_SIZE], [cell.x, cell.z - TILE_SIZE],
        ];
        for (const [ncx, ncz] of cellFloorCenters) {
          for (const inst of getAllPlacedObjects()) {
            if (!inst || !inst.position) continue;
            const iid = inst.userData && inst.userData.itemId;
            if (iid !== 'tile_floor') continue;
            if (Math.abs(inst.position.x - ncx) > CELL_EPS || Math.abs(inst.position.z - ncz) > CELL_EPS) continue;
            if (inst.position.y > groundY + 1e-3) {
              adjacentLevel = adjacentLevel === null ? inst.position.y : Math.max(adjacentLevel, inst.position.y);
            }
          }
        }
        const floorHere = sameCell.some(inst => inst.userData && inst.userData.itemId === 'tile_floor');
        if (adjacentLevel !== null) {
          y = adjacentLevel;
          hasSupport = true;
        } else if (floorHere) {
          // floor already in the cell, no adjacent raised floor → never stack
          y = groundY;
          hasSupport = false;
        } else {
          y = groundY;
          hasSupport = true;
        }
      }
    } else {
      let supportTop = groundY;
      for (const inst of sameCell) {
        const itemId = inst.userData && inst.userData.itemId;
        const h =
          (inst.userData && Number.isFinite(inst.userData.height) && inst.userData.height) ||
          (itemId ? heightFor(itemId) : 0);
        const topY = inst.position.y + h;
        if (topY > supportTop) supportTop = topY;
      }
      y = supportTop;
      hasSupport = true;
    }
  }

  const valid = !hasDuplicateAt(ghostItem, x, y, z) && hasSupport;
  ghostValid = valid;
  ghostCell = { x, y, z };

  if (state.placement) {
    state.placement.valid = valid;
  }

  ghost.position.set(x, y, z);
  ghost.rotation.y = placementRotation;
  ghost.scale.setScalar(1);

  // target ring — exact landing spot under the ghost
  const ring = ensureFootprint();
  ring.position.set(x, y + 0.02, z);
  ring.visible = true;
  ring.material.color.set(valid ? 0x58f2a0 : 0xf25858);
  ring.material.opacity = 0.7 + 0.2 * Math.sin(state.frame * 0.25);

  setGhostMaterial(valid ? ghostMatValid : ghostMatInvalid);
  const activeMat = valid ? ghostMatValid : ghostMatInvalid;
  activeMat.opacity = 0.45 + 0.18 * Math.sin(state.frame * 0.25);
}

export function placeCurrent() {
  if (!ghostItem || !ghostCell || !ghostValid) return false;
  const spec = BUILD_SPECS[ghostItem];
  const { x, y, z } = ghostCell;

  // Free-placed kinds (models / chests / NPCs / enemies)
  if (spec.kind === 'model') {
    let source = baseModels[ghostItem];
    if (!source) return false;
    const real = source.clone(true);
    real.traverse((o) => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
    });
    real.position.set(x, y, z);
    real.rotation.y = placementRotation;
    real.userData = { itemId: ghostItem, kind: 'model', height: heightFor(ghostItem), top: topFor(ghostItem) };
    setBox(real);
    ctx.scene.add(real);
    ctx.placedModels = ctx.placedModels || [];
    ctx.placedModels.push(real);
    return true;
  }

  if (spec.kind === 'entity') {
    const def = { type: spec.chestType, pos: { x, z }, inventory: [] };
    makeChest(def).then(chest => {
      if (chest) { ctx.chests.push(chest); window.__chests = ctx.chests; }
    }).catch(() => {});
    return true;
  }

  if (spec.kind === 'npc') {
    const def = { name: spec.role === 'shop' ? 'Shopkeeper' : 'Questgiver', role: spec.role, gender: 'male', pos: { x, z }, lvl: 1, inventory: [] };
    makeNPC(def).then(npc => {
      if (npc) { ctx.npcs.push(npc); window.__npcs = ctx.npcs; }
    }).catch(() => {});
    return true;
  }

  if (spec.kind === 'enemy') {
    const def = { url: './models/rat.glb', height: 0.55, hp: 30, dex: 1.0, attackSpeedMod: 1.2, speed: 2.3, damage: 8, flee: true, attackRange: 2.0, detect: 16, lvl: 1, pos: { x, z }, inventory: [] };
    makeEnemy(def).then(enemy => {
      if (enemy) { ctx.editorEnemies.push(enemy); window.__editorEnemies = ctx.editorEnemies; }
    }).catch(() => {});
    return true;
  }

  // Workbench / smithy oven: register into the operational systems (panels,
  // job ticking, labels, collisions) instead of placedBuildings.
  if (ghostItem === 'workbench' || ghostItem === 'smithy_oven') {
    return !!registerWorkbenchOrOven(ghostItem, x, y, z, placementRotation);
  }

  // Buildings: clone the source model and register in placedBuildings (snapped)
  let source = null;
  if (spec.glb) {
    source = ghostItem === 'workbench' ? baseModels.workbench : baseModels.smithy_oven;
  } else {
    const entry = baseModels.tileset && baseModels.tileset[spec.tile];
    source = entry ? entry.object : null;
  }
  if (!source) return false;

  if (ghostItem === 'prop_door') {
    const entry = baseModels.tileset && baseModels.tileset[spec.tile];
    if (!entry) return false;
    const inst = makeDoorInstance(entry, x, y, z, placementRotation);
    return !!inst;
  }

  const real = source.clone(true);
  real.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  real.position.set(x, y, z);
  real.rotation.y = placementRotation;
  real.userData = {
    itemId: ghostItem,
    height: heightFor(ghostItem),
    top: topFor(ghostItem),
  };
  assignHitbox(real, ghostItem);

  ctx.scene.add(real);
  ctx.placedBuildings = ctx.placedBuildings || [];
  ctx.placedBuildings.push(real);
  return true;
}

/* ---- save / load helpers (map editor) ---- */

/* Clone the base source model for `itemId` and place an instance in the scene. */
export function loadBuilding(itemId, x, y, z, yaw = 0, open = false) {
  const spec = BUILD_SPECS[itemId];
  if (!spec) {
    console.warn('[placement] unknown itemId:', itemId);
    return null;
  }
  let source = null;
  if (spec.glb) {
    source = itemId === 'workbench' ? baseModels.workbench : baseModels.smithy_oven;
  } else {
    const entry = baseModels.tileset && baseModels.tileset[spec.tile];
    source = entry ? entry.object : null;
  }
  if (!source) return null;

  if (itemId === 'workbench' || itemId === 'smithy_oven') {
    return registerWorkbenchOrOven(itemId, x, y, z, yaw);
  }

  if (itemId === 'prop_door') {
    const entry = baseModels.tileset && baseModels.tileset[spec.tile];
    if (!entry) return null;
    const inst = makeDoorInstance(entry, x, y, z, yaw);
    if (open) {
      inst.userData.open = true;
      inst.userData.swing = DOOR_OPEN_ANGLE;
      inst.children[0].rotation.y = DOOR_OPEN_ANGLE;
      inst.userData.box = null;
    }
    return inst;
  }
  const inst = source.clone(true);
  inst.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  inst.position.set(x, y, z);
  inst.rotation.y = yaw;
  inst.userData = {
    itemId,
    height: heightFor(itemId),
    top: topFor(itemId),
  };
  assignHitbox(inst, itemId);
  ctx.scene.add(inst);
  ctx.placedBuildings = ctx.placedBuildings || [];
  ctx.placedBuildings.push(inst);
  return inst;
}

/* Load a model instance (male/female/player). */
export function loadModel(itemId, x, y, z, yaw = 0) {
  const spec = BUILD_SPECS[itemId];
  if (!spec || spec.kind !== 'model') return null;
  const source = baseModels[itemId];
  if (!source) {
    console.warn('[placement] model unavailable for', itemId);
    return null;
  }
  const inst = source.clone(true);
  inst.traverse((o) => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
  });
  inst.position.set(x, y, z);
  inst.rotation.y = yaw;
  inst.userData = { itemId, kind: 'model', height: heightFor(itemId), top: topFor(itemId) };
  setBox(inst);
  ctx.scene.add(inst);
  ctx.placedModels = ctx.placedModels || [];
  ctx.placedModels.push(inst);
  return inst;
}

/* Serialize the placed content into a map payload. */
export function serializeEditorMap(name, title = '', description = '') {
  const buildings = (ctx.placedBuildings || []).map(inst => ({
    itemId: inst.userData?.itemId || null,
    x: inst.position.x,
    y: inst.position.y,
    z: inst.position.z,
    yaw: inst.rotation.y,
    open: inst.userData?.itemId === 'prop_door' ? !!inst.userData.open : undefined,
  }));
  const models = (ctx.placedModels || []).map(inst => ({
    itemId: inst.userData?.itemId || null,
    x: inst.position.x,
    y: inst.position.y,
    z: inst.position.z,
    yaw: inst.rotation.y,
  }));
  const chests = (ctx.chests || []).map(chest => ({
    type: chest.type,
    pos: { x: chest.pos.x, z: chest.pos.z },
    inventory: chest.inventory.map(s => ({ id: s.id, count: s.count })),
  }));
  const npcs = (ctx.npcs || []).map(npc => ({
    id: npc.id,
    name: npc.name,
    role: npc.role,
    pos: { x: npc.pos.x, z: npc.pos.z },
    lvl: npc.lvl || 1,
    inventory: npc.inventory.map(s => ({ id: s.id, count: s.count, price: s.price || 0 })),
    quests: npc.quests ? [...npc.quests] : [],
    gender: npc.gender || 'male',
  }));
  const enemies = (ctx.editorEnemies || []).map(e => ({
    url: './models/rat.glb',
    height: e.height,
    hp: e.maxHp,
    dex: 1.0,
    attackSpeedMod: 1.2,
    speed: e.speed,
    damage: e.damage,
    flee: e.flee,
    attackRange: e.attackRange,
    detect: e.detect,
    lvl: e.lvl || 1,
    pos: { x: e.pos.x, z: e.pos.z },
    inventory: e.inventory.map(s => ({ id: s.id, count: s.count, chance: s.chance ?? 100 })),
  }));
  const firs = (ctx.firTrees?.children || []).map(inst => ({
    x: inst.position.x,
    z: inst.position.z,
    yaw: inst.rotation.y,
    scale: inst.userData?.targetScale || 1,
  }));
  const oaks = (ctx.oakTrees?.children || []).map(inst => ({
    x: inst.position.x,
    z: inst.position.z,
    yaw: inst.rotation.y,
    scale: inst.userData?.targetScale || 1,
  }));
  const rocks = (ctx.rocks?.children || []).map(inst => ({
    x: inst.position.x,
    z: inst.position.z,
    yaw: inst.rotation.y,
    scale: inst.scale.x,
  }));
  const oreRocks = [];
  const collectOre = (group, name) => {
    if (!group) return;
    const defs = (group.children || []).map(inst => ({
      x: inst.position.x,
      z: inst.position.z,
      yaw: inst.rotation.y,
      scale: inst.scale.x,
    }));
    if (defs.length) oreRocks.push({ name, defs });
  };
  collectOre(ctx.ironRocks, 'iron');
  for (const name of ['silver', 'gold', 'mythril', 'adamantite', 'coal']) collectOre(ctx.oreRocks?.[name], name);
  const workbenches = (ctx.workbenches || []).map(inst => ({
    x: inst.position.x,
    z: inst.position.z,
    yaw: inst.rotation.y,
    scale: inst.scale.x,
  }));
  const smithyOvens = (ctx.smithyOvens || []).map(inst => ({
    x: inst.position.x,
    z: inst.position.z,
    yaw: inst.rotation.y,
    scale: inst.scale.x,
  }));
  return {
    name,
    title: title || name,
    description: description || '',
    spawn: { x: 0, z: 0 },
    placedBuildings: buildings,
    models,
    chests,
    npcs,
    enemies,
    firs,
    oaks,
    rocks,
    oreRocks,
    workbenches,
    smithyOvens,
  };
}

/* Load a map payload (produced by serializeEditorMap) into the editor. */
export function loadEditorBuildings(map) {
  const defs = map?.placedBuildings || [];
  for (const d of defs) {
    if (!d || !d.itemId) continue;
    loadBuilding(d.itemId, d.x || 0, d.y || 0, d.z || 0, d.yaw || 0, !!d.open);
  }
  return defs.length;
}

/* Load editor-placed models (GLB models). */
export function loadEditorModels(map) {
  const defs = map?.models || [];
  for (const d of defs) {
    if (!d || !d.itemId) continue;
    loadModel(d.itemId, d.x || 0, d.y || 0, d.z || 0, d.yaw || 0);
  }
  return defs.length;
}

/* Load editor-placed chests (via makeChest — reused by the chest system). */
export async function loadEditorChests(map) {
  const defs = map?.chests || [];
  let loaded = 0;
  for (const d of defs) {
    if (!d) continue;
    const chest = await makeChest(d);
    if (chest) {
      ctx.chests.push(chest);
      loaded++;
    }
  }
  window.__chests = ctx.chests;
  return loaded;
}

/* Load editor-placed NPCs (via makeNPC — reused by the NPC system). */
export async function loadEditorNPCs(map) {
  const defs = map?.npcs || [];
  let loaded = 0;
  for (const d of defs) {
    if (!d || !d.role) continue;
    const npc = await makeNPC(d);
    if (npc) {
      ctx.npcs.push(npc);
      loaded++;
    }
  }
  window.__npcs = ctx.npcs;
  return loaded;
}

/* Load editor-placed enemies (via makeEnemy — stored separately). */
export async function loadEditorEnemies(map) {
  const defs = map?.enemies || [];
  let loaded = 0;
  for (const d of defs) {
    if (!d || !d.pos) continue;
    const enemy = await makeEnemy(d);
    if (enemy) {
      ctx.editorEnemies.push(enemy);
      loaded++;
    }
  }
  window.__editorEnemies = ctx.editorEnemies;
  return loaded;
}

/* Remove editor-placed non-building items (models and enemies). */
export function clearEditorNonBuildings() {
  for (const inst of ctx.placedModels || []) ctx.scene.remove(inst);
  ctx.placedModels = [];
  for (const e of ctx.editorEnemies || []) {
    ctx.scene.remove(e.group);
    if (e.labelEl) e.labelEl.remove();
  }
  ctx.editorEnemies = [];
  window.__editorEnemies = [];
}

/* ==================================================================
   3D hitboxes for placed buildings (hammer-built / map editor).
   - workbench / smithy oven: 3D box from the GLB bounding box
   - tileset tiles: 3D box from the tileset entry dims (seated at origin)
   - floor: normal per-tile 3D box (walkable — stands on the tile top)
   - prop_door: already handled by makeDoorInstance
   ================================================================== */
function assignHitbox(inst, itemId) {
  if (!inst || !itemId) return;
  if (itemId === 'tile_door') {
    // 3 hitboxes: top slab + left/right sides, leaving a hole in the
    // bottom middle (sized to the Door Prop panel that sits in the
    // doorway).
    const tileset = baseModels.tileset || {};
    const wall = tileset['Tile_Wall_Door'];
    const door = tileset['Prop_Door_Wood'];
    if (!wall || !door) { setBox(inst); return; }
    const wallW = wall.width || 3.0;
    const wallH = wall.height || 0.28;
    const wallD = wall.depth || 2.0;
    const doorW = door.width || 2.16;
    const doorD = door.depth || 0.832;
    const doorH = door.height || 0.1175;
    const holeHalfW = doorW / 2;
    const holeHalfD = doorD / 2;
    const wallHalfW = wallW / 2;
    const sideHx = (wallHalfW - holeHalfW) / 2;
    const sideCx = (wallHalfW + holeHalfW) / 2;
    const defs = [
      { cx: -sideCx, cz: 0, hx: sideHx, hz: wallD / 2, bottomLocal: 0, height: wallH },
      { cx:  sideCx, cz: 0, hx: sideHx, hz: wallD / 2, bottomLocal: 0, height: wallH },
      { cx: 0, cz: 0, hx: holeHalfW, hz: holeHalfD, bottomLocal: doorH, height: wallH - doorH },
    ];
    setBoxMulti(inst, defs);
    return;
  }
  setBox(inst);
}
