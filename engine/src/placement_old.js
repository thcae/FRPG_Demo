/* ====================================================================
   Placement — build-menu items (hammer in hand) shown as a ghost,
   placed with LMB in free-mouse mode (mouse position) or in front of
   the player in pointer-lock (TAB) mode. Snaps to nearby buildings
   and sits on ground height or on top of existing tile/building types.
   ==================================================================== */
import * as THREE from 'three';
import { ctx, state } from './state.js';
import { loadGLB } from './world.js';
import { GLTFLoader } from 'three/addons/GLTFLoader.js';
import { MAP_SIZE } from './state.js';

const TILE_SIZE = 2.0;
const SNAP_DIST = 2.6;

/* build item specs: which GLB / named tileset object. Heights/top are
   computed from the loaded geometry (real bounding boxes), not hard-coded. */
export const BUILD_SPECS = {
  workbench:   { label: 'Crafting Table', glb: './models/workbench.glb', snapTile: false },
  smithy_oven: { label: 'Smithy Oven', glb: './models/smithy_oven.glb', snapTile: false },
  tile_floor:  { label: 'Floor', tile: 'Tile_Floor_Wood', snapTile: true },
  tile_wall:   { label: 'Solid Wall', tile: 'Tile_Wall_Wood', snapTile: true },
  tile_window: { label: 'Window Wall', tile: 'Tile_Wall_Window', snapTile: true },
  tile_door:   { label: 'Door Wall', tile: 'Tile_Wall_Door', snapTile: true },
  prop_door:   { label: 'Door Prop', tile: 'Prop_Door_Wood', snapTile: true },
  tile_roof_slope: { label: 'Roof Slope', tile: 'Tile_Roof_Slope', snapTile: true },
  tile_corner: { label: 'Corner Post', tile: 'Tile_Corner_Post', snapTile: true },
  tile_stairs: { label: 'Stairs', tile: 'Tile_Stairs_Wood', snapTile: true },
  tile_gable:  { label: 'Roof Gable', tile: 'Tile_Roof_Gable', snapTile: true },
};

// ground-level tiles: sit directly at y=0 (no stacking on a nearby tile)
const GROUND_LEVEL_ITEMS = new Set(['tile_floor', 'prop_door']);

let baseModels = {};   // { workbench: model, smithy_oven: model, tileset: { objectName: { object, width, depth, height } } }
let tileHeights = {};  // real tile heights computed at load time
let tileTops = {};     // real tile top heights computed at load time
let ghost = null;      // current translucent ghost group
let ghostItem = null;  // item id currently in placement mode
let ghostValid = false;
let ghostCell = null;  // {x, y, z} current ghost target (valid)

const ghostMat = new THREE.MeshStandardMaterial({
  color: 0x58f2a0, transparent: true, opacity: 0.55, roughness: 0.6, metalness: 0.0,
  emissive: 0x1b5a2e, emissiveIntensity: 0.35, depthWrite: false,
});
const ghostMatInvalid = new THREE.MeshStandardMaterial({
  color: 0xf25858, transparent: true, opacity: 0.55, roughness: 0.6, metalness: 0.0,
  emissive: 0x5a1b1b, emissiveIntensity: 0.35, depthWrite: false,
});

/* mouse NDC + real-time mouse tracking (free mode) */
export const mouseNdc = { x: 0, y: 0 };

function cloneWithGhostMaterial(obj) {
  const clone = obj.clone(true);
  clone.traverse((o) => {
    if (o.isMesh) { o.material = ghostMat; o.castShadow = false; o.receiveShadow = false; }
  });
  return clone;
}

async function loadTileset() {
  const loader = new GLTFLoader();
  const gltf = await new Promise((res, rej) => loader.load('./models/fantasy_wood_tileset.glb', res, undefined, rej));
  const map = {};
  tileHeights = {};
  tileTops = {};
  for (const obj of gltf.scene.children) {
    const box = new THREE.Box3().setFromObject(obj);
    const w = box.max.x - box.min.x;
    const d = box.max.z - box.min.z;
    const h = box.max.y - box.min.y;
    // normalize: center x/z on the origin and raise the bottom to y=0
    obj.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
    map[obj.name] = { object: obj, width: w, depth: d, height: h };
    tileHeights[obj.name] = h;
    tileTops[obj.name] = h;
  }
  return map;
}

