/* ====================================================================
   Fantasy RPG — third-person 3D engine
   - three.js client, single canvas, delta-time loop
   - custom capsule physics (gravity, jump, run) on a flat world
   - orbit camera with smoothing and zoom
   - Blender-exported GLB player model (procedural fallback)
   - split into: state.js, world.js, player.js, camera.js, entities.js, ui.js, controls.js
   ==================================================================== */
import * as THREE from 'three';
import { controls } from './controls.js';
import { createUI } from './ui.js';
import { ctx, state, xpForLevel, TIME_SCALE, INGAME_DAY_SECONDS, INGAME_DAY_HOURS, PLAYER_HEIGHT, MAP_SIZE, GROUND_Y } from './state.js';
import { createTerrain, buildProceduralHero, loadPlayerModel } from './world.js';
import { loadBrush, clearBrush, updateGrass } from './grass.js';
import { applyPhysics, reset } from './player.js';
import { useHeldEquipment, hotbarAction } from './equipment.js';
import { loadEnemyAndNPCs, updateEnemy, updateNPC, respawnEnemy, loadChests, removeChest } from './entities.js';
import { loadFirs, updateFirs } from './firs.js';
import { loadOakTrees, updateOakTrees } from './oaks.js';
import { loadRocks, updateRocks } from './rocks.js';
import { loadOreRocks, updateOreRocks } from './ore_rocks.js';
import { loadWorkbenches } from './workbenches.js';
import { loadSmithyOvens } from './smithy_ovens.js';
import { setChestRemove, selectedTool, selectedItem } from './ui.js';
import { collectTargets, targetLabel } from './resources.js';
import { startMining, updateMining, cancelMining } from './mining.js';
import { updateCamera, updateGeoCameras, collectSkyMeshes, GEO_VIEWS } from './camera.js';
import { updateLabels } from './labels.js';
import { updateHitboxDebug, highestTopAtPlayer } from './hitboxes.js';
import { Sky } from './sky.js';
import { initSkillTrees, updateSkillTrees, handleSkillClick, hideSkillPanel, clearSkillTreesSelection, updateSkillPanel, hideAllTrees } from './skills.js';
import { removeLabel, removeOvenLabel } from './labels.js';
import { loadMap, loadMapIndex, saveMap, loadEditorMapFile, createMap, renameMap, deleteMap } from './map_loader.js';
import { makeDoorInstance, toggleDoor, updateDoors, isDoorInstance, DOOR_OPEN_ANGLE } from './doors.js';
import { preloadPlacementModels, enterPlacement, exitPlacement, isPlacementOpen, updatePlacement, placeCurrent, mouseNdc, rotatePlacement, serializeEditorMap, loadEditorBuildings, loadEditorModels, loadEditorChests, loadEditorNPCs, loadEditorEnemies, clearEditorNonBuildings } from './placement.js';
import { addEmitter, removeEmitter, clearParticles, updateParticles, makeEmitterSpec } from './particles.js';
import { updateFire } from './fire.js';
import { isFlameWallTargeting, beginFlameWallPoint, cancelFlameWallTargeting, updateFlameWall, updateFlameWallPreview } from './flamewall.js';
import { initWeather, updateWeather, clearWeather, getWeatherLabel } from './weather.js';
import { installDebugHook } from './debug.js';

let ui = null;
let currentMapName = null;
let gameStarted = false;
let editorLoadedName = null;

/* ---- Geometry preview (📐) ---- */
const geoConfig = [
  { view: 'front', tint: '#f3d98c', zoom: 1, hideLabel: false, pan: { x: 0, y: 0 }, grid: false, gridScale: 1, snap: false },
  { view: 'side',  tint: '#6ea8d6', zoom: 1, hideLabel: false, pan: { x: 0, y: 0 }, grid: false, gridScale: 1, snap: false },
  { view: 'top',   tint: '#7fc47f', zoom: 1, hideLabel: false, pan: { x: 0, y: 0 }, grid: false, gridScale: 1, snap: false },
];
const GEO_TINTS = ['#f3d98c', '#6ea8d6', '#7fc47f', '#e0915e', '#e8dfc8', '#7fcad0'];
const GEO_ZOOM_OPTIONS = [1, 2, 4, 8];
const GEO_GRID_SCALE_OPTIONS = [0.125, 0.25, 0.5, 0.75, 1, 2, 4];
const geoWiremats = [0, 1, 2].map(i => new THREE.MeshBasicMaterial({ wireframe: true, color: new THREE.Color(geoConfig[i].tint) }));
let geoSkyMeshes = null;

/* In-game grid: 2-unit cells (TILE_SIZE), spanning the full map on the
   ground plane / world vertical planes for each ortho view. */
const GEO_GRID_BASE_STEP = 2.0;   // in-game units, matches the build snap cell
let geoGridScene = null;
let geoGridMeshes = null;

function buildViewGrid(view, tint, step) {
  const HALF = MAP_SIZE / 2;
  const n = Math.round(MAP_SIZE / step);
  const verts = [];
  for (let k = 0; k <= n; k++) {
    const a = -HALF + k * step;
    if (view === 'front') {
      verts.push(a, -HALF, 0, a, HALF, 0);   // vertical
      verts.push(-HALF, a, 0, HALF, a, 0);   // horizontal
    } else if (view === 'side') {
      verts.push(0, -HALF, a, 0, HALF, a);   // vertical
      verts.push(0, a, -HALF, 0, a, HALF);   // horizontal
    } else { // top
      verts.push(a, 0, -HALF, a, 0, HALF);   // vertical
      verts.push(-HALF, 0, a, HALF, 0, a);   // horizontal
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  const mesh = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
    color: new THREE.Color(tint), transparent: true, opacity: 0.4,
  }));
  mesh.frustumCulled = false;
  return mesh;
}

function gridStep(i) {
  return GEO_GRID_BASE_STEP * (geoConfig[i].gridScale || 1);
}

function buildGridMesh(i) {
  return buildViewGrid(geoConfig[i].view, geoConfig[i].tint, gridStep(i));
}

function ensureGeoGrid() {
  if (geoGridMeshes) return geoGridMeshes;
  geoGridMeshes = [buildGridMesh(0), buildGridMesh(1), buildGridMesh(2)];
  geoGridScene = new THREE.Scene();
  for (const m of geoGridMeshes) { m.visible = false; geoGridScene.add(m); }
  return geoGridMeshes;
}

function rebuildGeoGrid(i) {
  ensureGeoGrid();
  const old = geoGridMeshes[i];
  if (old) {
    geoGridScene?.remove(old);
    old.geometry.dispose();
    old.material.dispose();
  }
  const mesh = buildGridMesh(i);
  mesh.visible = !!geoConfig[i].grid;
  geoGridMeshes[i] = mesh;
  geoGridScene.add(mesh);
}

/* ---- Geometry draw (📐): LMB drag in a viewport creates a 3D box ---- */
/* ---- Geometry preview (📐): draw / edit / commit boxes ---- */
const GEO_DEFAULT_DEPTH = 2.0;   // fixed third-axis size (map-tile scale)
const GEO_DEFAULT_HEIGHT = 2.0;
const GEO_MIN_SIZE = 0.1;
const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
let unitBoxEdgesGeo = null;
const edgeMarkerGeo = new THREE.SphereGeometry(0.12, 12, 8);
const edgeMarkerMat = new THREE.MeshBasicMaterial({ color: 0xf3d98c });
let geoMarkers = null;  // drag-handle spheres (one per box face, world-sized)

/* ---- textures ---- */
const GEO_TEXTURE_INDEX_URL = './textures/index.json';
let texturesList = [{ name: 'stone_tile', label: 'Stone Tile', file: 'stone_tile.png' }];
let textureCache = {};
let geoTexture = 'stone_tile';

function loadTextures() {
  return fetch(GEO_TEXTURE_INDEX_URL).then(res => {
    if (!res.ok) throw new Error('index not found');
    return res.json();
  }).then(data => {
    if (Array.isArray(data.textures) && data.textures.length) {
      texturesList = data.textures.map(t => ({ name: t.name || t.file, label: t.label || t.name || t.file, file: t.file }));
    }
  }).catch(e => { console.warn('[engine] texture index load failed:', e.message); });
}

function ensureTexture(name) {
  if (textureCache[name]) return textureCache[name];
  const defn = texturesList.find(t => t.name === name);
  if (!defn || !defn.file) { textureCache[name] = null; return null; }
  const loader = new THREE.TextureLoader();
  loader.load('./textures/' + defn.file, tex => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.generateMipmaps = true;
    const maxAniso = ctx.renderer && ctx.renderer.capabilities ? ctx.renderer.capabilities.getMaxAnisotropy() : 1;
    tex.anisotropy = maxAniso;
    textureCache[name] = tex;
    // committed/preview materials used a null map before the texture arrived — rebuild them
    geoMeshMats.delete(`mesh:committed:${name}`);
    geoMeshMats.delete(`mesh:preview:${name}`);
    refreshGeoPreviewMaterial();
    for (const item of placedGeometry) {
      if (item.texture === name && item.group && item.group.userData.mesh) {
        item.group.userData.mesh.material = getGeoMeshMaterial(item.texture, 1);
      }
    }
  }, undefined, () => { textureCache[name] = null; });
  return textureCache[name];
}

function geoTextureColor(name) {
  return name === 'grey' ? '#888888' : '#e8dfc8';
}

const geoEdgeMats = new Map();
const geoMeshMats = new Map();

function getGeoEdgeMat(color) {
  const key = 'edge:' + color;
  if (!geoEdgeMats.get(key)) geoEdgeMats.set(key, new THREE.LineBasicMaterial({ color }));
  return geoEdgeMats.get(key);
}

