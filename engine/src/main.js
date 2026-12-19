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
import { ctx, state, xpForLevel, TIME_SCALE, INGAME_DAY_SECONDS, INGAME_DAY_HOURS, PLAYER_HEIGHT } from './state.js';
import { createTerrain, buildProceduralHero, loadPlayerModel } from './world.js';
import { loadGrass, updateGrass } from './grass.js';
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
import { updateCamera } from './camera.js';
import { updateLabels } from './labels.js';
import { updateHitboxDebug } from './hitboxes.js';
import { Sky } from './sky.js';
import { removeLabel, removeOvenLabel } from './labels.js';
import { loadMap, loadMapIndex, saveMap, loadEditorMapFile, createMap, renameMap, deleteMap } from './map_loader.js';
import { makeDoorInstance, toggleDoor, updateDoors, isDoorInstance, DOOR_OPEN_ANGLE } from './doors.js';
import { preloadPlacementModels, enterPlacement, exitPlacement, isPlacementOpen, updatePlacement, placeCurrent, mouseNdc, rotatePlacement, serializeEditorMap, loadEditorBuildings, loadEditorModels, loadEditorChests, loadEditorNPCs, loadEditorEnemies, clearEditorNonBuildings } from './placement.js';
import { addEmitter, removeEmitter, clearParticles, updateParticles, makeEmitterSpec } from './particles.js';
import { initWeather, updateWeather, clearWeather, getWeatherLabel } from './weather.js';

let ui = null;
let currentMapName = null;
let gameStarted = false;

/* ---- menu / map selection ---- */
function showMainMenu() {
  const menu = document.getElementById('main-menu');
  if (menu) menu.classList.remove('hidden');
  const sel = document.getElementById('map-select');
  if (sel) sel.classList.add('hidden');
}

function hideMainMenu() {
  const menu = document.getElementById('main-menu');
  if (menu) menu.classList.add('hidden');
  console.log('[engine] main menu closed');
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
  state.enemyRespawnTimer = 0;
  console.log('[engine] entities loaded for', map.name, '— enemy/NPCs/chests/trees/rocks/ores/workbenches/ovens placed');
}