/* preload all GLBs once (called at init) */
export async function preloadPlacementModels() {
  const workbench = await loadGLB('./models/workbench.glb', 1.4);
  const oven = await loadGLB('./models/smithy_oven.glb', 2.2);
  let tileset = null;
  try { tileset = await loadTileset(); } catch (e) { console.warn('[placement] tileset load failed:', e); }
  baseModels = { workbench, smithy_oven: oven, tileset };
}

function tileDims(tileName) {
  const entry = baseModels.tileset && baseModels.tileset[tileName];
  if (!entry) return { width: TILE_SIZE, depth: TILE_SIZE, height: 1 };
  return entry;
}

/* per-item height (real bounding box) */
function heightFor(itemId) {
  const spec = BUILD_SPECS[itemId];
  if (!spec) return 1;
  if (spec.glb) {
    const base = itemId === 'workbench' ? baseModels.workbench : baseModels.smithy_oven;
    if (!base) return 1;
    const box = new THREE.Box3().setFromObject(base);
    return box.max.y - box.min.y;
  }
  const entry = baseModels.tileset && baseModels.tileset[spec.tile];
  if (!entry) return 1;
  return entry.height;
}

/* per-item top (real bounding box top) */
function topFor(itemId) {
  return heightFor(itemId);
}

/* ---- enter / cancel placement ---- */
export function enterPlacement(itemId) {
  const spec = BUILD_SPECS[itemId];
  if (!spec) return false;
  exitPlacement();
  let model = null;
  if (spec.glb) {
    model = (itemId === 'workbench' ? baseModels.workbench : baseModels.smithy_oven) || null;
    if (model) { model = cloneWithGhostMaterial(model); model.rotation.y = state.camYaw; }
  } else {
    const entry = baseModels.tileset && baseModels.tileset[spec.tile];
    if (entry) { model = cloneWithGhostMaterial(entry.object); model.rotation.y = state.camYaw; }
  }
  if (!model) { console.warn('[placement] no model available for', itemId); return false; }
  ghost = model;
  ghostItem = itemId;
  ghost.scale.setScalar(1);
  state.placement = { itemId, valid: false };
  ctx.scene.add(ghost);
  return true;
}

export function exitPlacement() {
  if (ghost) { ctx.scene.remove(ghost); ghost = null; ghostItem = null; }
  state.placement = null;
  ghostValid = false;
  ghostCell = null;
}

export function isPlacementOpen() {
  return !!ghostItem;
}

/* ---- compute ghost target each frame ---- */
function groundPlaneHit(origin, dir) {
  // origin on y=0 plane: t = -origin.y / dir.y (dir is unit)
  if (Math.abs(dir.y) < 1e-5) return null;
  const t = -origin.y / dir.y;
  if (t < 0 || t > 60) return null;
  return new THREE.Vector3(origin.x + dir.x * t, 0, origin.z + dir.z * t);
}

function nearestBuilding(point) {
  let nearest = null, dist = Infinity, kind = null;
  // placed tiles
  for (const inst of ctx.placedBuildings || []) {
    const d = Math.hypot(inst.position.x - point.x, inst.position.z - point.z);
    if (d < dist) { dist = d; nearest = inst; kind = 'tile'; }
  }
  // static buildings (workbenches, smithy ovens)
  for (const inst of ctx.workbenches || []) {
    const d = Math.hypot(inst.position.x - point.x, inst.position.z - point.z);
    if (d < dist) { dist = d; nearest = inst; kind = 'workbench'; }
  }
  for (const inst of ctx.smithyOvens || []) {
    const d = Math.hypot(inst.position.x - point.x, inst.position.z - point.z);
    if (d < dist) { dist = d; nearest = inst; kind = 'oven'; }
  }
  return { nearest, dist, kind };
}

function buildingTop(inst, kind) {
  if (!inst) return 0;
  const spec = BUILD_SPECS[inst.userData && inst.userData.itemId];
  if (spec) return topFor(inst.userData.itemId);
  if (kind === 'workbench') return heightFor('workbench');
  if (kind === 'oven') return heightFor('smithy_oven');
  return 0;
}