function applyTriplanar(mat, tileSize) {
  // world-space triplanar tiling: blend 3 axis samples by world-normal weight
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTileSize = { value: tileSize };
    shader.vertexShader = 'varying vec3 vTriPlanarWorldPos;\nvarying vec3 vTriPlanarWorldNormal;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\n  vTriPlanarWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n  vTriPlanarWorldNormal = normalize(mat3(modelMatrix) * objectNormal);'
    );
    shader.fragmentShader = 'varying vec3 vTriPlanarWorldPos;\nvarying vec3 vTriPlanarWorldNormal;\nuniform float uTileSize;\n' + shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
      vec3 n3 = normalize(vTriPlanarWorldNormal);
      float sumN = abs(n3.x) + abs(n3.y) + abs(n3.z);
      if (sumN < 0.001) sumN = 1.0;
      vec3 sampleX = textureLod(map, fract(vec2(vTriPlanarWorldPos.z / uTileSize, vTriPlanarWorldPos.y / uTileSize)), 3.0).rgb;
      vec3 sampleY = textureLod(map, fract(vec2(vTriPlanarWorldPos.x / uTileSize, vTriPlanarWorldPos.z / uTileSize)), 3.0).rgb;
      vec3 sampleZ = textureLod(map, fract(vec2(vTriPlanarWorldPos.x / uTileSize, vTriPlanarWorldPos.y / uTileSize)), 3.0).rgb;
      diffuseColor.rgb *= sampleX * (abs(n3.x) / sumN) + sampleY * (abs(n3.y) / sumN) + sampleZ * (abs(n3.z) / sumN);
      `
    );
  };
  mat.needsUpdate = true;
}

function getGeoMeshMaterial(name, opacity) {
  const key = `mesh:${opacity === 1 ? 'committed' : 'preview'}:${name}`;
  let mat = geoMeshMats.get(key);
  if (mat) return mat;
  const isGrey = name === 'grey' || !textureCache[name];
  if (opacity < 1) {
    mat = new THREE.MeshBasicMaterial({
      color: isGrey ? geoTextureColor(name) : '#ffffff',
      map: textureCache[name] || null,
      transparent: true,
      opacity,
      depthWrite: false,
    });
  } else {
    mat = new THREE.MeshStandardMaterial({
      color: isGrey ? geoTextureColor(name) : '#ffffff',
      map: textureCache[name] || null,
      roughness: 0.9,
      metalness: 0.0,
    });
    if (textureCache[name]) applyTriplanar(mat, GEO_DEFAULT_DEPTH);
  }
  geoMeshMats.set(key, mat);
  return mat;
}

/* ---- pending (unconfirmed) box + committed boxes ---- */
let pendingGeo = null;      // { center:{x,y,z}, size:{x,y,z}, texture }
const placedGeometry = [];  // committed boxes { center, size, texture, group }
let geoGeoScene = null;
let geoPreview = null;
let geoPlacedScene = null;

function ensureGeoGeoScene() {
  if (geoGeoScene) return geoGeoScene;
  geoGeoScene = new THREE.Scene();
  geoPlacedScene = new THREE.Scene();
  for (const item of placedGeometry) geoPlacedScene.add(item.group);
  geoGeoScene.add(geoPlacedScene);
  geoPreview = new THREE.Group();
  const mesh = new THREE.Mesh(unitBoxGeo, getGeoMeshMaterial(geoTexture, 0.35));
  const edges = new THREE.LineSegments(getUnitBoxEdges(), getGeoEdgeMat(geoTextureColor(geoTexture)));
  geoPreview.add(mesh, edges);
  geoPreview.visible = false;
  geoPreview.userData.mesh = mesh;
  geoPreview.userData.edges = edges;
  geoGeoScene.add(geoPreview);
  geoMarkers = new THREE.Group();
  for (let i = 0; i < 15; i++) geoMarkers.add(new THREE.Mesh(edgeMarkerGeo, edgeMarkerMat));
  geoMarkers.visible = false;
  geoGeoScene.add(geoMarkers);
  return geoGeoScene;
}

function getUnitBoxEdges() {
  if (!unitBoxEdgesGeo) unitBoxEdgesGeo = new THREE.EdgesGeometry(unitBoxGeo);
  return unitBoxEdgesGeo;
}

function makeGeoBoxGroup(texture, opacity, showEdges) {
  const g = new THREE.Group();
  const mesh = new THREE.Mesh(unitBoxGeo, getGeoMeshMaterial(texture, opacity));
  mesh.castShadow = opacity === 1;
  mesh.receiveShadow = opacity === 1;
  g.add(mesh);
  g.userData.mesh = mesh;
  g.userData.edges = null;
  if (showEdges) {
    const edges = new THREE.LineSegments(getUnitBoxEdges(), getGeoEdgeMat(geoTextureColor(texture)));
    g.add(edges);
    g.userData.edges = edges;
  }
  return g;
}

function refreshGeoPreviewMaterial() {
  if (!geoPreview) return;
  geoPreview.userData.mesh.material = getGeoMeshMaterial(geoTexture, 0.35);
  geoPreview.userData.edges.material = getGeoEdgeMat(geoTextureColor(geoTexture));
}

function placePendingBox() {
  if (!pendingGeo) {
    if (geoPreview) geoPreview.visible = false;
    if (geoMarkers) geoMarkers.visible = false;
    return;
  }
  ensureGeoGeoScene();
  geoPreview.visible = true;
  geoPreview.position.set(pendingGeo.center.x, pendingGeo.center.y, pendingGeo.center.z);
  geoPreview.scale.set(pendingGeo.size.x, pendingGeo.size.y, pendingGeo.size.z);
  refreshGeoPreviewMaterial();
  // drag-handle spheres (world-size, unscaled): one per box axis (min/max)
  const size = pendingGeo.size;
  const cx = pendingGeo.center.x, cy = pendingGeo.center.y, cz = pendingGeo.center.z;
  geoMarkers.visible = true;
  geoMarkers.position.set(cx, cy, cz);
  // make the handle spheres visible: scale relative to the box and floor to a world-size size
  geoMarkers.children[0].position.set(-size.x / 2, 0, 0);  // x min
  geoMarkers.children[1].position.set(size.x / 2, 0, 0);   // x max
  geoMarkers.children[2].position.set(0, -size.y / 2, 0);  // y min
  geoMarkers.children[3].position.set(0, size.y / 2, 0);   // y max
  geoMarkers.children[4].position.set(0, 0, -size.z / 2);  // z min
  geoMarkers.children[5].position.set(0, 0, size.z / 2);   // z max
  // corners: index 6..13 (min/max in x, y, z)
  const cornerIdx = [
    [-1,-1,-1],[1,-1,-1],[-1,1,-1],[1,1,-1],
    [-1,-1,1],[1,-1,1],[-1,1,1],[1,1,1]
  ];
  for (let c = 0; c < 8; c++) {
    geoMarkers.children[6 + c].position.set(cornerIdx[c][0] * size.x / 2, cornerIdx[c][1] * size.y / 2, cornerIdx[c][2] * size.z / 2);
  }
  // center (index 14)
  geoMarkers.children[14].position.set(0, 0, 0);
  for (const m of geoMarkers.children) m.scale.setScalar(1);
}

function clearGeoPreview() {
  if (geoPreview) geoPreview.visible = false;
  if (geoMarkers) geoMarkers.visible = false;
}

function clearPendingBox() {
  pendingGeo = null;
  if (geoPreview) geoPreview.visible = false;
  if (geoMarkers) geoMarkers.visible = false;
}

function clearPlacedGeometry() {
  for (const item of placedGeometry) {
    ctx.scene.remove(item.group);
    if (geoPlacedScene) geoPlacedScene.remove(item.group);
    if (ctx.placedGeometry) ctx.placedGeometry.splice(ctx.placedGeometry.indexOf(item.group), 1);
    if (item.overlayGroup) {
      ctx.scene.remove(item.overlayGroup);
      for (const lane of item.overlayGroup.children) {
        lane.geometry.dispose();
        lane.material.dispose();
      }
    }
    item.overlayGroup = null;
    item.canvases = null;
    item.faceTextures = null;
    item.strokes = [];
  }
  placedGeometry.length = 0;
  clearGroundStrokes();
}

function makePlacedBox(center, size, texture) {
  const group = makeGeoBoxGroup(texture, 1, false);
  group.position.set(center.x, center.y, center.z);
  group.scale.set(size.x, size.y, size.z);
  ctx.scene.add(group);
  if (state.geoMode && geoPlacedScene) geoPlacedScene.add(group);
  // 3D collision box (axis-aligned world footprint, scaled with the box)
  group.userData.itemId = 'geo';
  group.userData.dims = null;
  group.userData.box = {
    yaw: 0,
    cx: center.x,
    cz: center.z,
    hx: size.x / 2,
    hz: size.z / 2,
    bottom: center.y - size.y / 2,
    top: center.y + size.y / 2,
  };
  ctx.placedGeometry.push(group);
  const item = { center: { ...center }, size: { ...size }, texture, group, strokes: [] };
  placedGeometry.push(item);
  ensureOverlay(item);
}

function commitPendingBox() {
  if (!pendingGeo) return false;
  const texture = pendingGeo.texture || geoTexture || 'stone_tile';
  ensureTexture(texture);
  makePlacedBox(pendingGeo.center, pendingGeo.size, texture);
  clearPendingBox();
  return true;
}

function snapshotPlacedGeometry() {
  return placedGeometry.map(item => ({
    x: item.center.x, y: item.center.y, z: item.center.z,
    sx: item.size.x, sy: item.size.y, sz: item.size.z,
    texture: item.texture,
    textureStrokes: (item.strokes || []).map(s => ({ face: s.face, texture: s.texture, width: s.width, points: s.points.map(p => ({ u: p.u, v: p.v })) })),
  }));
}

function restorePlacedGeometry(defs) {
  clearPlacedGeometry();
  for (const d of defs || []) {
    if (!d) continue;
    const center = { x: d.x || 0, y: d.y || 0, z: d.z || 0 };
    const size = { x: d.sx || d.size?.x || 1, y: d.sy || d.size?.y || 1, z: d.sz || d.size?.z || 1 };
    const texture = d.texture || 'stone_tile';
    ensureTexture(texture);
    makePlacedBox(center, size, texture);
    const item = placedGeometry[placedGeometry.length - 1];
    if (item) {
      const strokes = d.textureStrokes || [];
      item.strokes = strokes.map(s => ({ face: s.face, texture: s.texture, width: s.width || 0.35, points: (s.points || []).map(p => ({ u: p.u || 0, v: p.v || 0 })) }));
      redrawOverlay(item);
    }
  }
}

function geoColumnWorld(i, clientX, clientY) {
  const cfg = geoConfig[i];
  const colW = window.innerWidth / 3;
  const colH = window.innerHeight;
  const aspect = colW / colH;
  const halfW = (MAP_SIZE / 2 * 1.1) / (cfg.zoom > 0 ? cfg.zoom : 1);
  const halfH = halfW / aspect;
  const cams = updateGeoCameras(geoConfig, ctx.renderer);
  const cam = cams[i];
  const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
  const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
  const px = clientX - Math.round(i * colW);
  const pxRel = px / colW;
  const pyRel = clientY / colH;
  const localX = (pxRel - 0.5) * 2 * halfW;
  const localY = (0.5 - pyRel) * 2 * halfH;
  const p = cam.position.clone()
    .addScaledVector(right, localX)
    .addScaledVector(up, localY);
  return p;
}

function parseGeoRect(i, x0, y0, x1, y1) {
  const Px0 = geoColumnWorld(i, x0, y0);
  const Px1 = geoColumnWorld(i, x1, y1);
  const view = geoConfig[i].view;
  if (view === 'front') {
    return { view, minX: Math.min(Px0.x, Px1.x), maxX: Math.max(Px0.x, Px1.x), minY: Math.min(Px0.y, Px1.y), maxY: Math.max(Px0.y, Px1.y) };
  } else if (view === 'side') {
    return { view, minZ: Math.min(Px0.z, Px1.z), maxZ: Math.max(Px0.z, Px1.z), minY: Math.min(Px0.y, Px1.y), maxY: Math.max(Px0.y, Px1.y) };
  }
  return { view, minX: Math.min(Px0.x, Px1.x), maxX: Math.max(Px0.x, Px1.x), minZ: Math.min(Px0.z, Px1.z), maxZ: Math.max(Px0.z, Px1.z) };
}

function snapRect(i, rect) {
  if (!geoConfig[i].snap) return rect;
  const step = gridStep(i);
  const view = rect.view;
  if (view === 'front') {
    rect.minX = Math.round(rect.minX / step) * step; rect.maxX = Math.round(rect.maxX / step) * step;
    rect.minY = Math.round(rect.minY / step) * step; rect.maxY = Math.round(rect.maxY / step) * step;
  } else if (view === 'side') {
    rect.minZ = Math.round(rect.minZ / step) * step; rect.maxZ = Math.round(rect.maxZ / step) * step;
    rect.minY = Math.round(rect.minY / step) * step; rect.maxY = Math.round(rect.maxY / step) * step;
  } else {
    rect.minX = Math.round(rect.minX / step) * step; rect.maxX = Math.round(rect.maxX / step) * step;
    rect.minZ = Math.round(rect.minZ / step) * step; rect.maxZ = Math.round(rect.maxZ / step) * step;
  }
  return rect;
}

function rectExtents(rect) {
  const view = rect.view;
  if (view === 'front') return [rect.maxX - rect.minX, rect.maxY - rect.minY];
  if (view === 'side') return [rect.maxZ - rect.minZ, rect.maxY - rect.minY];
  return [rect.maxX - rect.minX, rect.maxZ - rect.minZ];
}

function pendingBoxBounds(i) {
  if (!pendingGeo) return null;
  const c = pendingGeo.center, s = pendingGeo.size;
  const b = { minX: c.x - s.x / 2, maxX: c.x + s.x / 2, minY: c.y - s.y / 2, maxY: c.y + s.y / 2, minZ: c.z - s.z / 2, maxZ: c.z + s.z / 2 };
  const view = geoConfig[i].view;
  if (view === 'front') return { view, minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: b.maxY };
  if (view === 'side') return { view, minZ: b.minZ, maxZ: b.maxZ, minY: b.minY, maxY: b.maxY };
  return { view, minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ };
}

function edgeVals(view, p) {
  if (view === 'front') return { x: p.x, y: p.y };
  if (view === 'side') return { z: p.z, y: p.y };
  return { x: p.x, z: p.z };
}

function edgeAxisDef(view) {
  return view === 'front' ? ['x', 'y'] : view === 'side' ? ['z', 'y'] : ['x', 'z'];
}

function findGeoHit(i, clientX, clientY) {
  if (!pendingGeo) return null;
  const b = pendingBoxBounds(i);
  if (!b) return null;
  const view = geoConfig[i].view;
  const vals = edgeVals(view, geoColumnWorld(i, clientX, clientY));
  const axes = edgeAxisDef(view);
  const colW = window.innerWidth / 3;
  const colH = window.innerHeight;
  const aspect = colW / colH;
  const halfW = (MAP_SIZE / 2 * 1.1) / (geoConfig[i].zoom > 0 ? geoConfig[i].zoom : 1);
  const halfH = halfW / aspect;
  const worldPerPx = (2 * halfH) / colH;
  const tol = 26 * worldPerPx;
  const extents = { x: [b.minX, b.maxX], y: [b.minY, b.maxY], z: [b.minZ, b.maxZ] };
  const candidates = [];
  // edge candidates (one axis of the view)
  for (const axis of axes) {
    const lo = extents[axis][0], hi = extents[axis][1];
    const v = vals[axis];
    candidates.push({ kind: 'edge', edge: 'min' + axis.toUpperCase(), axis, val: lo, d: Math.abs(v - lo) });
    candidates.push({ kind: 'edge', edge: 'max' + axis.toUpperCase(), axis, val: hi, d: Math.abs(v - hi) });
  }
  // corner candidates (both view axes of the view, max of the two distances)
  const q0 = axes[0], q1 = axes[1];
  const cornerBest = { best: null, d: Infinity };
  for (const s0 of ['min', 'max']) for (const s1 of ['min', 'max']) {
    const p0 = extents[q0][s0 === 'min' ? 0 : 1];
    const p1 = extents[q1][s1 === 'min' ? 0 : 1];
    const d0 = Math.abs(vals[q0] - p0);
    const d1 = Math.abs(vals[q1] - p1);
    if (d0 < tol * 0.6 && d1 < tol * 0.6) {
      const d = Math.max(d0, d1);
      if (d < cornerBest.d) {
        cornerBest.best = { kind: 'corner', ax0: q0, sign0: s0, ax1: q1, sign1: s1, d };
        cornerBest.d = d;
      }
    }
  }
  // center candidate (drag the box as a whole)
  const cx = pendingGeo.center[q0], cy = pendingGeo.center[q1];
  const centerD = Math.hypot(vals[q0] - cx, vals[q1] - cy);

  // priority: corner > edge > center
  if (cornerBest.best) return cornerBest.best;
  let bestEdge = null, bestEdgeD = Infinity;
  for (const c of candidates) {
    if (c.kind === 'edge' && c.d < tol && c.d < bestEdgeD) { bestEdge = c; bestEdgeD = c.d; }
  }
  if (bestEdge) return bestEdge;
  if (centerD < tol) return { kind: 'center', d: centerD };
  return null;
}

function applyGeoDrag(i, hit, clientX, clientY, geoEdgeDrag) {
  if (!pendingGeo || !hit) return;
  const view = geoConfig[i].view;
  const vals = edgeVals(view, geoColumnWorld(i, clientX, clientY));
  const step = gridStep(i);
  const snap = geoConfig[i].snap;
  const c = pendingGeo.center, size = pendingGeo.size;
  let minX = c.x - size.x / 2, maxX = c.x + size.x / 2;
  let minY = c.y - size.y / 2, maxY = c.y + size.y / 2;
  let minZ = c.z - size.z / 2, maxZ = c.z + size.z / 2;

  if (hit.kind === 'center') {
    const startVals = edgeVals(view, geoColumnWorld(i, geoEdgeDrag.startX, geoEdgeDrag.startY));
    const axes = edgeAxisDef(view);
    const delta = { x: 0, y: 0, z: 0 };
    for (const ax of axes) delta[ax] = vals[ax] - startVals[ax];
    const startCenter = geoEdgeDrag.startCenter;
    let nCenter = { x: startCenter.x + delta.x, y: startCenter.y + delta.y, z: startCenter.z + delta.z };
    if (snap) {
      nCenter.x = Math.round(nCenter.x / step) * step;
      nCenter.y = Math.round(nCenter.y / step) * step;
      nCenter.z = Math.round(nCenter.z / step) * step;
    }
    pendingGeo.center = nCenter;
    placePendingBox();
    return;
  }

  if (hit.kind === 'corner') {
    const corners = [[hit.ax0, hit.sign0], [hit.ax1, hit.sign1]];
    for (const [axis, sign] of corners) {
      const raw = vals[axis];
      const v = snap ? Math.round(raw / step) * step : raw;
      if (axis === 'x') {
        if (sign === 'min') minX = Math.min(v, maxX - GEO_MIN_SIZE);
        else maxX = Math.max(v, minX + GEO_MIN_SIZE);
      } else if (axis === 'y') {
        if (sign === 'min') minY = Math.min(v, maxY - GEO_MIN_SIZE);
        else maxY = Math.max(v, minY + GEO_MIN_SIZE);
      } else { // z
        if (sign === 'min') minZ = Math.min(v, maxZ - GEO_MIN_SIZE);
        else maxZ = Math.max(v, minZ + GEO_MIN_SIZE);
      }
    }
  } else { // edge
    const axis = hit.axis;
    const raw = vals[axis];
    const v = snap ? Math.round(raw / step) * step : raw;
    if (axis === 'x') {
      if (hit.edge === 'minX') minX = Math.min(v, maxX - GEO_MIN_SIZE);
      else maxX = Math.max(v, minX + GEO_MIN_SIZE);
    } else if (axis === 'y') {
      if (hit.edge === 'minY') minY = Math.min(v, maxY - GEO_MIN_SIZE);
      else maxY = Math.max(v, minY + GEO_MIN_SIZE);
    } else { // z
      if (hit.edge === 'minZ') minZ = Math.min(v, maxZ - GEO_MIN_SIZE);
      else maxZ = Math.max(v, minZ + GEO_MIN_SIZE);
    }
  }
  pendingGeo.center = { x: (minX + maxX) / 2, y: (minY + maxY) / 2, z: (minZ + maxZ) / 2 };
  pendingGeo.size = { x: Math.max(maxX - minX, GEO_MIN_SIZE), y: Math.max(maxY - minY, GEO_MIN_SIZE), z: Math.max(maxZ - minZ, GEO_MIN_SIZE) };
  placePendingBox();
}

function pendingBoxFromRect(rect, view) {
  const c = { x: 0, y: 0, z: 0 }, s = { x: 1, y: 1, z: 1 };
  if (view === 'front') {
    const w = rect.maxX - rect.minX, h = rect.maxY - rect.minY;
    c.x = (rect.minX + rect.maxX) / 2; c.y = (rect.minY + rect.maxY) / 2; c.z = 0;
    s.x = w; s.y = h; s.z = GEO_DEFAULT_DEPTH;
  } else if (view === 'side') {
    const d = rect.maxZ - rect.minZ, h = rect.maxY - rect.minY;
    c.x = 0; c.y = (rect.minY + rect.maxY) / 2; c.z = (rect.minZ + rect.maxZ) / 2;
    s.x = GEO_DEFAULT_DEPTH; s.y = h; s.z = d;
  } else {
    const w = rect.maxX - rect.minX, d = rect.maxZ - rect.minZ;
    c.x = (rect.minX + rect.maxX) / 2; c.y = 0; c.z = (rect.minZ + rect.maxZ) / 2;
    s.x = w; s.y = GEO_DEFAULT_HEIGHT; s.z = d;
  }
  return { center: c, size: s };
}


/* ---- menu / map selection ---- */
function showMainMenu() {
  const menu = document.getElementById('main-menu');
  if (menu) menu.classList.remove('hidden');
  const sel = document.getElementById('map-select');
  if (sel) sel.classList.add('hidden');
  const lvl = document.getElementById('lvl-button');
  if (lvl) lvl.style.display = 'none';
}

function hideMainMenu() {
  const menu = document.getElementById('main-menu');
  if (menu) menu.classList.add('hidden');
  console.log('[engine] main menu closed');
}

/* ---- in-game pause menu ---- */
function openMenu() {
  if (state.editorMode || state.brushMode || state.geoMode || state.lvlMode) return;
  if (state.menuOpen) return;
  state.menuOpen = true;
  state.keys.clear();
  const menu = document.getElementById('game-menu');
  if (menu) menu.classList.remove('hidden');
  console.log('[engine] pause menu opened');
}

function closeMenu() {
  if (!state.menuOpen) return;
  state.menuOpen = false;
  state.keys.clear();
  const menu = document.getElementById('game-menu');
  if (menu) menu.classList.add('hidden');
  console.log('[engine] pause menu closed');
}

function quitToMainMenu() {
  closeMenu();
  hideMapSelection();
  showMainMenu();
  const btnMenu = document.getElementById('btn-menu');
  if (btnMenu) btnMenu.style.display = 'none';
  gameStarted = false;
  console.log('[engine] quit to main menu');
}

function openMapSelection(reselect = false) {
  const sel = document.getElementById('map-select');
  const menu = document.getElementById('main-menu');
  if (menu) menu.classList.add('hidden');
  if (sel) sel.classList.remove('hidden');
  const list = document.getElementById('map-list');
  list.innerHTML = '';
  // "create a new empty map" form
  const manage = document.createElement('div');
  manage.id = 'map-manage';
  manage.innerHTML = `<div class="map-manage-label">Create a new empty map</div>` +
    `<input type="text" id="map-new-name" placeholder="map_name" spellcheck="false">` +
    `<input type="text" id="map-new-title" placeholder="Map title (optional)" spellcheck="false">` +
    `<div class="map-manage-buttons"><button class="map-manage-btn" id="map-new-create">＋ New Map</button><button class="map-manage-btn secondary" id="map-new-cancel">Cancel</button></div>`;
  list.appendChild(manage);
  const nameEl = manage.querySelector('#map-new-name');
  const titleEl = manage.querySelector('#map-new-title');
  manage.querySelector('#map-new-create').addEventListener('click', async () => {
    const raw = (nameEl.value || '').trim();
    const name = raw.toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
    if (!name) { alert('Enter a valid map name.'); return; }
    const title = (titleEl.value || '').trim();
    try {
      await createMap(name, title || name, '');
      console.log('[engine] created empty map:', name);
      openMapSelection(reselect);
    } catch (err) {
      alert('Create failed: ' + err.message);
    }
  });
  manage.querySelector('#map-new-cancel').addEventListener('click', () => manage.remove());
  loadMapIndex().then(maps => {
    for (const entry of maps) {
      const card = document.createElement('div');
      card.className = 'map-card';
      card.innerHTML = `<div class="map-title">${entry.title || entry.name}</div>` +
        (entry.description ? `<div class="map-desc">${entry.description}</div>` : '') +
        `<div class="map-meta">${entry.name}</div>`;
      card.addEventListener('click', () => {
        hideMapSelection();
        if (reselect && entry.name === currentMapName) {
          console.log('[engine] re-selected current map:', entry.name);
          return;
        }
        if (reselect) switchMap(entry.name);
        else startGame(entry.name);
      });
      const actions = document.createElement('div');
      actions.className = 'map-card-actions';
      const renameBtn = document.createElement('button');
      renameBtn.textContent = '✎ Rename';
      renameBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openMapRenameModal(entry);
      });
      const editBtn = document.createElement('button');
      editBtn.textContent = '✏ Edit';
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        enterEditor(entry.name);
      });
      const deleteBtn = document.createElement('button');
      deleteBtn.textContent = '🗑 Delete';
      deleteBtn.className = 'del';
      deleteBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!confirm(`Delete map "${entry.name}"?`)) return;
        try {
          await deleteMap(entry.name);
          if (currentMapName === entry.name) {
            clearMapEntities();
            ctx.map = null;
            state.pos.set(0, state.pos.y, 0);
            ctx.playerGroup.position.copy(state.pos);
            hideMapSelection();
            showMainMenu();
            currentMapName = null;
            gameStarted = false;
          }
          openMapSelection(reselect);
        } catch (err) {
          alert('Delete failed: ' + err.message);
        }
      });
      actions.appendChild(renameBtn);
      actions.appendChild(editBtn);
      actions.appendChild(deleteBtn);
      card.appendChild(actions);
      list.appendChild(card);
    }
    if (!maps.length) {
      const hint = document.createElement('div');
      hint.className = 'load-hint';
      hint.textContent = 'No maps found.';
      list.appendChild(hint);
    }
  });
  console.log('[engine] map selection screen shown');
}

function closeMapManageModal() {
  const modal = document.getElementById('map-manage-modal');
  if (modal) { modal.classList.remove('show'); modal.innerHTML = ''; }
}

function openMapRenameModal(entry) {
  const modal = document.getElementById('map-manage-modal');
  if (!modal) return;
  modal.innerHTML = `
    <div class="modal-panel">
      <h3>Rename Map</h3>
      <div class="modal-label">Name</div>
      <input type="text" id="map-rename-name" placeholder="${entry.name}" spellcheck="false" value="${entry.name}">
      <div class="modal-label">Title</div>
      <input type="text" id="map-rename-title" placeholder="${entry.title || entry.name}" spellcheck="false" value="${entry.title || entry.name}">
      <div class="modal-buttons">
        <button class="modal-btn cancel" id="map-rename-cancel">Cancel</button>
        <button class="modal-btn" id="map-rename-confirm">Rename</button>
      </div>
    </div>`;
  modal.classList.add('show');
  modal.querySelector('#map-rename-cancel').addEventListener('click', () => closeMapManageModal());
  const nameEl = modal.querySelector('#map-rename-name');
  const titleEl = modal.querySelector('#map-rename-title');
  nameEl.focus();
  modal.querySelector('#map-rename-confirm').addEventListener('click', async () => {
    const raw = (nameEl.value || '').trim();
    const name = raw.toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
    if (!name) { alert('Enter a valid map name.'); return; }
    const title = (titleEl.value || '').trim() || name;
    try {
      await renameMap(entry.name, name, title, entry.description || '');
      if (currentMapName === entry.name) currentMapName = name;
      closeMapManageModal();
      openMapSelection(true);
      console.log('[engine] map renamed:', entry.name, '→', name);
    } catch (err) {
      alert('Rename failed: ' + err.message);
    }
  });
}

function hideMapSelection() {
  const sel = document.getElementById('map-select');
  if (sel) sel.classList.add('hidden');
}

/* ---- entity teardown for in-place map switching ---- */
function exitPlacementSafe() {
  exitPlacement();
}

function clearMapEntities() {
  for (const g of [ctx.firTrees, ctx.oakTrees, ctx.rocks, ctx.ironRocks]) {
    if (g) ctx.scene.remove(g);
  }
  ctx.firTrees = null; ctx.oakTrees = null; ctx.rocks = null; ctx.ironRocks = null;
  ctx.baseRockMesh = null;
  for (const name of Object.keys(ctx.oreRocks)) {
    const g = ctx.oreRocks[name];
    if (g) ctx.scene.remove(g);
    ctx.oreRocks[name] = null;
  }
  ctx.baseOreMeshes = {};
  for (const bench of ctx.workbenches) ctx.scene.remove(bench);
  ctx.workbenches = [];
  window.__workbenches = [];
  for (const oven of ctx.smithyOvens) { ctx.scene.remove(oven); removeOvenLabel(oven); }
  ctx.smithyOvens = [];
  window.__smithyOvens = [];
  for (const inst of ctx.placedBuildings || []) ctx.scene.remove(inst);
  ctx.placedBuildings = [];
  clearPlacedGeometry();
  clearPendingBox();
  clearEditorNonBuildings();
  exitPlacementSafe();
  for (const npc of ctx.npcs) { ctx.scene.remove(npc.group); removeLabel(npc); }
  ctx.npcs = [];
  window.__npcs = [];
  for (const chest of ctx.chests) ctx.scene.remove(chest.group);
  ctx.chests = [];
  window.__chests = [];
  if (ctx.enemy) { ctx.scene.remove(ctx.enemy.group); removeLabel(ctx.enemy); ctx.enemy = null; }
  window.__enemy = null;
  ctx.treeRespawns = [];
  clearParticles();
  clearWeather();
  brushPreview.length = 0;
  brushClumps.length = 0;
  clearBrush();
  if (ui) {
    if (ui.isNPCOpen()) ui.closeNPCPanel();
    if (ui.isChestOpen()) ui.closeChestPanel();
    if (ui.isSmithyOpen()) ui.closeSmithyPanel();
    if (ui.isCraftingOpen()) ui.closeCraftingPanel();
  }
  if (ui) ui.setGrabbed(false);
  console.log('[engine] old map entities removed');
}

function loadEntities(map) {
  loadEnemyAndNPCs(map);
  loadChests(map);
  loadFirs(map);
  loadOakTrees(map);
  loadRocks(map);
  loadOreRocks(map);
  loadWorkbenches(map);
  loadSmithyOvens(map);
  // Editor-saved maps: also load editor-placed buildings/models and editor-placed enemies
  // (their enemies fall back to spawning as the one legacy enemy when present).
  if (map?.placedBuildings || map?.models) {
    loadEditorBuildings(map);
    loadEditorModels(map);
  }
  restorePlacedGeometry(map.geometry);
  restoreGroundStrokes(map.groundTextureStrokes);
  loadBrushFromMap(map);
  state.enemyRespawnTimer = 0;
  console.log('[engine] entities loaded for', map.name, '— enemy/NPCs/chests/trees/rocks/ores/workbenches/ovens placed');
}

/* ---- map editor ---- */
async function loadIntoEditor(map) {
  // Load a map payload into the editor (shared by the editor Load modal and the map-selection Edit button)
  clearMapEntities();
  editorLoadedName = map?.name || null;
  ctx.map = map;
  restorePlacedGeometry(map.geometry);
  restoreGroundStrokes(map.groundTextureStrokes);
  loadBrushFromMap(map);
  const isEditorMap = !!(map.placedBuildings || map.models || map.enemies);
  let n = 0, m = 0;
  if (isEditorMap) {
    n = loadEditorBuildings(map);
    m = loadEditorModels(map);
    await loadEditorChests(map);
    await loadEditorNPCs(map);
    await loadEditorEnemies(map);
    await loadFirs(map);
    await loadOakTrees(map);
    await loadRocks(map);
    await loadOreRocks(map);
    await loadWorkbenches(map);
    await loadSmithyOvens(map);
  } else {
    loadEntities(map);
    n = loadEditorBuildings(map);
    m = loadEditorModels(map);
    // Migrate the legacy single enemy into editorEnemies so it is clickable/editable
    if (ctx.enemy) {
      ctx.editorEnemies.push(ctx.enemy);
      ctx.enemy = null;
      window.__enemy = null;
      window.__editorEnemies = ctx.editorEnemies;
    }
  }
  console.log('[engine] editor map loaded:', map.name, `(${n} buildings, ${m} models)`);
}

function enterEditor(mapName = null) {
  const load = document.getElementById('load');
  if (load) load.style.display = 'none';
  const overlay = document.getElementById('editor-overlay');
  if (overlay) overlay.classList.add('show');
  hideMainMenu();
  hideMapSelection();
  clearMapEntities();   // spawn an empty map (no entities)
  ctx.map = null;
  state.editorMode = true;
  document.body.classList.add('editor');
  state.pos.set(0, PLAYER_HEIGHT + 6, 0);
  state.vel.set(0, 0, 0);
  ctx.playerGroup.position.copy(state.pos);
  const btnMenu = document.getElementById('btn-menu');
  if (btnMenu) btnMenu.style.display = 'none';
  const lvlBtn = document.getElementById('lvl-button');
  if (lvlBtn) lvlBtn.style.display = 'none';
  if (mapName) {
    editorLoadedName = mapName;
    loadEditorMapFile(mapName).then(map => {
      loadIntoEditor(map);
    }).catch(err => {
      console.error('[engine] editor map load failed:', err.message);
      alert('Load failed: ' + err.message);
    });
    console.log('[engine] map editor entered — loading:', mapName, 'fly mode');
  } else {
    console.log('[engine] map editor entered — empty map, fly mode');
  }
}

function exitEditor() {
  if (state.brushMode) exitBrushMode();
  if (state.geoMode) exitGeoMode();
  const overlay = document.getElementById('editor-overlay');
  if (overlay) overlay.classList.remove('show');
  closeEditorModal();
  state.editorMode = false;
  document.body.classList.remove('editor');
  state.pos.set(0, PLAYER_HEIGHT, 0);
  state.vel.set(0, 0, 0);
  ctx.playerGroup.position.copy(state.pos);
  clearMapEntities();   // discard unsaved editor content
  ctx.map = null;
  showMainMenu();
  editorLoadedName = null;
  const btnMenu = document.getElementById('btn-menu');
  if (btnMenu) btnMenu.style.display = 'none';
  const lvlBtn = document.getElementById('lvl-button');
  if (lvlBtn) lvlBtn.style.display = 'block';
  console.log('[engine] map editor exited');
}


/* ---- Geometry preview (📐) toggle ---- */
function getHintEl() { return document.getElementById('editor-overlay')?.querySelector('.editor-hint'); }

function enterGeoMode() {
  if (state.geoMode) return;
  if (state.brushMode) exitBrushMode();
  // read-only: no placement, no NPC/enemy editing, fly paused
  if (isPlacementOpen()) exitPlacement();
  if (ui) {
    if (ui.isBuildOpen()) ui.closeBuildPanel();
    if (ui.isNPCOpen()) ui.closeNPCPanel();
    if (ui.isChestOpen()) ui.closeChestPanel();
    if (ui.isSmithyOpen()) ui.closeSmithyPanel();
    if (ui.isCraftingOpen()) ui.closeCraftingPanel();
    if (ui.isNPCEditorOpen()) ui.closeNPCEditorPanel();
    if (ui.isEnemyEditorOpen()) ui.closeEnemyEditorPanel();
    if (ui.isChestEditorOpen()) ui.closeChestEditorPanel();
    if (ui.isEditorInventoryOpen()) ui.closeEditorInventoryPanel();
  }
  state.geoMode = true;
  ensureGeoGeoScene();
  for (const item of placedGeometry) geoPlacedScene.add(item.group);
  const overlay = document.getElementById('geo-viewports');
  if (overlay) overlay.classList.add('show');
  refreshGeoLabels();
  buildGeoTextureDropdown();
  refreshGeoTextureLabel();
  const hint = getHintEl();
  if (hint) hint.textContent = 'front · side · top · LMB drag: edge = resize · corner = diagonal resize · center = move box · LMB drag in empty space: draw box · RMB: cancel · Ctrl+D: commit · middle-mouse drag: pan · scroll: zoom · click 📐 / ESC to exit';
  console.log('[engine] geometry preview on — read-only 3-viewport wireframe');
}

function exitGeoMode() {
  if (!state.geoMode) return;
  clearPendingBox();
  for (const item of placedGeometry) ctx.scene.add(item.group);
  state.geoMode = false;
  const overlay = document.getElementById('geo-viewports');
  if (overlay) overlay.classList.remove('show');
  closeGeoDropdowns();
  const hint = getHintEl();
  if (hint && state.editorMode) hint.innerHTML = 'SPACE up &nbsp;·&nbsp; CTRL down &nbsp;·&nbsp; SHIFT faster &nbsp;·&nbsp; W A S D move &nbsp;·&nbsp; F build &nbsp;·&nbsp; click NPC to edit &nbsp;·&nbsp; ESC exit';
  console.log('[engine] geometry preview off');
}

function toggleGeoMode() {
  if (state.geoMode) exitGeoMode();
  else enterGeoMode();
}

/* ---- Lvl mode: elevated camera looking at sun/moon, then the sky eyes ----
   Enter/exit is a small state flip mirroring the geo/brush mode patterns.
   Camera disconnects from the player; it hovers 50m above the highest hitbox
   in the player's vertical column and looks at the sun (day) or moon (night).
   Arrows step through the focus sequence: [sun/moon, 5 sky eyes]. */
let lvlFocus = 0;
const lvlCamPos = new THREE.Vector3();
const lvlCamFrom = new THREE.Vector3();
let lvlPhaseStart = 0;
let lvlRiseDone = false;  // true once the rise animation completes (stats overlay shown)
const LVL_LOOK_DUR = 1.2;   // seconds of looking first
const LVL_MOVE_DUR = 2.0;   // seconds of rising to the final spot
const lvlEyeCount = () => (ctx.sky && Array.isArray(ctx.sky.eyes)) ? ctx.sky.eyes.length : 0;
const lvlNight = () => (ctx.sky?._lastVisibility ?? 1) < 0.5;
function lvlObjectHeight(focus) {
  if (focus === 0) {
    if (lvlNight()) {
      const m = ctx.sky && ctx.sky.moonMesh;
      return m ? m.scale.x : 140;
    }
    return 90; // sun sphere radius 45 -> full height 90
  }
  const eye = ctx.sky && ctx.sky.eyes && ctx.sky.eyes[focus - 1];
  return eye && eye.mesh ? eye.baseScale : 80;  // fixed open-state size; blinking scale would shake the camera
}

function lvlFocusTarget(idx) {
  if (!ctx.sky) return null;
  if (idx === 0) {
    // sun (day) or moon (night), rendered at 735m like the sky meshes
    if (lvlNight()) {
      const d = ctx.sky._moonDir;
      if (d) return d.clone().multiplyScalar(735);
      return ctx.sky.moon.position.clone();
    }
    const s = ctx.sky.sun.position;
    return s.clone().multiplyScalar(735 / 200);
  }
  const i = idx - 1;
  const eye = ctx.sky.eyes[i];
  if (!eye || !eye.mesh) return null;
  return eye.mesh.position.clone();
}

function lvlStepFocus(delta) {
  if (!state.lvlMode) return;
  const n = 1 + lvlEyeCount();
  lvlFocus = (lvlFocus + delta + n) % n;
  clearSkillTreesSelection();
}

function enterLvlMode() {
  if (state.lvlMode) return;
  if (state.geoMode) exitGeoMode();
  if (state.brushMode) exitBrushMode();
  if (isPlacementOpen()) exitPlacement();
  if (ui) {
    if (ui.isBuildOpen()) ui.closeBuildPanel();
    if (ui.isNPCOpen()) ui.closeNPCPanel();
    if (ui.isChestOpen()) ui.closeChestPanel();
    if (ui.isSmithyOpen()) ui.closeSmithyPanel();
    if (ui.isCraftingOpen()) ui.closeCraftingPanel();
    if (ui.isInventoryOpen()) ui.setInventoryOpen(false);
    if (ui.isTimeWeatherOpen()) ui.closeTimeWeatherPanel();
  }
  state.lvlMode = true;
  lvlFocus = 0;
  lvlRiseDone = false;
  hideAllTrees(ctx);
  document.body.classList.add('lvl-mode');
  if (ctx.playerGroup) ctx.playerGroup.visible = false;
  if (ui && ui.setLvlStatsVisible) ui.setLvlStatsVisible(false);
  const top = highestTopAtPlayer(state.pos);
  lvlCamPos.set(state.pos.x, top + 50, state.pos.z);
  if (ui && ui.setLvlHidden) ui.setLvlHidden(true);
  const lvlBtn = document.getElementById('lvl-button');
  if (lvlBtn) lvlBtn.style.display = 'none';
  const btnMenu = document.getElementById('btn-menu');
  if (btnMenu) btnMenu.style.display = 'none';
  // Smooth transition: camera rises from directly on the sun (looking straight
  // at it from the follow spot) to above the sun (elevated spot, sun/moon at the bottom)
  lvlCamFrom.copy(ctx.camera.position);
  lvlPhaseStart = performance.now();
  const btn = document.getElementById('lvl-button');
  if (btn) btn.classList.add('active');
  for (const id of ['lvl-left-btn', 'lvl-right-btn', 'lvl-back-btn']) {
    const el = document.getElementById(id);
    if (el) el.style.display = 'block';
  }
  console.log('[engine] lvl system on — elevated camera');
}

function exitLvlMode() {
  if (!state.lvlMode) return;
  state.lvlMode = false;
  lvlRiseDone = false;
  hideSkillPanel();
  hideAllTrees(ctx);
  document.body.classList.remove('lvl-mode');
  if (ctx.playerGroup) ctx.playerGroup.visible = true;
  if (ui && ui.setLvlStatsVisible) ui.setLvlStatsVisible(false);
  if (ui && ui.setLvlHidden) ui.setLvlHidden(false);
  const lvlBtn = document.getElementById('lvl-button');
  if (lvlBtn) lvlBtn.style.display = 'block';
  const btn = document.getElementById('lvl-button');
  if (btn) btn.classList.remove('active');
  const btnMenu = document.getElementById('btn-menu');
  if (btnMenu) btnMenu.style.display = 'block';
  for (const id of ['lvl-left-btn', 'lvl-right-btn', 'lvl-back-btn']) {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  }
  console.log('[engine] lvl system off');
}

function toggleLvlMode() {
  if (state.lvlMode) exitLvlMode();
  else enterLvlMode();
}

/* Per-frame lvl-mode camera update: smoothly transition the camera from directly on the
   sun (looking straight at it) to above the sun (elevated spot, sun/moon at the bottom of the
   screen). */
function updateLvlCamera(dt) {
  if (!ctx.camera) return;
  updateSkillTrees(lvlFocus, dt);
  updateSkillPanel();
  const goal = lvlFocusTarget(lvlFocus) || new THREE.Vector3(0, 735, 0);
  const dur = LVL_LOOK_DUR + LVL_MOVE_DUR;
  const t = Math.min(1, (performance.now() - lvlPhaseStart) / 1000 / dur);
  const ease = t * t * (3 - 2 * t);  // smoothstep
  ctx.camera.position.lerpVectors(lvlCamFrom, lvlCamPos, ease);
  const fovRad = THREE.MathUtils.degToRad(ctx.camera.fov);
  const d = goal.distanceTo(ctx.camera.position);
  const halfTan = Math.tan(0.5 * fovRad);
  const objH = lvlObjectHeight(lvlFocus);
  // ndc height of the object; camera center will sit so its bottom lands on the screen bottom
  const ndcH = objH / (d * halfTan);
  const tilt = Math.atan(halfTan * Math.max(0, 1 - ndcH / 2));
  ctx.camera.lookAt(goal);            // directly on the sun
  ctx.camera.rotateX(tilt * ease);    // eases into above-the-sun framing
  if (t >= 1) lvlRiseDone = true;
  // When the rise completes, show the ethereal stats overlay anchored above the sun/moon
  const show = lvlRiseDone && lvlFocus === 0 && !!goal;
  if (ui && ui.setLvlStatsVisible) ui.setLvlStatsVisible(show);
  if (show) {
    if (ui && ui.renderLvlStats) ui.renderLvlStats();
    const v = goal.clone().project(ctx.camera);
    const x = (v.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-v.y * 0.5 + 0.5) * window.innerHeight;
    const fovRad2 = THREE.MathUtils.degToRad(ctx.camera.fov);
    const halfTan2 = Math.tan(0.5 * fovRad2);
    const d2 = goal.distanceTo(ctx.camera.position);
    const sizePx = lvlObjectHeight(lvlFocus) / (d2 * halfTan2) * (window.innerHeight / 2);
    const objTop = y - sizePx / 2;
    const el = ui.lvlStatsEl;
    if (el) {
      const mw = window.innerWidth, mh = window.innerHeight;
      el.style.left = Math.max(200, Math.min(mw - 200, x)) + 'px';
      el.style.top = Math.max(30, Math.min(mh - 40, objTop - 34)) + 'px';
    }
  }
}

/* ---- Brush mode (🖌): paint grass clumps onto the map geometry ---- */
const brushRaycaster = new THREE.Raycaster();
let brushGhost = null;           // ghost circle showing the brush footprint
let brushLastClient = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
let brushPreview = [];           // uncommitted preview clumps (live stroke)
const brushClumps = [];          // committed brushed clumps: {x,y,z,scale,blades,yaw}
let brushDrag = null;
let brushLastPaint = null;
const BRUSH_SHADERS = [
  { name: 'grass', label: 'Grass' },
  { name: 'texture', label: 'Texture' },
];
let brushShader = 'grass';
const brushConfig = { size: 4.0, count: 40, scale: 1.0, variant: 'auto' };
const textureBrushConfig = { width: 0.35, textureName: 'stone_tile' };
let texturePreviewPoint = null;   // live uncommitted stroke state (current face UV path)
const TEXTURE_OVERLAY_SIZE = 1024;  // per-face canvas resolution (matches the base texture)

// 6 box faces: [rot, scaleX, scaleY, normal, uv(lx,ly,lz) -> [u,v]]
const TEXTURE_FACE_SPECS = [
  { key: '+x', rot: [0, Math.PI / 2, 0],  scale: ['z', 'y'], normal: [1, 0, 0], uv: (lx, ly, lz) => [0.5 - lz, 0.5 + ly] },
  { key: '-x', rot: [0, -Math.PI / 2, 0], scale: ['z', 'y'], normal: [-1, 0, 0], uv: (lx, ly, lz) => [0.5 + lz, 0.5 + ly] },
  { key: '+y', rot: [-Math.PI / 2, 0, 0], scale: ['x', 'z'], normal: [0, 1, 0], uv: (lx, ly, lz) => [0.5 + lx, 0.5 - lz] },
  { key: '-y', rot: [Math.PI / 2, 0, 0],  scale: ['x', 'z'], normal: [0, -1, 0], uv: (lx, ly, lz) => [0.5 + lx, 0.5 + lz] },
  { key: '+z', rot: [0, 0, 0],             scale: ['x', 'y'], normal: [0, 0, 1], uv: (lx, ly, lz) => [0.5 + lx, 0.5 + ly] },
  { key: '-z', rot: [Math.PI, 0, 0],       scale: ['x', 'y'], normal: [0, 0, -1], uv: (lx, ly, lz) => [0.5 + lx, 0.5 - ly] },
];


function pickBrushBlades(variant) {
  if (variant === 'auto') {
    const roll = Math.random();
    return roll < 0.30 ? 8 : (roll < 0.75 ? 12 : 16);
  }
  return parseInt(variant, 10) || 12;
}

function brushSurfacePoint(clientX, clientY) {
  const ndc = new THREE.Vector2((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
  brushRaycaster.setFromCamera(ndc, ctx.camera);
  const ignore = new Set([...(ctx.brush || [])]);
  if (brushGhost) ignore.add(brushGhost);
  // entities (player, NPCs, chests, enemies, trees, rocks, workbenches, ovens)
  // are excluded — only the geometry (terrain, placed boxes, buildings, models) counts
  for (const root of [ctx.playerGroup, ctx.enemy && ctx.enemy.group, ...(ctx.npcs || []).map(n => n.group),
                     ...(ctx.chests || []).map(c => c.group), ...(ctx.editorEnemies || []).map(e => e.group),
                     ctx.firTrees, ctx.oakTrees, ctx.rocks, ctx.ironRocks,
                     ...Object.values(ctx.oreRocks || {}), ...(ctx.workbenches || []), ...(ctx.smithyOvens || [])]) {
    if (root) ignore.add(root);
  }
  const hits = brushRaycaster.intersectObjects(ctx.scene.children, true);
  const hit = hits.find(h => {
    if (ignore.has(h.object)) return false;
    let o = h.object;
    while (o) {
      if (ignore.has(o)) return false;
      o = o.parent;
    }
    return true;
  });
  if (!hit) return null;
  return hit.point;
}

/* ---- texture brush: free-hand strokes over placed geometry ---- */
function getOverlayImage(textureName) {
  const tex = textureCache[textureName];
  if (!tex) return null;
  return tex.image || tex.source?.data || null;
}

// Scale the texture image so one tile covers GEO_DEFAULT_DEPTH world units,
// matching the triplanar tiling used on the base geometry.
function scaleOverlayPattern(ctx2d, img, pixelsPerWorld) {
  if (!img) return null;
  const pattern = ctx2d.createPattern(img, 'repeat');
  if (pattern && img.width > 0 && img.height > 0) {
    const sx = (GEO_DEFAULT_DEPTH * pixelsPerWorld) / img.width;
    const sy = (GEO_DEFAULT_DEPTH * pixelsPerWorld) / img.height;
    if (typeof DOMMatrix !== 'undefined') pattern.setTransform(new DOMMatrix().scale(sx, sy));
    else pattern.setTransform({ a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 });
  }
  return pattern;
}

function ensureOverlay(item) {
  if (item.overlayGroup) return item.overlayGroup;
  const size = item.size;
  const group = new THREE.Group();
  group.position.set(item.center.x, item.center.y, item.center.z);
  item.canvases = {};
  item.faceTextures = {};
  for (const face of TEXTURE_FACE_SPECS) {
    const canvas = document.createElement('canvas');
    canvas.width = TEXTURE_OVERLAY_SIZE;
    canvas.height = TEXTURE_OVERLAY_SIZE;
    item.canvases[face.key] = canvas;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;
    tex.generateMipmaps = false;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    item.faceTextures[face.key] = tex;
    const mat = new THREE.MeshStandardMaterial({
      map: tex, transparent: true, roughness: 0.9, metalness: 0.0,
      alphaTest: 0.05, depthWrite: false, polygonOffset: true,
      polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    plane.rotation.set(face.rot[0], face.rot[1], face.rot[2]);
    plane.scale.set(size[face.scale[0]], size[face.scale[1]], 1);
    const nrm = face.normal;
    plane.position.set(
      nrm[0] * (size.x / 2 + 0.02),
      nrm[1] * (size.y / 2 + 0.02),
      nrm[2] * (size.z / 2 + 0.02)
    );
    plane.userData.face = face.key;
    plane.castShadow = false;
    plane.receiveShadow = false;
    group.add(plane);
  }
  ctx.scene.add(group);
  item.overlayGroup = group;
  redrawOverlay(item);
  return group;
}

function faceUV(hit, item) {
  const size = item.size;
  const lx = (hit.x - item.center.x) / size.x;
  const ly = (hit.y - item.center.y) / size.y;
  const lz = (hit.z - item.center.z) / size.z;
  const abs = [Math.abs(lx), Math.abs(ly), Math.abs(lz)];
  const axes = ['x', 'y', 'z'];
  let best = 0;
  for (let i = 1; i < 3; i++) if (abs[i] > abs[best]) best = i;
  const axis = axes[best];
  const side = axis === 'x' ? (lx >= 0 ? '+' : '-') : axis === 'y' ? (ly >= 0 ? '+' : '-') : (lz >= 0 ? '+' : '-');
  const key = side + axis;
  const spec = TEXTURE_FACE_SPECS.find(f => f.key === key);
  if (!spec) return null;
  const [u, v] = spec.uv(lx, ly, lz);
  return { key, u: Math.min(1, Math.max(0, u)), v: Math.min(1, Math.max(0, v)) };
}

function drawFaceStroke(item, faceKey, points, widthWorld, textureName) {
  if (!points || points.length < 2) return;
  const spec = TEXTURE_FACE_SPECS.find(f => f.key === faceKey);
  const faceWidthWorld = item.size[spec.scale[0]];
  const canvas = item.canvases[faceKey];
  const ctx2d = canvas.getContext('2d');
  const pixelsPerWorld = canvas.width / Math.max(0.001, faceWidthWorld);
  const widthPx = Math.max(2, widthWorld * pixelsPerWorld);
  const img = getOverlayImage(textureName);
  const pattern = scaleOverlayPattern(ctx2d, img, pixelsPerWorld);
  ctx2d.lineCap = 'round';
  ctx2d.lineJoin = 'round';
  ctx2d.lineWidth = widthPx;
  ctx2d.strokeStyle = pattern || '#b9b0a0';
  ctx2d.beginPath();
  ctx2d.moveTo(points[0].u * canvas.width, points[0].v * canvas.height);
  for (let i = 1; i < points.length; i++) ctx2d.lineTo(points[i].u * canvas.width, points[i].v * canvas.height);
  ctx2d.stroke();
}

function redrawOverlay(item, previewStrokes = null) {
  for (const face of TEXTURE_FACE_SPECS) {
    const canvas = item.canvases[face.key];
    const ctx2d = canvas.getContext('2d');
    ctx2d.clearRect(0, 0, canvas.width, canvas.height);
    for (const stroke of (item.strokes || [])) {
      if (stroke.face !== face.key) continue;
      drawFaceStroke(item, face.key, stroke.points, stroke.width, stroke.texture);
    }
    if (previewStrokes) {
      for (const p of previewStrokes) {
        if (p.face !== face.key) continue;
        drawFaceStroke(item, face.key, p.points, p.width, p.texture);
      }
    }
    item.faceTextures[face.key].needsUpdate = true;
  }
}

// ---- ground texture brush: free-hand strokes over the terrain ---- */
const GROUND_OVERLAY_SIZE = 1024;
let groundCanvas = null;
let groundTexture = null;
let groundOverlayGroup = null;
const groundStrokes = [];

function groundUV(hit) {
  // world point -> UV over the MAP_SIZE x MAP_SIZE ground plane
  const u = (hit.x + MAP_SIZE / 2) / MAP_SIZE;
  const v = (MAP_SIZE / 2 - hit.z) / MAP_SIZE;
  return { u: Math.min(1, Math.max(0, u)), v: Math.min(1, Math.max(0, v)) };
}

function ensureGroundOverlay() {
  if (groundOverlayGroup) return groundOverlayGroup;
  const group = new THREE.Group();
  group.position.set(0, GROUND_Y + 0.02, 0);
  const canvas = document.createElement('canvas');
  canvas.width = GROUND_OVERLAY_SIZE;
  canvas.height = GROUND_OVERLAY_SIZE;
  groundCanvas = canvas;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.generateMipmaps = false;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  groundTexture = tex;
  const mat = new THREE.MeshStandardMaterial({
    map: tex, transparent: true, roughness: 0.9, metalness: 0.0,
    alphaTest: 0.05, depthWrite: false, polygonOffset: true,
    polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  plane.rotation.x = -Math.PI / 2;
  plane.scale.set(MAP_SIZE, MAP_SIZE, 1);
  plane.userData.face = 'ground';
  plane.castShadow = false;
  plane.receiveShadow = false;
  group.add(plane);
  ctx.scene.add(group);
  groundOverlayGroup = group;
  redrawGroundOverlay(null);
  return group;
}

function drawGroundStroke(points, widthWorld, textureName) {
  if (!points || points.length < 2) return;
  const canvas = groundCanvas;
  const ctx2d = canvas.getContext('2d');
  const pixelsPerWorld = canvas.width / MAP_SIZE;
  const widthPx = Math.max(2, widthWorld * pixelsPerWorld);
  const img = getOverlayImage(textureName);
  const pattern = scaleOverlayPattern(ctx2d, img, pixelsPerWorld);
  ctx2d.lineCap = 'round';
  ctx2d.lineJoin = 'round';
  ctx2d.lineWidth = widthPx;
  ctx2d.strokeStyle = pattern || '#b9b0a0';
  ctx2d.beginPath();
  ctx2d.moveTo(points[0].u * canvas.width, points[0].v * canvas.height);
  for (let i = 1; i < points.length; i++) ctx2d.lineTo(points[i].u * canvas.width, points[i].v * canvas.height);
  ctx2d.stroke();
}

function redrawGroundOverlay(previewStroke = null) {
  if (!groundCanvas) return;
  const ctx2d = groundCanvas.getContext('2d');
  ctx2d.clearRect(0, 0, groundCanvas.width, groundCanvas.height);
  for (const stroke of groundStrokes) {
    drawGroundStroke(stroke.points, stroke.width, stroke.texture);
  }
  if (previewStroke) {
    drawGroundStroke(previewStroke.points, previewStroke.width, previewStroke.texture);
  }
  if (groundTexture) groundTexture.needsUpdate = true;
}

function removeGroundOverlay() {
  if (!groundOverlayGroup) return;
  ctx.scene.remove(groundOverlayGroup);
  for (const plane of groundOverlayGroup.children) {
    plane.geometry.dispose();
    plane.material.dispose();
  }
  groundOverlayGroup = null;
  groundCanvas = null;
  groundTexture = null;
}

function clearGroundStrokes() {
  groundStrokes.length = 0;
  removeGroundOverlay();
}

function snapshotGroundStrokes() {
  return groundStrokes.map(s => ({
    texture: s.texture,
    width: s.width,
    points: s.points.map(p => ({ u: p.u, v: p.v })),
  }));
}

function restoreGroundStrokes(defs) {
  groundStrokes.length = 0;
  for (const d of defs || []) {
    if (!d) continue;
    groundStrokes.push({
      texture: d.texture || 'dirt',
      width: d.width || 0.35,
      points: (d.points || []).map(p => ({ u: p.u != null ? p.u : 0, v: p.v != null ? p.v : 0 })),
    });
  }
  if (groundStrokes.length) {
    ensureGroundOverlay();
    redrawGroundOverlay(null);
  } else {
    removeGroundOverlay();
  }
}

function textureBrushSurfacePoint(clientX, clientY) {
  const ndc = new THREE.Vector2((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
  brushRaycaster.setFromCamera(ndc, ctx.camera);
  const ignore = new Set([...(ctx.brush || [])]);
  if (brushGhost) ignore.add(brushGhost);
  for (const root of [ctx.playerGroup, ctx.enemy && ctx.enemy.group, ...(ctx.npcs || []).map(n => n.group),
                     ...(ctx.chests || []).map(c => c.group), ...(ctx.editorEnemies || []).map(e => e.group),
                     ctx.firTrees, ctx.oakTrees, ctx.rocks, ctx.ironRocks,
                     ...Object.values(ctx.oreRocks || {}), ...(ctx.workbenches || []), ...(ctx.smithyOvens || [])]) {
    if (root) ignore.add(root);
  }
  const hits = brushRaycaster.intersectObjects(ctx.scene.children, true);
  let hit = null;
  for (const h of hits) {
    let o = h.object;
    if (ignore.has(h.object)) continue;
    let skip = false;
    while (o) { if (ignore.has(o)) { skip = true; break; } o = o.parent; }
    if (skip) continue;
    // ground overlay plane / terrain → ground stroke
    if (h.object.userData && h.object.userData.face === 'ground') { hit = h; break; }
    if (h.object === ctx.terrain) { hit = h; break; }
    // overlay-plane hit → find owning item (plane's parent is the overlay group)
    if (h.object.userData && h.object.userData.face) {
      const item = placedGeometry.find(i => i.overlayGroup === h.object.parent);
      if (!item) continue;
      hit = h; break;
    }
    // box-group hit → find owning item
    o = h.object;
    while (o && o !== ctx.scene) {
      if (o.userData && o.userData.box) {
        const item = placedGeometry.find(i => i.group === o);
        if (item) { hit = h; break; }
      }
      o = o.parent;
    }
    if (hit) break;
  }
  if (!hit) return null;
  // ground hit (terrain or ground overlay plane)
  if (hit.object === ctx.terrain || (hit.object.userData && hit.object.userData.face === 'ground')) {
    const uv = groundUV(hit.point);
    return uv ? { point: hit.point.clone(), ground: true, u: uv.u, v: uv.v } : null;
  }
  let o = hit.object;
  while (o && o !== ctx.scene) {
    if (o.userData && o.userData.box) {
      const item = placedGeometry.find(i => i.group === o);
      if (item) {
        const uv = faceUV(hit.point, item);
        return uv ? { point: hit.point.clone(), item, key: uv.key, u: uv.u, v: uv.v } : null;
      }
    }
    if (o.userData && o.userData.face) {
      const item = placedGeometry.find(i => i.overlayGroup === o.parent);
      if (item) {
        const uv = faceUV(hit.point, item);
        return uv ? { point: hit.point.clone(), item, key: uv.key, u: uv.u, v: uv.v } : null;
      }
    }
    o = o.parent;
  }
  return null;
}

function refreshBrushLabel() {
  const btn = document.getElementById('brush-shader-btn');
  const t = BRUSH_SHADERS.find(x => x.name === brushShader);
  if (btn) btn.textContent = t ? t.label : 'Grass';
}

function refreshBrushSettings() {
  const sizeEl = document.getElementById('brush-size');
  const countEl = document.getElementById('brush-count');
  const scaleEl = document.getElementById('brush-scale');
  const variantEl = document.getElementById('brush-variant');
  const textureEl = document.getElementById('brush-texture');
  const isTexture = brushShader === 'texture';
  if (sizeEl) brushConfig.size = parseFloat(sizeEl.value);
  if (countEl) brushConfig.count = parseInt(countEl.value, 10);
  if (scaleEl) brushConfig.scale = parseFloat(scaleEl.value);
  if (variantEl) brushConfig.variant = variantEl.value;
  if (textureEl) textureBrushConfig.textureName = textureEl.value;
  const sizeVal = document.getElementById('brush-size-val');
  const countVal = document.getElementById('brush-count-val');
  const scaleVal = document.getElementById('brush-scale-val');
  const textureVal = document.getElementById('brush-texture-val');
  if (isTexture) {
    textureBrushConfig.width = parseFloat(sizeEl && sizeEl.value ? sizeEl.value : 0.35);
    if (sizeVal) sizeVal.textContent = `${textureBrushConfig.width.toFixed(2)}m`;
    if (textureVal) textureVal.textContent = textureBrushConfig.textureName;
    if (countVal) countVal.textContent = '';
    if (scaleVal) scaleVal.textContent = '';
  } else {
    if (sizeVal) sizeVal.textContent = `${brushConfig.size.toFixed(1)}m`;
    if (countVal) countVal.textContent = `${brushConfig.count}`;
    if (scaleVal) scaleVal.textContent = `${brushConfig.scale.toFixed(1)}×`;
    if (textureVal) textureVal.textContent = '';
  }
  const countRow = countEl && countEl.closest('label');
  const scaleRow = scaleEl && scaleEl.closest('label');
  const variantRow = variantEl && variantEl.closest('label');
  const textureRow = textureEl && textureEl.closest('label');
  if (countRow) countRow.style.display = isTexture ? 'none' : '';
  if (scaleRow) scaleRow.style.display = isTexture ? 'none' : '';
  if (variantRow) variantRow.style.display = isTexture ? 'none' : '';
  if (textureRow) textureRow.style.display = isTexture ? '' : 'none';
  if (state.brushMode) updateBrushGhost(brushLastClient.x, brushLastClient.y);
}

function buildBrushDropdown() {
  const dd = document.getElementById('brush-dropdown');
  if (!dd) return;
  dd.innerHTML = BRUSH_SHADERS.map(t =>
    `<button class="brush-item${brushShader === t.name ? ' active' : ''}" data-shader="${t.name}"><span class="geo-label-text">${t.label}</span></button>`).join('');
}

function updateBrushPanel() {
  const panel = document.getElementById('brush-panel');
  if (panel) panel.classList.toggle('show', state.brushMode);
  refreshBrushLabel();
  buildBrushDropdown();
  refreshBrushSettings();
}

function loadBrushFromMap(map) {
  const defs = (map && map.brush) || [];
  brushClumps.length = 0;
  for (const d of defs) {
    brushClumps.push({ x: d.x || 0, y: d.y || 0, z: d.z || 0, scale: d.scale || 1, blades: d.blades || 12, yaw: d.yaw || 0 });
  }
  loadBrush(brushClumps);
}

const BRUSH_MAX_CLUMPS = 4000;

function ensureBrushGhost() {
  if (brushGhost) return brushGhost;
  const group = new THREE.Group();
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(1, 48),
    new THREE.MeshBasicMaterial({ color: 0xf3d98c, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false })
  );
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 1.0, 48),
    new THREE.MeshBasicMaterial({ color: 0xf3d98c, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false })
  );
  group.add(disc);
  group.add(ring);
  group.visible = false;
  group.renderOrder = 5;
  ctx.scene.add(group);
  brushGhost = group;
  return group;
}

function updateBrushGhost(clientX, clientY) {
  const ghost = ensureBrushGhost();
  brushLastClient = { x: clientX, y: clientY };
  const isTexture = brushShader === 'texture';
  if (isTexture) {
    const hit = textureBrushSurfacePoint(clientX, clientY);
    if (!hit) { ghost.visible = false; return; }
    const radius = textureBrushConfig.width;
    ghost.visible = true;
    if (hit.ground) {
      // flat circle lying on the ground plane
      ghost.rotation.set(-Math.PI / 2, 0, 0);
      ghost.position.copy(hit.point);
      ghost.position.y += 0.06;
      ghost.scale.set(radius, radius, 1);
    } else {
      // circle lying in the plane of the faced wall (oriented to its normal)
      const spec = TEXTURE_FACE_SPECS.find(f => f.key === hit.key);
      if (spec) {
        ghost.rotation.set(spec.rot[0], spec.rot[1], spec.rot[2]);
        // ghost sits on the face surface (the overlay plane is offset 0.02 along
        // the normal): pull it back to the box surface, then sit slightly above it.
        ghost.position.copy(hit.point);
        ghost.position.x -= spec.normal[0] * 0.02;
        ghost.position.y -= spec.normal[1] * 0.02;
        ghost.position.z -= spec.normal[2] * 0.02;
        ghost.position.x += spec.normal[0] * 0.06;
        ghost.position.y += spec.normal[1] * 0.06;
        ghost.position.z += spec.normal[2] * 0.06;
      } else {
        ghost.rotation.set(-Math.PI / 2, 0, 0);
        ghost.position.copy(hit.point);
        ghost.position.y += 0.06;
      }
      ghost.scale.set(radius, radius, 1);
    }
    const color = 0xf3d98c;
    ghost.children[0].material.color.set(color);
    ghost.children[1].material.color.set(color);
    return;
  }
  const hit = brushSurfacePoint(clientX, clientY);
  if (!hit) { ghost.visible = false; return; }
  const radius = brushConfig.size;
  const existing = brushClumps.concat(brushPreview);
  const blocked = existing.length >= BRUSH_MAX_CLUMPS
    || existing.some(c => Math.hypot(c.x - hit.x, c.z - hit.z) < radius * 0.9);
  ghost.visible = true;
  ghost.rotation.set(-Math.PI / 2, 0, 0);
  ghost.position.copy(hit);
  ghost.position.y += 0.12;
  ghost.scale.set(radius, radius, 1);
  const color = blocked ? 0xb0b0a8 : 0xf3d98c;
  ghost.children[0].material.color.set(color);
  ghost.children[1].material.color.set(color);
}

function removeBrushGhost() {
  if (!brushGhost) return;
  ctx.scene.remove(brushGhost);
  brushGhost.children.forEach(c => { c.geometry.dispose(); c.material.dispose(); });
  brushGhost = null;
}

function paintBrushAt(clientX, clientY, preview = false) {
  const isTexture = brushShader === 'texture';
  if (isTexture) {
    const hit = textureBrushSurfacePoint(clientX, clientY);
    if (!hit) return false;
    // ground stroke
    if (hit.ground) {
      ensureGroundOverlay();
      if (!brushDrag || brushDrag.ground !== true) {
        brushDrag = { ground: true, points: [], started: true };
      }
      const point = { u: hit.u, v: hit.v };
      brushDrag.points.push(point);
      const previewStroke = { texture: textureBrushConfig.textureName, width: textureBrushConfig.width, points: brushDrag.points };
      redrawGroundOverlay(previewStroke);
      return true;
    }
    // start a stroke or extend the current stroke
    const item = hit.item;
    if (!item) return false;
    ensureOverlay(item);
    if (!brushDrag || brushDrag.ground || brushDrag.face !== hit.key || brushDrag.item !== item) {
      // Finalize the previous face of the stroke (before switching faces).
      if (brushDrag && brushDrag.item && brushDrag.points.length) {
        brushDrag.dragStrokes = brushDrag.dragStrokes || [];
        brushDrag.dragStrokes.push({ face: brushDrag.face, texture: textureBrushConfig.textureName, width: textureBrushConfig.width, points: brushDrag.points });
      }
      brushDrag = { item, face: hit.key, points: [], dragStrokes: brushDrag ? (brushDrag.dragStrokes || []) : [], started: true };
    }
    const point = { u: hit.u, v: hit.v };
    brushDrag.points.push(point);
    const previewStrokes = [...(brushDrag.dragStrokes || []), { face: hit.key, texture: textureBrushConfig.textureName, width: textureBrushConfig.width, points: brushDrag.points }];
    redrawOverlay(item, previewStrokes);
    return true;
  }
  const hit = brushSurfacePoint(clientX, clientY);
  if (!hit) return false;
  const radius = brushConfig.size;
  const count = brushConfig.count;
  const scale = brushConfig.scale;
  const center = hit;
  // no painting onto surfaces that already carry a brush — skip the stroke
  const existing = (preview ? brushClumps.concat(brushPreview) : brushClumps);
  if (existing.length >= BRUSH_MAX_CLUMPS) return false;
  if (existing.some(c => Math.hypot(c.x - center.x, c.z - center.z) < radius * 0.9)) return false;
  const defs = [];
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.sqrt(Math.random()) * radius;
    const x = center.x + Math.cos(angle) * dist;
    const z = center.z + Math.sin(angle) * dist;
    const blades = pickBrushBlades(brushConfig.variant);
    defs.push({ x, y: center.y, z, scale: scale * (0.72 + Math.random() * 0.82), blades, yaw: Math.random() * Math.PI * 2 });
  }
  if (preview) {
    brushPreview.push(...defs);
    loadBrush(brushClumps.concat(brushPreview));
  } else {
    brushClumps.push(...defs);
    loadBrush(brushClumps);
  }
  return true;
}

function clearBrushClumps() {
  brushClumps.length = 0;
  brushPreview.length = 0;
  brushDrag = null;
  clearBrush();
  for (const item of placedGeometry) {
    item.strokes = [];
    if (item.overlayGroup) redrawOverlay(item);
  }
  clearGroundStrokes();
}

function enterBrushMode() {
  if (state.brushMode) return;
  if (state.geoMode) exitGeoMode();
  if (isPlacementOpen()) exitPlacement();
  if (ui) {
    if (ui.isBuildOpen()) ui.closeBuildPanel();
    if (ui.isNPCOpen()) ui.closeNPCPanel();
    if (ui.isChestOpen()) ui.closeChestPanel();
    if (ui.isSmithyOpen()) ui.closeSmithyPanel();
    if (ui.isCraftingOpen()) ui.closeCraftingPanel();
    if (ui.isNPCEditorOpen()) ui.closeNPCEditorPanel();
    if (ui.isEnemyEditorOpen()) ui.closeEnemyEditorPanel();
    if (ui.isChestEditorOpen()) ui.closeChestEditorPanel();
    if (ui.isEditorInventoryOpen()) ui.closeEditorInventoryPanel();
  }
  state.brushMode = true;
  ensureBrushGhost();
  updateBrushPanel();
  const hint = getHintEl();
  if (hint) hint.textContent = 'brush · LMB drag: paint grass · move along the surface · scroll: zoom · click 🖌 / ESC to exit';
  console.log('[engine] brush mode on — paint grass on the geometry');
}

function exitBrushMode() {
  if (!state.brushMode) return;
  state.brushMode = false;
  brushDrag = null;
  brushLastPaint = null;
  removeBrushGhost();
  const panel = document.getElementById('brush-panel');
  if (panel) panel.classList.remove('show');
  closeBrushDropdown();
  const hint = getHintEl();
  if (hint && state.editorMode) hint.innerHTML = 'SPACE up &nbsp;·&nbsp; CTRL down &nbsp;·&nbsp; SHIFT faster &nbsp;·&nbsp; W A S D move &nbsp;·&nbsp; F build &nbsp;·&nbsp; click NPC to edit &nbsp;·&nbsp; ESC exit';
  console.log('[engine] brush mode off');
}

function toggleBrushMode() {
  if (state.brushMode) exitBrushMode();
  else enterBrushMode();
}

function closeBrushDropdown() {
  const dd = document.getElementById('brush-dropdown');
  if (dd) dd.classList.remove('show');
}

function attachBrushPanel() {
  const shaderBtn = document.getElementById('brush-shader-btn');
  const dropdown = document.getElementById('brush-dropdown');
  if (shaderBtn && dropdown) {
    shaderBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const wasHidden = dropdown.classList.contains('show');
      closeBrushDropdown();
      if (!wasHidden) dropdown.classList.add('show');
    });
    dropdown.addEventListener('click', (e) => {
      e.stopPropagation();
      const item = e.target.closest('.brush-item');
      if (!item) return;
      brushShader = item.dataset.shader;
      const sizeEl = document.getElementById('brush-size');
      if (sizeEl) {
        if (brushShader === 'texture') {
          sizeEl.min = '0.1'; sizeEl.max = '3.0'; sizeEl.step = '0.1'; sizeEl.value = String(textureBrushConfig.width || 0.35);
        } else {
          sizeEl.min = '1'; sizeEl.max = '20'; sizeEl.step = '0.5'; sizeEl.value = String(brushConfig.size || 4.0);
        }
      }
      refreshBrushLabel();
      buildBrushDropdown();
      refreshBrushSettings();
      closeBrushDropdown();
    });
  }
  const sizeEl = document.getElementById('brush-size');
  const countEl = document.getElementById('brush-count');
  const scaleEl = document.getElementById('brush-scale');
  const variantEl = document.getElementById('brush-variant');
  const textureEl = document.getElementById('brush-texture');
  for (const el of [sizeEl, countEl, scaleEl, variantEl, textureEl]) {
    if (!el) continue;
    el.addEventListener('input', refreshBrushSettings);
  }
  const clearBtn = document.getElementById('brush-clear-btn');
  if (clearBtn) clearBtn.addEventListener('click', () => clearBrushClumps());
  window.addEventListener('click', () => closeBrushDropdown());
}

function refreshGeoLabels() {
  for (let i = 0; i < 3; i++) {
    const tag = document.getElementById(`geo-tag-${i}`);
    if (tag) tag.textContent = `${geoConfig[i].view.toUpperCase()} · ${Number(geoConfig[i].zoom.toFixed(2))}×`;
    const label = document.getElementById(`geo-label-${i}`);
    if (label) label.style.display = geoConfig[i].hideLabel ? 'none' : 'flex';
    const gbtn = document.getElementById(`geo-grid-btn-${i}`);
    if (gbtn) gbtn.classList.toggle('active', !!geoConfig[i].grid);
    const snapBtn = document.getElementById(`geo-snap-btn-${i}`);
    if (snapBtn) snapBtn.classList.toggle('active', !!geoConfig[i].snap);
    const sbtn = document.getElementById(`geo-scale-btn-${i}`);
    if (sbtn) sbtn.textContent = `${geoConfig[i].gridScale}×`;
    // keep dropdown content fresh
    buildGeoDropdown(i);
    buildGeoScaleDropdown(i);
  }
}

function buildGeoScaleDropdown(i) {
  const dd = document.getElementById(`geo-scale-dropdown-${i}`);
  if (!dd) return;
  const cfg = geoConfig[i];
  dd.innerHTML = GEO_GRID_SCALE_OPTIONS.map(sc =>
    `<button class="geo-scale-item${cfg.gridScale === sc ? ' active' : ''}" data-i="${i}" data-scale="${sc}">${sc}×</button>`).join('');
}

function buildGeoDropdown(i) {
  const dd = document.getElementById(`geo-dropdown-${i}`);
  if (!dd) return;
  const cfg = geoConfig[i];
  const sec = (t) => `<div class="geo-sec">${t}</div>`;
  const item = (label, active, dataAttr, extra) =>
    `<button class="geo-item${active ? ' active' : ''}" data-i="${i}" ${extra || ''}><span class="geo-label-text">${label}</span></button>`;
  let html = sec('View');
  html += ['front', 'side', 'top'].map(v => item(v.charAt(0).toUpperCase() + v.slice(1), cfg.view === v, `data-view="${v}"`)).join('');
  html += sec('Zoom');
  html += GEO_ZOOM_OPTIONS.map(z => item(`${z}×`, cfg.zoom === z, `data-zoom="${z}"`)).join('');
  html += sec('Tint');
  html += GEO_TINTS.map(t => `<button class="geo-item${cfg.tint === t ? ' active' : ''}" data-i="${i}" data-tint="${t}"><span class="swatch" style="background:${t}"></span><span class="geo-label-text">${t}</span></button>`).join('');
  html += sec('Grid scale');
  html += GEO_GRID_SCALE_OPTIONS.map(sc => item(`${sc}×`, cfg.gridScale === sc, `data-gridscale="${sc}"`)).join('');
  html += sec('Label');
  html += `<button class="geo-item${!cfg.hideLabel ? ' active' : ''}" data-i="${i}" data-show="1"><span class="geo-label-text">Show label</span></button>`;
  html += `<button class="geo-item${cfg.hideLabel ? ' active' : ''}" data-i="${i}" data-show="0"><span class="geo-label-text">Hide label</span></button>`;
  dd.innerHTML = html;
}

function buildGeoTextureDropdown() {
  const dd = document.getElementById('geo-texture-dropdown');
  if (!dd) return;
  dd.innerHTML = texturesList.map(t =>
    `<button class="geo-texture-item${geoTexture === t.name ? ' active' : ''}" data-texture="${t.name}"><span class="geo-label-text">${t.label}</span></button>`).join('');
}

function refreshGeoTextureLabel() {
  const btn = document.getElementById('geo-texture-btn');
  const t = texturesList.find(x => x.name === geoTexture);
  if (btn) btn.textContent = t ? t.label : 'Grey';
}

function closeGeoTextureDropdown() {
  const dd = document.getElementById('geo-texture-dropdown');
  if (dd) dd.classList.remove('show');
}

function attachGeoTextureDropdown() {
  const btn = document.getElementById('geo-texture-btn');
  const dd = document.getElementById('geo-texture-dropdown');
  if (!btn || !dd) return;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const wasHidden = dd.classList.contains('show');
    closeGeoDropdowns();
    closeGeoTextureDropdown();
    if (!wasHidden) dd.classList.add('show');
  });
  dd.addEventListener('click', (e) => {
    e.stopPropagation();
    const item = e.target.closest('.geo-texture-item');
    if (!item) return;
    geoTexture = item.dataset.texture;
    ensureTexture(geoTexture);
    buildGeoTextureDropdown();
    refreshGeoTextureLabel();
    refreshGeoPreviewMaterial();
    closeGeoTextureDropdown();
  });
}

function closeGeoDropdowns() {
  for (let i = 0; i < 3; i++) {
    const dd = document.getElementById(`geo-dropdown-${i}`);
    if (dd) dd.classList.remove('show');
    const sd = document.getElementById(`geo-scale-dropdown-${i}`);
    if (sd) sd.classList.remove('show');
  }
  closeGeoTextureDropdown();
}

function attachGeoDropdowns() {
  for (let i = 0; i < 3; i++) {
    const label = document.getElementById(`geo-label-${i}`);
    const dd = document.getElementById(`geo-dropdown-${i}`);
    if (!label || !dd) continue;
    label.addEventListener('click', (e) => {
      e.stopPropagation();
      const wasHidden = dd.classList.contains('show');
      closeGeoDropdowns();
      if (!wasHidden) dd.classList.add('show');
    });
    dd.addEventListener('click', (e) => {
      e.stopPropagation();
      const btn = e.target.closest('.geo-item');
      if (!btn) return;
      const j = parseInt(btn.dataset.i, 10);
      const cfg = geoConfig[j];
      if (btn.dataset.view) cfg.view = btn.dataset.view;
      else if (btn.dataset.zoom) cfg.zoom = parseFloat(btn.dataset.zoom);
      else if (btn.dataset.tint) cfg.tint = btn.dataset.tint;
      else if (btn.dataset.gridscale) cfg.gridScale = parseFloat(btn.dataset.gridscale);
      else if (btn.dataset.show !== undefined) cfg.hideLabel = btn.dataset.show === '0';
      else return;
      if (cfg.tint !== undefined) geoWiremats[j] = new THREE.MeshBasicMaterial({ wireframe: true, color: new THREE.Color(cfg.tint) });
      if (btn.dataset.gridscale !== undefined) rebuildGeoGrid(j);
      const grids = ensureGeoGrid();
      if (grids[j]) grids[j].material.color = new THREE.Color(cfg.tint);
      refreshGeoLabels();
      closeGeoDropdowns();
    });
  }
  for (let i = 0; i < 3; i++) {
    const gbtn = document.getElementById(`geo-grid-btn-${i}`);
    if (!gbtn) continue;
    gbtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const cfg = geoConfig[i];
      cfg.grid = !cfg.grid;
      refreshGeoLabels();
    });
    const sb = document.getElementById(`geo-snap-btn-${i}`);
    if (sb) sb.addEventListener('click', (e) => {
      e.stopPropagation();
      const cfg = geoConfig[i];
      cfg.snap = !cfg.snap;
      refreshGeoLabels();
    });
    const sbtn = document.getElementById(`geo-scale-btn-${i}`);
    const sd = document.getElementById(`geo-scale-dropdown-${i}`);
    if (!sbtn || !sd) continue;
    sbtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const wasHidden = sd.classList.contains('show');
      closeGeoDropdowns();
      if (!wasHidden) sd.classList.add('show');
    });
    sd.addEventListener('click', (e) => {
      e.stopPropagation();
      const btn = e.target.closest('.geo-scale-item');
      if (!btn) return;
      const j = parseInt(btn.dataset.i, 10);
      geoConfig[j].gridScale = parseFloat(btn.dataset.scale);
      rebuildGeoGrid(j);
      const grids = ensureGeoGrid();
      if (grids[j]) grids[j].material.color = new THREE.Color(geoConfig[j].tint);
      refreshGeoLabels();
      sd.classList.remove('show');
    });
  }
  // click anywhere outside closes dropdowns
  window.addEventListener('click', () => closeGeoDropdowns());
}

function renderGeoViews() {
  if (!geoSkyMeshes) geoSkyMeshes = collectSkyMeshes(ctx.sky);
  const cams = updateGeoCameras(geoConfig, ctx.renderer);
  const w = window.innerWidth, h = window.innerHeight;
  const colW = w / 3;
  const orig = geoSkyMeshes.map(m => m.visible);
  for (const mesh of geoSkyMeshes) mesh.visible = false;
  ctx.renderer.setScissorTest(true);
  for (let i = 0; i < 3; i++) {
    const x = Math.round(i * colW);
    const width = Math.round(colW);
    ctx.renderer.setScissor(x, 0, width, h);
    ctx.renderer.setViewport(x, 0, width, h);
    ctx.scene.overrideMaterial = geoWiremats[i];
    ctx.renderer.render(ctx.scene, cams[i]);
  }
  ctx.scene.overrideMaterial = null;
  // grid overlay: rendered per-view (same scissor/viewport, no wireframe override)
  // autoClear = false so the wireframe content is preserved and the grid draws on top
  const grids = ensureGeoGrid();
  ctx.renderer.setScissorTest(true);
  const prevAutoClear = ctx.renderer.autoClear;
  ctx.renderer.autoClear = false;
  for (let i = 0; i < 3; i++) {
    const x = Math.round(i * colW);
    const width = Math.round(colW);
    ctx.renderer.setScissor(x, 0, width, h);
    ctx.renderer.setViewport(x, 0, width, h);
    grids[i].visible = !!geoConfig[i].grid;
    ctx.renderer.render(geoGridScene, cams[i]);
  }
  for (const g of grids) g.visible = false;
  ctx.renderer.autoClear = prevAutoClear;
  // geometry overlay: committed boxes + drag-preview (same scissor/viewport)
  const geoScene = ensureGeoGeoScene();
  const prevAutoClearGeo = ctx.renderer.autoClear;
  ctx.renderer.autoClear = false;
  for (let i = 0; i < 3; i++) {
    const x = Math.round(i * colW);
    const width = Math.round(colW);
    ctx.renderer.setScissor(x, 0, width, h);
    ctx.renderer.setViewport(x, 0, width, h);
    // scale handle spheres to a constant pixel size for this view's zoom
    if (geoMarkers) {
      const cfg = geoConfig[i];
      const aspect = width / h;
      const halfW = (MAP_SIZE / 2 * 1.1) / (cfg.zoom > 0 ? cfg.zoom : 1);
      const halfH = halfW / aspect;
      const worldPerPx = (2 * halfH) / h;
      const targetRadius = 4 * worldPerPx;
      const s = targetRadius / 0.12;
      for (const m of geoMarkers.children) m.scale.setScalar(s);
    }
    ctx.renderer.render(geoScene, cams[i]);
  }
  ctx.renderer.autoClear = prevAutoClearGeo;
  ctx.renderer.setScissorTest(false);
  for (let i = 0; i < geoSkyMeshes.length; i++) geoSkyMeshes[i].visible = orig[i];
  // reset viewport to the full canvas (geo mode leaves it at the last column)
  ctx.renderer.setViewport(0, 0, w, h);
}

/* ---- editor save / load ---- */
function closeEditorModal() {
  const modal = document.getElementById('editor-modal');
  if (modal) { modal.classList.remove('show'); modal.innerHTML = ''; }
}

function openEditorSaveModal() {
  const modal = document.getElementById('editor-modal');
  if (!modal) return;
  const overwrite = editorLoadedName;
  modal.innerHTML = `
    <div class="modal-panel">
      <h3>Save Map</h3>
      ${overwrite ? `<div class="modal-label">Overwrite currently edited map</div>
      <label class="modal-check"><input type="checkbox" id="editor-save-overwrite" checked> Overwrite map "${overwrite}"</label>` : ''}
      <div class="modal-label">Name</div>
      <input type="text" id="editor-save-name" placeholder="map_name" spellcheck="false" value="${overwrite || ''}">
      <div class="modal-label">Title</div>
      <input type="text" id="editor-save-title" placeholder="Map title" spellcheck="false">
      <div class="modal-label">Description</div>
      <input type="text" id="editor-save-desc" placeholder="Short description" spellcheck="false">
      <div class="modal-buttons">
        <button class="modal-btn cancel" id="editor-save-cancel">Cancel</button>
        <button class="modal-btn" id="editor-save-confirm">Save</button>
      </div>
    </div>`;
  modal.classList.add('show');
  modal.querySelector('#editor-save-cancel').addEventListener('click', () => closeEditorModal());
  const nameEl = modal.querySelector('#editor-save-name');
  const titleEl = modal.querySelector('#editor-save-title');
  const descEl = modal.querySelector('#editor-save-desc');
  const overwriteEl = modal.querySelector('#editor-save-overwrite');
  if (overwriteEl) nameEl.readOnly = overwriteEl.checked;
  if (overwriteEl) overwriteEl.addEventListener('change', () => { nameEl.readOnly = overwriteEl.checked; });
  nameEl.focus();
  modal.querySelector('#editor-save-confirm').addEventListener('click', async () => {
    let name = (nameEl.value || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
    if (overwriteEl && overwriteEl.checked && overwrite) name = overwrite;
    if (!name) { alert('Enter a valid map name.'); return; }
    const title = (titleEl.value || '').trim() || name;
    const description = (descEl.value || '').trim();
    try {
      const payload = serializeEditorMap(name, title, description, snapshotPlacedGeometry(), brushClumps, snapshotGroundStrokes());
      await saveMap(name, payload);
      closeEditorModal();
      state.editorSavedName = name;
      console.log('[engine] map saved:', name, overwriteEl && overwriteEl.checked ? '(overwrite)' : '');
    } catch (err) {
      console.error('[engine] save failed:', err.message);
      alert('Save failed: ' + err.message);
    }
  });
}

function openEditorLoadModal() {
  const modal = document.getElementById('editor-modal');
  if (!modal) return;
  modal.innerHTML = `
    <div class="modal-panel">
      <h3>Load Map</h3>
      <div class="modal-label">The whole map (trees, rocks, workbenches, NPCs, chests, enemy, placed buildings) loads into the editor.</div>
      <div class="load-list" id="editor-load-list"></div>
      <div class="modal-buttons">
        <button class="modal-btn cancel" id="editor-load-cancel">Cancel</button>
      </div>
    </div>`;
  modal.classList.add('show');
  modal.querySelector('#editor-load-cancel').addEventListener('click', () => closeEditorModal());
  const list = modal.querySelector('#editor-load-list');
  loadMapIndex().then(maps => {
    for (const entry of maps) {
      const card = document.createElement('div');
      card.className = 'load-card';
      card.innerHTML = `<div class="lc-title">${entry.title || entry.name}</div><div class="lc-meta">${entry.name}</div>`;
      card.addEventListener('click', async () => {
        try {
          const map = await loadEditorMapFile(entry.name);
          // clear the unsaved editor content and re-load
          await loadIntoEditor(map);
          closeEditorModal();
        } catch (err) {
          console.error('[engine] load failed:', err.message);
          alert('Load failed: ' + err.message);
        }
      });
      list.appendChild(card);
    }
    if (!maps.length) list.innerHTML = '<div class="load-hint">No maps found.</div>';
  });
}

function startGame(mapName) {
  loadMap(mapName).then(map => {
    currentMapName = mapName;
    gameStarted = true;
    closeMenu();
    const spawn = map.spawn || { x: 0, z: 0 };
    state.pos.set(spawn.x, state.pos.y, spawn.z);
    ctx.playerGroup.position.copy(state.pos);
    clearMapEntities(); // no-op on first boot (empty) but harmless
    loadEntities(map);
    hideMainMenu();
    hideMapSelection();
    document.getElementById('load').style.display = 'none';
    const btnMenu = document.getElementById('btn-menu');
    if (btnMenu) btnMenu.style.display = 'block';
    const lvlBtn = document.getElementById('lvl-button');
    if (lvlBtn) lvlBtn.style.display = 'block';
    console.log('[engine] game started on map:', map.name);
  }).catch(err => console.error('[engine] map load failed:', err.message));
}

function switchMap(mapName) {
  loadMap(mapName).then(map => {
    currentMapName = mapName;
    closeMenu();
    clearMapEntities();
    loadEntities(map);
    hideMapSelection();
    const spawn = map.spawn || { x: 0, z: 0 };
    state.pos.set(spawn.x, state.pos.y, spawn.z);
    ctx.playerGroup.position.copy(state.pos);
    console.log('[engine] map switched to:', map.name, 'in place (state persists)');
  }).catch(err => console.error('[engine] map switch failed:', err.message));
}

/* ---- in-game "Menu" button ---- */
function addMenuButton(uiEl) {
  const btn = document.createElement('button');
  btn.id = 'btn-menu';
  btn.textContent = 'Menu';
  btn.addEventListener('click', () => openMenu());
  btn.style.display = 'none';
  uiEl.appendChild(btn);
}

function init() {
  const app = document.getElementById('app');
  const load = document.getElementById('load');
  preloadPlacementModels().catch(err => console.warn('[placement] preload failed:', err));

  ctx.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  ctx.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  ctx.renderer.setSize(window.innerWidth, window.innerHeight);
  ctx.renderer.shadowMap.enabled = true;
  ctx.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  app.appendChild(ctx.renderer.domElement);
  ctx.canvas = ctx.renderer.domElement;

  ctx.scene = new THREE.Scene();
  ctx.scene.fog = new THREE.Fog(0x0b1530, 90, 260);

  ctx.camera = new THREE.PerspectiveCamera(state.cameraFov, window.innerWidth / window.innerHeight, 0.1, 2000);

  // Lighting + sky: sun rise/set system from the ocean demo (dawn -> day -> dusk)
  ctx.sky = new Sky(ctx.scene, ctx.camera);
  initSkillTrees(ctx);
  ctx.sun = ctx.sky.sun;
  ctx.sun.castShadow = true;
  ctx.sun.shadow.mapSize.set(2048, 2048);
  ctx.sun.shadow.camera.left = -120; ctx.sun.shadow.camera.right = 120;
  ctx.sun.shadow.camera.top = 120; ctx.sun.shadow.camera.bottom = -120;
  ctx.sun.shadow.camera.near = 1; ctx.sun.shadow.camera.far = 300;
  ctx.sun.shadow.bias = -0.0005;

  // Flat, empty test map: checkerboard grid (texture generated once)
  ctx.terrain = createTerrain();
  ctx.scene.add(ctx.terrain);
  // (random grass removed — brushed grass is painted in the map editor only)

  // Player group (procedural fallback, then replaced by Blender GLB)
  ctx.playerGroup = new THREE.Group();
  ctx.playerMesh = buildProceduralHero();
  ctx.playerGroup.add(ctx.playerMesh);
  ctx.playerGroup.position.copy(state.pos);
  ctx.scene.add(ctx.playerGroup);

  ctx.clock = new THREE.Clock();
  initWeather();

  // ---- UI wiring (hotbar + inventory + mouse grab) ----
  ui = createUI(ctx.canvas);
  setChestRemove((chest) => removeChest(chest));
  window.__ui = ui;
  addMenuButton(ui.uiEl);

  // Boot: main menu overlay. The player model loads in the background.
  showMainMenu();
  if (load) load.style.display = 'none';
  loadPlayerModel().then(ok => {
    if (ok) console.log('[engine] player model loaded from Blender GLB');
  });

  document.getElementById('start-btn').addEventListener('click', () => {
    hideMainMenu();
    openMapSelection(false);
  });
  const editorSave = document.getElementById('editor-save-btn');
  if (editorSave) editorSave.addEventListener('click', openEditorSaveModal);
  const editorLoad = document.getElementById('editor-load-btn');
  if (editorLoad) editorLoad.addEventListener('click', openEditorLoadModal);
  const editorInventory = document.getElementById('editor-inventory-btn');
  if (editorInventory) editorInventory.addEventListener('click', () => {
    ui.toggleEditorInventory();
  });
  const editorGeo = document.getElementById('editor-geo-btn');
  if (editorGeo) editorGeo.addEventListener('click', toggleGeoMode);
  const lvlBtn = document.getElementById('lvl-button');
  if (lvlBtn) lvlBtn.addEventListener('click', toggleLvlMode);
  const lvlLeft = document.getElementById('lvl-left-btn');
  if (lvlLeft) lvlLeft.addEventListener('click', () => lvlStepFocus(-1));
  const lvlRight = document.getElementById('lvl-right-btn');
  if (lvlRight) lvlRight.addEventListener('click', () => lvlStepFocus(1));
  const lvlBack = document.getElementById('lvl-back-btn');
  if (lvlBack) lvlBack.addEventListener('click', exitLvlMode);
  const editorBrush = document.getElementById('editor-brush-btn');
  if (editorBrush) editorBrush.addEventListener('click', toggleBrushMode);
  attachGeoDropdowns();
  attachGeoTextureDropdown();
  attachBrushPanel();
  loadTextures();

  document.getElementById('back-btn').addEventListener('click', () => {
    hideMapSelection();
    if (state.menuOpen) {
      const menu = document.getElementById('game-menu');
      if (menu) menu.classList.remove('hidden');
    } else {
      showMainMenu();
    }
  });

  const menuContinue = document.getElementById('menu-continue-btn');
  if (menuContinue) menuContinue.addEventListener('click', () => closeMenu());
  const menuMaps = document.getElementById('menu-maps-btn');
  if (menuMaps) menuMaps.addEventListener('click', () => {
    const menu = document.getElementById('game-menu');
    if (menu) menu.classList.add('hidden');
    hideMainMenu();
    openMapSelection(true);
  });
  const menuQuit = document.getElementById('menu-quit-btn');
  if (menuQuit) menuQuit.addEventListener('click', () => quitToMainMenu());

  let dragStart = null;
  let dragging = false;
  let geoPanDrag = null;
  let geoDrag = null;
  let geoEdgeDrag = null;

  ctx.canvas.addEventListener('mousedown', (e) => {
    if (state.lvlMode && e.button === 0) {
      if (handleSkillClick(e.clientX, e.clientY, lvlFocus)) return;
    }
    if (state.brushMode) {
      if (e.button === 0) {
        e.preventDefault();
        brushDrag = null;
        brushPreview = [];
        updateBrushGhost(e.clientX, e.clientY);
        paintBrushAt(e.clientX, e.clientY, true);
        return;
      }
      if (e.button === 2) {
        e.preventDefault();
        // cancel the uncommitted stroke
        if (brushShader === 'texture' && brushDrag) {
          if (brushDrag.ground) {
            brushDrag = null;
            redrawGroundOverlay(null);
            return;
          }
          const item = brushDrag.item;
          if (item && item.overlayGroup) {
            redrawOverlay(item);   // clears the preview overlay
          }
          brushDrag = null;
          return;
        }
        brushPreview.length = 0;
        brushDrag = null;
        loadBrush(brushClumps);
        return;
      }
      // middle-mouse: rotate the camera while brushing
      if (e.button === 1) {
        e.preventDefault();
        dragging = true;
        dragStart = { x: e.clientX, y: e.clientY };
        return;
      }
      dragging = true;
      dragStart = { x: e.clientX, y: e.clientY };
      return;
    }
    if (state.geoMode) {
      // LMB: start drawing a new box in the clicked viewport, or
      // drag an edge of the existing pending box to resize it
      if (e.button === 0) {
        const i = Math.floor((e.clientX / window.innerWidth) * 3);
        if (i >= 0 && i < 3) {
          e.preventDefault();
          const edge = findGeoHit(i, e.clientX, e.clientY);
          if (edge) {
            geoEdgeDrag = { i, hit: edge, startX: e.clientX, startY: e.clientY, startCenter: { ...pendingGeo.center } };
          } else if (!pendingGeo) {
            // no box yet: draw a new one
            geoDrag = { i, startX: e.clientX, startY: e.clientY };
          }
          // with a box drawn, LMB is reserved for editing it (edge drag);
          // otherwise nothing happens
        }
        return;
      }
      // RMB: clear the unconfirmed pending box
      if (e.button === 2) {
        e.preventDefault();
        clearPendingBox();
        return;
      }
      if (e.button !== 1) return;
      e.preventDefault();
      const i = Math.floor((e.clientX / window.innerWidth) * 3);
      if (i >= 0 && i < 3) geoPanDrag = { i, startX: e.clientX, startY: e.clientY };
      return;
    }
    // build placement: LMB places the current ghost, right-click cancels it
    if (isPlacementOpen()) {
      if (e.button === 0) placeCurrent();
      else if (e.button === 2) { exitPlacement(); ui.openBuildPanel(); }
      else if (e.button === 1) {
        // middle mouse: rotate the camera while placing
        dragging = true;
        dragStart = { x: e.clientX, y: e.clientY };
      }
      return;
    }
    // Flame Wall targeting mode: LMB sets a ground point, RMB cancels
    if (isFlameWallTargeting()) {
      if (e.button === 0) { beginFlameWallPoint(e.clientX, e.clientY); }
      else if (e.button === 2) { cancelFlameWallTargeting(); }
      return;
    }
    if (ui.isGrabbed() && e.button === controls.equipment.mouseButton) {
      // mouse 1 while the mouse is captured: use the currently held equipment
      useHeldEquipment();
      return;
    }
    dragging = true;
    dragStart = { x: e.clientX, y: e.clientY };
  });
  ctx.canvas.addEventListener('contextmenu', (e) => {
    if (isPlacementOpen() || state.geoMode || state.brushMode) e.preventDefault();
  });
  window.addEventListener('mousemove', (e) => {
    mouseNdc.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouseNdc.y = -(e.clientY / window.innerHeight) * 2 + 1;
    if (state.brushMode) {
      if (brushDrag) {
        // live preview of the stroke while held
        updateBrushGhost(e.clientX, e.clientY);
        paintBrushAt(e.clientX, e.clientY, true);
        return;
      }
      // middle-mouse drag (camera rotate): keep the ghost anchored to the
      // last surface hit instead of following the mouse, then fall through
      if (!dragging) updateBrushGhost(e.clientX, e.clientY);
    }
    if (state.geoMode && geoPanDrag) {
      const dg = geoPanDrag;
      const cfg = geoConfig[dg.i];
      const colW = window.innerWidth / 3;
      const colH = window.innerHeight;
      const aspect = colW / colH;
      const halfW = (MAP_SIZE / 2 * 1.1) / (cfg.zoom > 0 ? cfg.zoom : 1);
      const halfH = halfW / aspect;
      const worldPerPx = (2 * halfH) / colH;
      const dx = e.clientX - dg.startX;
      const dy = e.clientY - dg.startY;
      if (cfg.view === 'front') {
        cfg.pan.x -= dx * worldPerPx;
        cfg.pan.y += dy * worldPerPx;
      } else if (cfg.view === 'side') {
        cfg.pan.x += dx * worldPerPx;
        cfg.pan.y += dy * worldPerPx;
      } else {
        cfg.pan.x -= dx * worldPerPx;
        cfg.pan.y -= dy * worldPerPx;
      }
      geoPanDrag.startX = e.clientX;
      geoPanDrag.startY = e.clientY;
      return;
    }
    if (state.geoMode && geoEdgeDrag) {
      const i = geoEdgeDrag.i;
      applyGeoDrag(i, geoEdgeDrag.hit, e.clientX, e.clientY, geoEdgeDrag);
      return;
    }
    if (state.geoMode && geoDrag) {
      // interactive preview of the pending box during the draw drag
      const i = geoDrag.i;
      const rect = parseGeoRect(i, geoDrag.startX, geoDrag.startY, e.clientX, e.clientY);
      const snapped = snapRect(i, rect);
      const ext = rectExtents(snapped);
      if (ext[0] > 0.1 && ext[1] > 0.1) {
        const box = pendingBoxFromRect(snapped, rect.view);
        if (box) { pendingGeo = { center: box.center, size: box.size, texture: geoTexture }; placePendingBox(); }
      } else { pendingGeo = null; clearGeoPreview(); }
      return;
    }
    if (ui.isGrabbed()) {
      // grabbed: free mouselook (pointer lock preferred, fallback to delta)
      const dx = e.movementX ?? (e.clientX - dragStart.x);
      const dy = e.movementY ?? (e.clientY - dragStart.y);
      state.camYaw -= dx * controls.mouseGrab.sensitivity;
      state.camPitch = THREE.MathUtils.clamp(state.camPitch + dy * controls.mouseGrab.sensitivity, controls.camera.pitchMin, controls.camera.pitchMax);
      if (!e.movementX) dragStart = { x: e.clientX, y: e.clientY };
      return;
    }
    if (!dragging || !dragStart) return;
    state.camYaw -= (e.clientX - dragStart.x) * controls.camera.orbitSpeed;
    state.camPitch = THREE.MathUtils.clamp(state.camPitch + (e.clientY - dragStart.y) * controls.camera.pitchSpeed, controls.camera.pitchMin, controls.camera.pitchMax);
    dragStart = { x: e.clientX, y: e.clientY };
  });
  window.addEventListener('mouseup', (e) => {
    if (state.brushMode && brushDrag) {
      if (brushShader === 'texture') {
        if (brushDrag.ground) {
          if (brushDrag.points.length >= 2) {
            groundStrokes.push({ texture: textureBrushConfig.textureName, width: textureBrushConfig.width, points: [...brushDrag.points] });
          }
          brushDrag = null;
          redrawGroundOverlay(null);
          return;
        }
        const item = brushDrag.item;
        if (item) {
          if (brushDrag.dragStrokes) {
            for (const s of brushDrag.dragStrokes) {
              if (s.points.length >= 2) item.strokes.push(s);
            }
          }
          if (brushDrag.points.length >= 2) {
            item.strokes.push({ face: brushDrag.face, texture: textureBrushConfig.textureName, width: textureBrushConfig.width, points: [...brushDrag.points] });
          }
          brushDrag = null;
          redrawOverlay(item);
        } else {
          brushDrag = null;
          if (item && item.overlayGroup) redrawOverlay(item);
        }
        return;
      }
      // commit the preview stroke
      if (brushPreview.length) {
        brushClumps.push(...brushPreview);
        brushPreview.length = 0;
        loadBrush(brushClumps);
      }
      brushDrag = null;
      return;
    }
    if (geoPanDrag) { geoPanDrag = null; return; }
    if (state.geoMode && geoEdgeDrag) {
      geoEdgeDrag = null;
      return;
    }
    if (state.geoMode && geoDrag) {
      const i = geoDrag.i;
      // drawing a NEW box deletes any previous unconfirmed box
      clearPendingBox();
      const rect = parseGeoRect(i, geoDrag.startX, geoDrag.startY, e.clientX, e.clientY);
      const snapped = snapRect(i, rect);
      const ext = rectExtents(snapped);
      const box = ext[0] > 0.1 && ext[1] > 0.1 ? pendingBoxFromRect(snapped, rect.view) : null;
      if (box) pendingGeo = { center: box.center, size: box.size, texture: geoTexture };
      else pendingGeo = null;
      placePendingBox();
      geoDrag = null;
      return;
    }
    // A small drag = a click: in the map editor, click an NPC to edit it
    if (!isPlacementOpen() && state.editorMode && dragging && dragStart &&
        Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y) < 5) {
      const ndc = new THREE.Vector2((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(ndc, ctx.camera);
      const enemyGroups = ctx.editorEnemies.map(e => e.group);
      if (ctx.enemy) enemyGroups.push(ctx.enemy.group);
      const hits = raycaster.intersectObjects(
        ctx.npcs.map(n => n.group).concat(ctx.chests.map(c => c.group)).concat(enemyGroups), true);
      if (hits.length) {
        let obj = hits[0].object;
        const npcHit = ctx.npcs.find(n => {
          let o = obj;
          while (o) { if (n.group === o) return true; o = o.parent; }
          return false;
        });
        const chestHit = ctx.chests.find(c => {
          let o = obj;
          while (o) { if (c.group === o) return true; o = o.parent; }
          return false;
        });
        const allEnemies = ctx.editorEnemies.concat(ctx.enemy ? [ctx.enemy] : []);
        const enemyHit = allEnemies.find(e => {
          let o = obj;
          while (o) { if (e.group === o) return true; o = o.parent; }
          return false;
        });
        if (npcHit) ui.toggleNPCEditor(npcHit);
        else if (chestHit) ui.toggleChestEditor(chestHit);
        else if (enemyHit) ui.toggleEnemyEditor(enemyHit);
      }
    }
    dragging = false; dragStart = null;
  });
  ctx.canvas.addEventListener('wheel', (e) => {
    if (state.geoMode) {
      const i = Math.floor((e.clientX / window.innerWidth) * 3);
      if (i >= 0 && i < 3) {
        const cfg = geoConfig[i];
        const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        cfg.zoom = THREE.MathUtils.clamp(cfg.zoom * factor, 0.5, 32);
        refreshGeoLabels();
        e.preventDefault();
      }
      return;
    }
    state.camDist = THREE.MathUtils.clamp(state.camDist + e.deltaY * controls.camera.wheelZoomSpeed, controls.camera.zoomMin, controls.camera.zoomMax);
  }, { passive: false });

  // Keyboard
  // Browser-reserved shortcuts: stop Ctrl+Shift+W (and Ctrl+W) from closing the tab
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.key.toLowerCase() === 'w') {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    // 📐 geometry preview: ESC exits, all other keys ignored
    if (state.geoMode) {
      if (k === 'escape') { exitGeoMode(); return; }
      if (k === 'd' && e.ctrlKey) {
        e.preventDefault();
        commitPendingBox();
        return;
      }
      state.keys.clear();
      return;
    }
    // Lvl mode: ESC exits, arrows left/right step the focus sequence
    if (state.lvlMode) {
      if (k === 'escape' || k === 'backspace') { exitLvlMode(); return; }
      if (k === 'arrowleft' || k === 'a') { lvlStepFocus(-1); state.keys.clear(); return; }
      if (k === 'arrowright' || k === 'd') { lvlStepFocus(1); state.keys.clear(); return; }
      state.keys.clear();
      return;
    }
    // 🖌 brush mode: ESC exits, all other keys ignored (fly controls still work)
    if (state.brushMode) {
      if (k === 'escape') { exitBrushMode(); return; }
      if (k === ' ') e.preventDefault();
      // allow fly-mode movement keys to flow through
      state.keys.add(k);
      return;
    }
    // In-game pause menu: ESC resumes, everything else ignored
    if (state.menuOpen) {
      if (k === 'escape') { closeMenu(); return; }
      state.keys.clear();
      return;
    }
    // While the NPC editor panels are open, pause game keyboard inputs
    // (movement, hotbar keys, interact, etc.) so typing names doesn't
    // drive the character. ESC still closes the panel.
    if (ui && (ui.isNPCEditorOpen() || ui.isEnemyEditorOpen() || ui.isChestEditorOpen() || ui.isEditorInventoryOpen() || ui.isTimeWeatherOpen())) {
      if (k === 'escape') {
        if (document.getElementById('editor-modal').classList.contains('show')) { closeEditorModal(); return; }
        if (ui.isNPCEditorOpen()) { ui.closeNPCEditorPanel(); return; }
        if (ui.isEnemyEditorOpen()) { ui.closeEnemyEditorPanel(); return; }
        if (ui.isChestEditorOpen()) { ui.closeChestEditorPanel(); return; }
        if (ui.isEditorInventoryOpen()) { ui.closeEditorInventoryPanel(); return; }
        if (ui.isTimeWeatherOpen()) { ui.closeTimeWeatherPanel(); return; }
      }
      if (k === controls.timeWeatherKey && !e.repeat) {
        const wasOpen = ui.isTimeWeatherOpen();
        ui.toggleTimeWeatherPanel();
        if (wasOpen === false) {
          if (ui.isNPCEditorOpen()) ui.closeNPCEditorPanel();
          if (ui.isEnemyEditorOpen()) ui.closeEnemyEditorPanel();
          if (ui.isChestEditorOpen()) ui.closeChestEditorPanel();
          if (ui.isEditorInventoryOpen()) ui.closeEditorInventoryPanel();
        }
        state.keys.clear();
        return;
      }
      state.keys.clear();
      return;
    }
    state.keys.add(k);
    if (k === controls.resetKey) {
      if (isPlacementOpen()) { rotatePlacement(1); return; }
      reset();
      if (ctx.map && !ctx.enemy) respawnEnemy(ctx.map);
    }
    if (k === controls.debugKey && !e.repeat) {
      state.debugHitboxes = !state.debugHitboxes;
    }
    if (k === controls.camera.toggleKey) state.cameraFov = state.cameraFov === controls.camera.fovDefault ? controls.camera.fovToggle : controls.camera.fovDefault;
    if (k === 'Escape' && isFlameWallTargeting()) { cancelFlameWallTargeting(); return; }
    if (k === ' ') e.preventDefault();
    // hotbar 1-0: a different slot switches the held item; the currently
    // held slot activates the item (attack / use) — also in grabbed mode
    const slotIdx = controls.hotbar.keys.indexOf(k);
    if (slotIdx >= 0) hotbarAction(slotIdx);
    // inventory toggle
    if (k === controls.inventory.toggleKey) {
      const opened = ui.toggleInventory();
      if (opened) ui.setGrabbed(false);
    }
    // Interact with NPC or chest (E)
    if (k === controls.interactKey) {
      if (ui.isNPCOpen()) {
        const wasFromGrabbed = state.panelOpenedFromGrabbed;
        ui.closeNPCPanel();
        if (wasFromGrabbed) ui.setGrabbed(true);
      }
      else if (ui.isChestOpen()) {
        const wasFromGrabbed = state.panelOpenedFromGrabbed;
        ui.closeChestPanel();
        if (wasFromGrabbed) ui.setGrabbed(true);
      }
      else if (ui.isSmithyOpen()) {
        const wasFromGrabbed = state.panelOpenedFromGrabbed;
        ui.closeSmithyPanel();
        if (wasFromGrabbed) ui.setGrabbed(true);
      }
      else if (ui.isCraftingOpen()) {
        const wasFromGrabbed = state.panelOpenedFromGrabbed;
        ui.closeCraftingPanel();
        if (wasFromGrabbed) ui.setGrabbed(true);
      }
      else {
        let nearest = null, dist = Infinity, kind = null;
        for (const npc of ctx.npcs) {
          const d = Math.hypot(npc.pos.x - state.pos.x, npc.pos.z - state.pos.z);
          if (d < dist) { dist = d; nearest = npc; kind = 'npc'; }
        }
        for (const chest of ctx.chests) {
          const d = Math.hypot(chest.pos.x - state.pos.x, chest.pos.z - state.pos.z);
          if (d < dist) { dist = d; nearest = chest; kind = 'chest'; }
        }
        for (const oven of ctx.smithyOvens) {
          const d = Math.hypot(oven.position.x - state.pos.x, oven.position.z - state.pos.z);
          if (d < dist) { dist = d; nearest = oven; kind = 'smithy'; }
        }
        for (const bench of ctx.workbenches) {
          const d = Math.hypot(bench.position.x - state.pos.x, bench.position.z - state.pos.z);
          if (d < dist) { dist = d; nearest = bench; kind = 'workbench'; }
        }
        for (const door of ctx.placedBuildings || []) {
          if (!door.userData || door.userData.itemId !== 'prop_door') continue;
          const d = Math.hypot(door.position.x - state.pos.x, door.position.z - state.pos.z);
          if (d < dist) { dist = d; nearest = door; kind = 'door'; }
        }
        const resTargets = collectTargets(ctx);
        for (const t of resTargets) {
          const d = Math.hypot(t.x - state.pos.x, t.z - state.pos.z);
          if (d < dist) { dist = d; nearest = t; kind = 'resource'; }
        }
        if (nearest && dist <= controls.interactRange) {
          if (kind === 'npc' || kind === 'chest' || kind === 'smithy' || kind === 'workbench') {
            if (ui.isGrabbed()) {
              ui.setGrabbed(false);
              state.panelOpenedFromGrabbed = true;
            }
            if (kind === 'npc') ui.openNPCPanel(nearest);
            else if (kind === 'chest') ui.openChestPanel(nearest);
            else if (kind === 'smithy') ui.openSmithyPanel(nearest);
            else ui.openCraftingPanel(nearest);
          }
          else if (kind === 'door') toggleDoor(nearest);
          else if (kind === 'resource') {
            const tool = selectedTool();
            startMining(nearest, tool ? tool.id : null, state.playerStats);
          }
        }
      }
    }
    // ESC: exit the map editor or close any open panel / cancel placement
    if (k === 'escape' && state.editorMode) {
      if (document.getElementById('editor-modal').classList.contains('show')) { closeEditorModal(); return; }
      if (isPlacementOpen()) { exitPlacement(); ui.openBuildPanel(); return; }
      if (ui.isBuildOpen()) { ui.closeBuildPanel(); return; }
      if (ui.isNPCEditorOpen()) { ui.closeNPCEditorPanel(); return; }
      if (ui.isEnemyEditorOpen()) { ui.closeEnemyEditorPanel(); return; }
      if (ui.isChestEditorOpen()) { ui.closeChestEditorPanel(); return; }
      if (ui.isEditorInventoryOpen()) { ui.closeEditorInventoryPanel(); return; }
      exitEditor();
      return;
    }
    if (k === 'escape') {
      if (isPlacementOpen()) { exitPlacement(); ui.openBuildPanel(); }
      if (ui.isBuildOpen()) ui.closeBuildPanel();
      if (ui.isInventoryOpen()) ui.setInventoryOpen(false);
      if (ui.isTimeWeatherOpen()) ui.closeTimeWeatherPanel();
      if (ui.isNPCOpen()) ui.closeNPCPanel();
      if (ui.isChestOpen()) ui.closeChestPanel();
      if (ui.isSmithyOpen()) ui.closeSmithyPanel();
      if (ui.isCraftingOpen()) ui.closeCraftingPanel();
    }
    // Build panel (F with hammer in hand; always available in the map editor);
    // F also cancels an active placement
    if (k === controls.timeWeatherKey && !e.repeat) {
      const opened = ui.toggleTimeWeatherPanel();
      if (opened) {
        if (ui.isInventoryOpen()) ui.setInventoryOpen(false);
        if (ui.isBuildOpen()) ui.closeBuildPanel();
        if (ui.isNPCOpen()) ui.closeNPCPanel();
        if (ui.isChestOpen()) ui.closeChestPanel();
        if (ui.isSmithyOpen()) ui.closeSmithyPanel();
        if (ui.isCraftingOpen()) ui.closeCraftingPanel();
      }
    }
    if (k === controls.buildKey) {
      if (isPlacementOpen()) { exitPlacement(); ui.openBuildPanel(); return; }
      const item = selectedItem();
      const isHammer = item && typeof item.id === 'string' && item.id.startsWith('hammer_');
      if (state.editorMode || isHammer) {
        const opened = ui.toggleBuildPanel();
        if (opened) {
          if (ui.isInventoryOpen()) ui.setInventoryOpen(false);
          if (ui.isNPCOpen()) ui.closeNPCPanel();
          if (ui.isChestOpen()) ui.closeChestPanel();
          if (ui.isSmithyOpen()) ui.closeSmithyPanel();
          if (ui.isCraftingOpen()) ui.closeCraftingPanel();
        }
      }
    }
    // Tab: grab/unhide mouse
    if (k === controls.mouseGrab.key) {
      e.preventDefault();
      const grabNext = !ui.isGrabbed();
      ui.setGrabbed(grabNext);
      if (grabNext) {
        ui.setInventoryOpen(false);
        if (ui.isBuildOpen()) ui.closeBuildPanel();
      }
    }
  });
  window.addEventListener('keyup', (e) => state.keys.delete(e.key.toLowerCase()));
  window.addEventListener('resize', onResize);

  animate();
}

function onResize() {
  ctx.camera.aspect = window.innerWidth / window.innerHeight;
  ctx.camera.updateProjectionMatrix();
  ctx.renderer.setSize(window.innerWidth, window.innerHeight);
}

function updateClock() {
  const el = document.getElementById('clock');
  if (!el) return;
  const t = state.ingameTime;
  const day = Math.floor(t / INGAME_DAY_SECONDS) + 1;
  const within = t % INGAME_DAY_SECONDS;
  const hours = Math.floor(within / 3600);
  const minutes = Math.floor((within % 3600) / 60);
  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  el.innerHTML = `Day ${day} <span class="clock-time">${hh}:${mm}</span> · <span class="weather-label">${getWeatherLabel()}</span>`;
}

function updateInteractPrompt() {
  const el = document.getElementById('interact-prompt');
  if (!el) return;
  if (state.lvlMode) {
    el.style.display = 'none';
    return;
  }
  if (isPlacementOpen()) {
    el.innerHTML = '<span class="key">LMB</span> place · <span class="key">R</span> rotate · <span class="key">MB</span> rotate camera · <span class="key">ESC</span> back to Build';
    el.style.display = 'block';
    return;
  }
  if (ui.isNPCOpen() || ui.isChestOpen() || ui.isSmithyOpen() || ui.isCraftingOpen() || ui.isInventoryOpen()) { el.style.display = 'none'; return; }
  let nearest = null, dist = Infinity, kind = null;
  for (const npc of ctx.npcs) {
    const d = Math.hypot(npc.pos.x - state.pos.x, npc.pos.z - state.pos.z);
    if (d < dist) { dist = d; nearest = npc; kind = 'npc'; }
  }
  for (const chest of ctx.chests) {
    const d = Math.hypot(chest.pos.x - state.pos.x, chest.pos.z - state.pos.z);
    if (d < dist) { dist = d; nearest = chest; kind = 'chest'; }
  }
  for (const oven of ctx.smithyOvens) {
    const d = Math.hypot(oven.position.x - state.pos.x, oven.position.z - state.pos.z);
    if (d < dist) { dist = d; nearest = oven; kind = 'smithy'; }
  }
  for (const bench of ctx.workbenches) {
    const d = Math.hypot(bench.position.x - state.pos.x, bench.position.z - state.pos.z);
    if (d < dist) { dist = d; nearest = bench; kind = 'workbench'; }
  }
  for (const door of ctx.placedBuildings || []) {
    if (!door.userData || door.userData.itemId !== 'prop_door') continue;
    const d = Math.hypot(door.position.x - state.pos.x, door.position.z - state.pos.z);
    if (d < dist) { dist = d; nearest = door; kind = 'door'; }
  }
  const resTargets = collectTargets(ctx);
  for (const t of resTargets) {
    const d = Math.hypot(t.x - state.pos.x, t.z - state.pos.z);
    if (d < dist) { dist = d; nearest = t; kind = 'resource'; }
  }
  if (state.mining) { el.style.display = 'none'; return; }
  if (nearest && dist <= controls.interactRange) {
    const key = controls.interactKey.toUpperCase();
    if (kind === 'resource') {
      const tool = selectedTool();
      el.innerHTML = targetLabel(nearest, tool ? tool.id : null);
    } else {
      const label = kind === 'npc' ? `talk to ${nearest.name}` : kind === 'chest' ? `open ${nearest.name}` : kind === 'smithy' ? 'use the smithy oven' : kind === 'workbench' ? 'use the workbench' : kind === 'door' ? (nearest.userData.open ? 'close the door' : 'open the door') : 'use the workbench';
      el.innerHTML = `<span class="key">${key}</span> to ${label}`;
    }
    el.style.display = 'block';
  } else {
    el.style.display = 'none';
  }
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(ctx.clock.getDelta(), 0.05);
  const paused = state.editorMode || state.menuOpen;   // map editor + pause menu freeze the world
  if (!paused) {
    state.ingameTime += dt * TIME_SCALE;   // ingame seconds
  }

  state.frame++;
  if (!paused && !state.lvlMode && !ctx.enemy) {
    state.enemyRespawnTimer += dt;
    if (state.enemyRespawnTimer >= 6 && ctx.map) { state.enemyRespawnTimer = 0; respawnEnemy(ctx.map); }
  }
  state.fpsTime += dt;
  if (state.fpsTime >= 0.5) {
    state.fps = Math.round(state.frame / state.fpsTime);
    state.frame = 0;
    state.fpsTime = 0;
    document.getElementById('fps').textContent = `FPS ${state.fps}`;
    const hp = document.getElementById('hp');
    if (hp) hp.textContent = `HP ${state.playerHp}/${state.playerMaxHp}`;
    if (ui) { ui.renderHP(); ui.renderMana(); ui.renderStamina(); ui.renderEffects(); ui.renderXP(); }
  }

  if (!state.geoMode && !state.lvlMode && !state.menuOpen) applyPhysics(dt);
  updateDoors(dt);
  if (!paused) {
    updateMining(dt);
    if (state.attackCd > 0) state.attackCd -= dt;
    for (const cd of state.slotCooldown) {
      if (cd.remaining > 0) {
        cd.remaining = Math.max(0, cd.remaining - dt);
        if (cd.remaining === 0) cd.total = 0;
      }
    }
    if (ctx.enemy && !state.lvlMode) updateEnemy(ctx.enemy, dt);
  }
  if (ui) { ui.renderHP(); ui.renderMana(); ui.renderStamina(); ui.renderEffects(); ui.renderXP(); ui.renderHotbar(); }
  // close the NPC window if the player walks out of interaction range
  let activeNPC = ui.isNPCOpen() ? ui.getCurrentNPC() : null;
  if (activeNPC) {
    const d = Math.hypot(activeNPC.pos.x - state.pos.x, activeNPC.pos.z - state.pos.z);
    if (d > controls.interactRange) { ui.closeNPCPanel(); activeNPC = null; }
  }
  let activeChest = ui.isChestOpen() ? ui.getCurrentChest() : null;
  if (activeChest) {
    const d = Math.hypot(activeChest.pos.x - state.pos.x, activeChest.pos.z - state.pos.z);
    if (d > controls.interactRange) { ui.closeChestPanel(); activeChest = null; }
  }
  let activeSmithy = ui.isSmithyOpen() ? ui.getCurrentSmithy() : null;
  if (activeSmithy) {
    const d = Math.hypot(activeSmithy.position.x - state.pos.x, activeSmithy.position.z - state.pos.z);
    if (d > controls.interactRange) ui.closeSmithyPanel();
  }
  let activeWorkbench = ui.isCraftingOpen() ? ui.getCurrentWorkbench() : null;
  if (activeWorkbench) {
    const d = Math.hypot(activeWorkbench.position.x - state.pos.x, activeWorkbench.position.z - state.pos.z);
    if (d > controls.interactRange) ui.closeCraftingPanel();
  }
  if (!paused) {
    updateWeather(dt);
    updateParticles(dt);
    updateFire(dt, ctx.camera);
    updateFlameWall(dt);
    updateFlameWallPreview();
    if (ui && ui.updateFlameWallHint) ui.updateFlameWallHint();
    if (ui && ui.tickSmithy) ui.tickSmithy(dt);
    if (ui && ui.tickCrafting) ui.tickCrafting(dt);
    if (!state.lvlMode) for (const npc of ctx.npcs) updateNPC(npc, dt, npc === activeNPC);
    updateFirs(dt, ctx.firTrees);
    updateGrass(dt);
    updateOakTrees(dt, ctx.oakTrees);
    updateRocks(dt);
    updateOreRocks(dt);
    updateClock();
    if (ui && ui.tickTimeWeatherPanel) ui.tickTimeWeatherPanel();
  }
  if (!state.geoMode && !state.lvlMode) {
    updateCamera(dt);
    updatePlacement(dt);
  } else if (state.lvlMode) {
    updateLvlCamera(dt);
  }
  updateLabels();
  updateInteractPrompt();
  const g = document.getElementById('gold');
  if (g) g.textContent = `Gold 🪙 ${state.gold}`;
  const lvl = document.getElementById('lvl');
  if (lvl) lvl.textContent = `Lvl ${state.playerLvl} · XP ${state.playerXp}/${xpForLevel(state.playerLvl)}`;
  // Sun rise/set: advance engine time, drive sky + fog + shadow
  const daySeconds = state.ingameTime % INGAME_DAY_SECONDS;
  const engineHours = daySeconds / 3600;
  const day = Math.floor(state.ingameTime / INGAME_DAY_SECONDS) + 1;
  if (!paused && !state.geoMode) {
    ctx.sky.update({ timeOfDay: engineHours, day, sunIntensity: 1.6, camera: ctx.camera }, dt);
    ctx.scene.fog.color.copy(ctx.sky.getFogColor());
  }
  updateHitboxDebug();
  if (state.geoMode) {
    renderGeoViews();
  } else {
    ctx.renderer.setViewport(0, 0, window.innerWidth, window.innerHeight);
    ctx.renderer.setScissorTest(false);
    ctx.renderer.render(ctx.scene, ctx.camera);
  }
}

init();
window.__engine = state;
window.__GAME_DEBUG__ = installDebugHook();
