/* ====================================================================
   State — shared constants, mutable state, and engine context for the engine.
   All modules import from here; never hardcode values elsewhere.
   ==================================================================== */
import * as THREE from 'three';
import { controls } from './controls.js';
import { createStats } from './stats.js';

/* ---- constants ---- */
export const MAP_SIZE = 900;         // world units (flat map boundary, 5x)
export const GROUND_Y = 0;
export const GRAVITY = controls.movement.gravity;
export const WALK_SPEED = controls.movement.walkSpeed;
export const RUN_SPEED = controls.movement.runSpeed;
export const JUMP_VELOCITY = controls.movement.jumpVelocity;
export const STAMINA_MAX = controls.stamina.max;
export const STAMINA_REGEN = controls.stamina.regenRate;
export const STAMINA_SPRINT_RATE = controls.stamina.sprintRate;
export const DODGE_COST = controls.stamina.dodgeCost;
export const DODGE_DISTANCE = controls.stamina.dodgeDistance;
export const DODGE_DURATION = controls.stamina.dodgeDuration;
export const DODGE_MIN_SPRINT_TIME = controls.stamina.dodgeMinSprintTime;
export const MANA_BASE = 10;          // mana at int level 1
export const MANA_PER_INT = 10;       // +10 mana per intelligence level
export const MANA_REGEN_RATE = 0.001;  // 0.1% of max mana per second
export const CAMERA_DISTANCE = controls.camera.baseDistance;
export const CAMERA_HEIGHT = controls.camera.height;
export const PLAYER_HEIGHT = controls.movement.playerHeight;

/* ---- time system ----
 * 1 ingame day = 6 hours; 4x real time.
 * 1 real second = 4 ingame seconds; one ingame day = 6h = 21600 ingame seconds (= 5400 real seconds = 90 real minutes).
 */
export const TIME_SCALE = 4;            // ingame seconds per real second
export const INGAME_DAY_HOURS = 6;      // hours per ingame day
export const INGAME_DAY_SECONDS = INGAME_DAY_HOURS * 3600;  // 21600 ingame seconds

/* ---- mutable state (single shared instance) ---- */
export const state = {
  keys: new Set(),
  yaw: 0,
  moveDir: new THREE.Vector3(0, 0, 0),
  pos: new THREE.Vector3(0, PLAYER_HEIGHT, 0),
  vel: new THREE.Vector3(0, 0, 0),
  grounded: true,
  running: false,
  camYaw: 0,
  camPitch: 0.3,
  camDist: CAMERA_DISTANCE,
  cameraFov: controls.camera.fovDefault,
  frame: 0,
  fps: 0,
  fpsTime: 0,
  playerHp: 100,
  playerMaxHp: 100,
  playerDead: false,
  gold: 0,
  playerLvl: 1,
  playerXp: 0,
  playerStats: createStats(),
  playerLvlPoints: 0,
  attackCd: 0,
  // Per-hotbar-slot cooldowns: [{ remaining, total }] (remaining <= 0 = ready)
  slotCooldown: Array.from({ length: controls.hotbar.size }, () => ({ remaining: 0, total: 0 })),
  stamina: STAMINA_MAX,
  mana: 10,
  maxMana: 10,
  staminaExhausted: false,
  sprintTime: 0,
  dodgeTimer: 0,
  dodgeDir: new THREE.Vector3(0, 0, 0),
  effects: [],                  // { id, name, icon, remaining, duration }
  mining: null,                 // { target, toolId, progress, duration } — active mining/chopping session
  placement: null,              // { itemId, valid } — active build-placement mode
  editorMode: false,          // map-editor fly mode
  menuOpen: false,           // in-game pause menu open
  panelOpenedFromGrabbed: false, // an E-opened panel was opened while the mouse was captured (Tab)
  geoMode: false,             // 📐 geometry preview: 3 ortho viewports
  brushMode: false,           // 🖌 brush mode: paint grass clumps onto the geometry
  debugHitboxes: false,      // F8: show all hitboxes
  lvlMode: false,          // Lvl system: elevated camera looking at sun/moon/eyes
  acceptedQuests: [],
  questProgress: {},
  enemyRespawnTimer: 0,
  ingameTime: 1.4 * 3600 - 15 * 60, // starts 15 ingame minutes before sunrise (sunrise at 1.5h)
  unlockedSkills: {},
  flameWallTargeting: null,  // { points: [{x,z}] } while in 2-point targeting mode
  flameWalls: [],          // active flame-wall handles { flames, emitters, origin, duration, remaining, tick }
};