function snapCell(x, z) {
  return {
    x: Math.round(x / TILE_SIZE) * TILE_SIZE,
    z: Math.round(z / TILE_SIZE) * TILE_SIZE,
  };
}

export function updatePlacement(dt) {
  if (!ghostItem) return;
  const spec = BUILD_SPECS[ghostItem];
  if (!spec) return;

  let aim = null;
  const grabbed = window.__ui && window.__ui.isGrabbed();

  if (grabbed) {
    // pointer-lock (TAB) mode: in front of the player on the ground
    const camYaw = state.camYaw;
    const facing = new THREE.Vector3(Math.sin(camYaw), 0, Math.cos(camYaw));
    const dist = 3.2;
    aim = new THREE.Vector3(state.pos.x + facing.x * dist, 0, state.pos.z + facing.z * dist);
  } else {
    // free mode: raycast through the mouse position to the ground plane
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(mouseNdc.x, mouseNdc.y), ctx.camera);
    aim = groundPlaneHit(ray.ray.origin, ray.ray.direction.clone().normalize());
    if (!aim) {
      // fall back to player-facing direction
      const facing = new THREE.Vector3(Math.sin(state.camYaw), 0, Math.cos(state.camYaw));
      aim = new THREE.Vector3(state.pos.x + facing.x * 3.2, 0, state.pos.z + facing.z * 3.2);
    }
  }
  if (!aim) return;

  // boundary clamp
  const bound = MAP_SIZE / 2 - 2;
  aim.x = THREE.MathUtils.clamp(aim.x, -bound, bound);
  aim.z = THREE.MathUtils.clamp(aim.z, -bound, bound);

  // snap to grid / nearest building
  let y = 0;
  let x = aim.x, z = aim.z;

  if (spec.snapTile) {
    const cell = snapCell(aim.x, aim.z);
    x = cell.x; z = cell.z;
    const near = nearestBuilding({ x, z });
    // ground-level tiles sit on the ground regardless of neighbors
    if (GROUND_LEVEL_ITEMS.has(ghostItem)) {
      y = 0;
    } else if (near.nearest && near.dist <= SNAP_DIST) {
      // place on top of the nearby building — walls/roofs on floor tiles, etc.
      const top = buildingTop(near.nearest, near.kind);
      if (top > 0) y = top;
      // if the nearby building is a floor tile, sit directly on it
      const nr = near.nearest;
      const nrItem = nr.userData && nr.userData.itemId;
      if (nrItem && nrItem === 'tile_floor') {
        x = nr.position.x; z = nr.position.z;
        y = top;
      }
    }
  } else {
    // workbench / smithy: y = 0 (ground height) — snapped cell for stable grid placement
    const cell = snapCell(aim.x, aim.z);
    x = cell.x; z = cell.z;
    y = 0;
  }

  ghostValid = true;
  ghostCell = { x, y, z };
  ghost.position.set(x, y, z);
  ghost.rotation.y = state.camYaw;
  ghost.scale.setScalar(1);

  // visibility pulse (subtle)
  ghostMat.opacity = 0.45 + 0.18 * Math.sin(state.frame * 0.25);
}


/* ---- place the current ghost ---- */
export function placeCurrent() {
  if (!ghostItem || !ghostCell) return false;
  const spec = BUILD_SPECS[ghostItem];
  let real;
  if (spec.glb) {
    const base = (ghostItem === 'workbench' ? baseModels.workbench : baseModels.smithy_oven);
    if (base) {
      real = base.clone(true);
      real.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    } else {
      return false;
    }
  } else {
    const entry = baseModels.tileset && baseModels.tileset[spec.tile];
    if (entry) {
      real = entry.object.clone(true);
      real.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    } else {
      return false;
    }
  }
  real.position.set(ghostCell.x, ghostCell.y, ghostCell.z);
  real.rotation.y = state.camYaw;
  real.userData = { itemId: ghostItem, height: heightFor(ghostItem), top: topFor(ghostItem) };
  ctx.scene.add(real);
  ctx.placedBuildings = ctx.placedBuildings || [];
  ctx.placedBuildings.push(real);
  exitPlacement();
  return true;
}