/* ---- map editor ---- */
async function loadIntoEditor(map) {
  // Load a map payload into the editor (shared by the editor Load modal and the map-selection Edit button)
  clearMapEntities();
  ctx.map = map;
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
  state.pos.set(0, PLAYER_HEIGHT + 6, 0);
  state.vel.set(0, 0, 0);
  ctx.playerGroup.position.copy(state.pos);
  const btnMaps = document.getElementById('btn-maps');
  if (btnMaps) btnMaps.style.display = 'none';
  if (mapName) {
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
  const overlay = document.getElementById('editor-overlay');
  if (overlay) overlay.classList.remove('show');
  closeEditorModal();
  state.editorMode = false;
  state.pos.set(0, PLAYER_HEIGHT, 0);
  state.vel.set(0, 0, 0);
  ctx.playerGroup.position.copy(state.pos);
  clearMapEntities();   // discard unsaved editor content
  ctx.map = null;
  showMainMenu();
  const btnMaps = document.getElementById('btn-maps');
  if (btnMaps) btnMaps.style.display = 'none';
  console.log('[engine] map editor exited');
}

/* ---- editor save / load ---- */
function closeEditorModal() {
  const modal = document.getElementById('editor-modal');
  if (modal) { modal.classList.remove('show'); modal.innerHTML = ''; }
}

function openEditorSaveModal() {
  const modal = document.getElementById('editor-modal');
  if (!modal) return;
  modal.innerHTML = `
    <div class="modal-panel">
      <h3>Save Map</h3>
      <div class="modal-label">Name</div>
      <input type="text" id="editor-save-name" placeholder="map_name" spellcheck="false">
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
  nameEl.focus();
  modal.querySelector('#editor-save-confirm').addEventListener('click', async () => {
    const raw = (nameEl.value || '').trim();
    const name = raw.toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
    if (!name) { alert('Enter a valid map name.'); return; }
    const title = (titleEl.value || '').trim() || name;
    const description = (descEl.value || '').trim();
    try {
      const payload = serializeEditorMap(name, title, description);
      await saveMap(name, payload);
      closeEditorModal();
      state.editorSavedName = name;
      console.log('[engine] map saved:', name);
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
    const spawn = map.spawn || { x: 0, z: 0 };
    state.pos.set(spawn.x, state.pos.y, spawn.z);
    ctx.playerGroup.position.copy(state.pos);
    clearMapEntities(); // no-op on first boot (empty) but harmless
    loadEntities(map);
    hideMainMenu();
    hideMapSelection();
    document.getElementById('load').style.display = 'none';
    const btnMaps = document.getElementById('btn-maps');
    if (btnMaps) btnMaps.style.display = 'block';
    console.log('[engine] game started on map:', map.name);
  }).catch(err => console.error('[engine] map load failed:', err.message));
}

function switchMap(mapName) {
  loadMap(mapName).then(map => {
    currentMapName = mapName;
    clearMapEntities();
    loadEntities(map);
    hideMapSelection();
    const spawn = map.spawn || { x: 0, z: 0 };
    state.pos.set(spawn.x, state.pos.y, spawn.z);
    ctx.playerGroup.position.copy(state.pos);
    console.log('[engine] map switched to:', map.name, 'in place (state persists)');
  }).catch(err => console.error('[engine] map switch failed:', err.message));
}

/* ---- in-game "Maps" button ---- */
function addMapButton(uiEl) {
  const btn = document.createElement('button');
  btn.id = 'btn-maps';
  btn.textContent = 'Maps';
  btn.addEventListener('click', () => {
    hideMainMenu();
    openMapSelection(true);
  });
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
  loadGrass();   // instanced grass clumps — one draw call, custom shader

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
  addMapButton(ui.uiEl);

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

  document.getElementById('back-btn').addEventListener('click', () => {
    hideMapSelection();
    showMainMenu();
  });

  const quitBtn = document.getElementById('quit-btn');
  if (quitBtn) quitBtn.addEventListener('click', () => {
    // in-game equivalent of the browser tab-close shortcut: return to the main menu
    showMainMenu();
  });

  let dragStart = null;
  let dragging = false;

  ctx.canvas.addEventListener('mousedown', (e) => {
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
    if (ui.isGrabbed() && e.button === controls.equipment.mouseButton) {
      // mouse 1 while the mouse is captured: use the currently held equipment
      useHeldEquipment();
      return;
    }
    dragging = true;
    dragStart = { x: e.clientX, y: e.clientY };
  });
  ctx.canvas.addEventListener('contextmenu', (e) => {
    if (isPlacementOpen()) e.preventDefault();
  });
  window.addEventListener('mousemove', (e) => {
    mouseNdc.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouseNdc.y = -(e.clientY / window.innerHeight) * 2 + 1;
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
    state.camDist = THREE.MathUtils.clamp(state.camDist + e.deltaY * controls.camera.wheelZoomSpeed, controls.camera.zoomMin, controls.camera.zoomMax);
  }, { passive: true });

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
      if (ui.isNPCOpen()) { ui.closeNPCPanel(); }
      else if (ui.isChestOpen()) { ui.closeChestPanel(); }
      else if (ui.isSmithyOpen()) { ui.closeSmithyPanel(); }
      else if (ui.isCraftingOpen()) { ui.closeCraftingPanel(); }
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
          if (kind === 'npc') ui.openNPCPanel(nearest);
          else if (kind === 'chest') ui.openChestPanel(nearest);
          else if (kind === 'smithy') ui.openSmithyPanel(nearest);
          else if (kind === 'workbench') ui.openCraftingPanel(nearest);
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
  const paused = state.editorMode;   // map editor freezes the world (initial state editable)
  if (!paused) {
    state.ingameTime += dt * TIME_SCALE;   // ingame seconds
  }

  state.frame++;
  if (!paused && !ctx.enemy) {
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

  applyPhysics(dt);
  updateDoors(dt);
  if (!paused) {
    updateMining(dt);
    if (state.attackCd > 0) state.attackCd -= dt;
    if (ctx.enemy) updateEnemy(ctx.enemy, dt);
  }
  if (ui) { ui.renderHP(); ui.renderMana(); ui.renderStamina(); ui.renderEffects(); ui.renderXP(); }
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
    if (ui && ui.tickSmithy) ui.tickSmithy(dt);
    if (ui && ui.tickCrafting) ui.tickCrafting(dt);
    for (const npc of ctx.npcs) updateNPC(npc, dt, npc === activeNPC);
    updateFirs(dt, ctx.firTrees);
    updateGrass(dt);
    updateOakTrees(dt, ctx.oakTrees);
    updateRocks(dt);
    updateOreRocks(dt);
    updateClock();
    if (ui && ui.tickTimeWeatherPanel) ui.tickTimeWeatherPanel();
  }
  updateCamera(dt);
  updatePlacement(dt);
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
  if (!paused) {
    ctx.sky.update({ timeOfDay: engineHours, day, sunIntensity: 1.6, camera: ctx.camera }, dt);
    ctx.scene.fog.color.copy(ctx.sky.getFogColor());
  }
  updateHitboxDebug();
  ctx.renderer.render(ctx.scene, ctx.camera);
}

init();
window.__engine = state;
window.__ctx = ctx;