/* ---- engine context (renderer/scene/camera/entities) ---- */
export const ctx = {
  renderer: null,
  scene: null,
  camera: null,
  playerGroup: null,
  playerMesh: null,
  sky: null,
  sun: null,
  terrain: null,
  clock: null,
  canvas: null,
  glTFInfo: null,
  enemy: null,
  npcs: [],
  chests: [],
  ratMesh: null,
  playerModel: null,
  firTrees: null,
  oakTrees: null,
  rocks: null,
  ironRocks: null,
  oreRocks: { silver: null, gold: null, mythril: null, adamantite: null, coal: null },
  baseOreMeshes: {},
  baseRockMesh: null,
  treeRespawns: [],
  workbenches: [],
  smithyOvens: [],
  placedBuildings: [],
  placedModels: [],
  editorEnemies: [],
  placedGeometry: [],   // committed geometry groups (collision + scene)
  fires: [],            // fire effect handles (flame billboards + particle emitters)
  brush: null,                // brushed grass instanced meshes
  map: null,
};

/* ---- stamina / dodge / effects ---- */
export function hasEffect(id) {
  return state.effects.some(e => e.id === id);
}

export function isInvincible() {
  return hasEffect('invincible');
}

// Add an effect; if the same id is active, refresh its duration (take max).
export function addEffect(id, name, icon, duration) {
  const existing = state.effects.find(e => e.id === id);
  if (existing) {
    if (existing.remaining < duration) existing.remaining = duration;
    return;
  }
  state.effects.push({ id, name, icon, remaining: duration, duration });
}

// Tick effects down by dt; drop spent ones.
export function tickEffects(dt) {
  for (const e of state.effects) e.remaining -= dt;
  state.effects = state.effects.filter(e => e.remaining > 0);
}

/* ---- flame wall ---- */
// Max wall length: 0.5 units per intelligence level, capped at 10 units.
export const FLAME_WALL_DURATION = 8;
export const FLAME_WALL_RADIUS = 1.4;
export const FLAME_WALL_COOLDOWN = 4;
export const FLAME_WALL_DAMAGE = 10;
export const FLAME_WALL_TICK = 0.5;
export function flameWallMaxLength() {
  const int = state.playerStats?.intelligence ?? 1;
  return Math.min(10, 0.5 * int);
}

/* ---- mana / level ---- */
export function maxManaFor(int) {
  return MANA_BASE * Math.max(1, int ?? 1);
}

// Recompute max mana from intelligence; clips current mana into range.
export function refreshManaMax() {
  state.maxMana = maxManaFor(state.playerStats.intelligence);
  state.mana = Math.min(state.mana, state.maxMana);
}

/* ---- level / xp ---- */
// XP needed to go from `lvl` to `lvl + 1`: 100 at level 1, scaling ×1.5 per level.
export function xpForLevel(lvl) {
  return Math.round(100 * Math.pow(1.5, lvl - 1));
}

// XP granted for killing something of `killedLvl`, scaled by the player's own lvl.
export function xpForKill(killedLvl, ownLvl) {
  return Math.round((killedLvl / ownLvl) * (10 + ownLvl));
}

// Grant XP to the player, applying level-ups. Returns the new level (and xp gained).
export function grantPlayerXP(killedLvl) {
  const gain = xpForKill(killedLvl, state.playerLvl);
  state.playerXp += gain;
  while (state.playerXp >= xpForLevel(state.playerLvl)) {
    state.playerXp -= xpForLevel(state.playerLvl);
    state.playerLvl += 1;
    state.playerLvlPoints += 1; // 1 unallocated level point per level-up
    refreshManaMax();
  }
  return { gain, lvl: state.playerLvl };
}

/* ---- stat spending (player lvl points) ----
 * 1 level point per level-up; spendable in the lvl-mode overlay.
 * strength/agility apply automatically (existing formulas).
 * intelligence refreshes max mana (and clips current mana).
 * endurance grants +10 max HP and +10 current HP. */
export function spendPlayerLvlPoint(stat) {
  if (state.playerLvlPoints <= 0) return false;
  if (!state.playerStats || !(stat in state.playerStats)) return false;
  state.playerStats[stat] += 1;
  state.playerLvlPoints -= 1;
  if (stat === 'intelligence') {
    refreshManaMax();
  } else if (stat === 'endurance') {
    state.playerMaxHp += 10;
    state.playerHp = Math.min(state.playerMaxHp, state.playerHp + 10);
  }
  return true;
}

/* ---- skill unlock spending ----
 * Skills cost lvl points: passives 2 pts, actives 3 pts.
 * Spent on unlocking a skill node in the lvl menu. */
export function spendSkillPoints(cost) {
  if (state.playerLvlPoints < cost) return false;
  state.playerLvlPoints -= cost;
  return true;
}

/* Render-friendly stat metadata (label + tooltip description). */
export const STAT_META = [
  { key: 'strength', label: 'Strength', desc: 'Gather faster · weapon damage up' },
  { key: 'agility', label: 'Agility', desc: 'Cooldown down · attack faster' },
  { key: 'intelligence', label: 'Intelligence', desc: 'Max mana up' },
  { key: 'endurance', label: 'Endurance', desc: 'Max HP up' },
];
