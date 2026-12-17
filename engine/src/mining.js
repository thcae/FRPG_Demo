/* ====================================================================
   Mining — chop trees / mine rocks and ores over time.
   Pressing E with a valid tool starts a mining session; the character
   spends as long as the target's duration mining, unless the player starts
   moving, gets damaged, or switches to a different held item, which interrupts it (progress resets).

   Durations:
     trees: oak 2.5s, fir 5s
     raw stone 2.5s, coal 5s, iron 10s, silver 20s, gold 40s,
     mythril 80s, adamantite 160s
   ======================================================================= */
import * as THREE from 'three';
import { ctx, state } from './state.js';
import { gatherSpeedFactor } from './stats.js';
import { controls, hasAny } from './controls.js';
import { checkInteract, treeYield, rockYield, notify, collectTargets, axeRank, pickRank } from './resources.js';
import { queueFirRespawn } from './firs.js';
import { queueOakRespawn } from './oaks.js';
import { queueRockRespawn } from './rocks.js';
import { queueOreRockRespawn } from './ore_rocks.js';
import { addItemToInventory } from './ui.js';

const TREE_DURATIONS = { fir: 5, oak: 2.5 };
const SPEED_BY_TIER = [0.75, 0.5, 1.0, 1.25, 1.5, 1.75, 2.0, 2.25];
const MINE_DURATIONS = {
  raw: 2.5,
  coal: 5,
  iron: 10,
  silver: 20,
  gold: 40,
  mythril: 80,
  adamantite: 160,
};

export function speedFactor(target, toolId) {
  const rank = target.kind === 'tree' ? axeRank(toolId) : pickRank(toolId);
  const idx = rank < 0 ? 0 : rank;
  return SPEED_BY_TIER[idx] ?? 1;
}

export function durationFor(target, toolId, stats = null) {
  const strengthStats = stats ?? state.playerStats;
  const base = target.kind === 'tree' ? (TREE_DURATIONS[target.type] ?? 5)
    : target.kind === 'rock' ? MINE_DURATIONS.raw
    : (MINE_DURATIONS[target.type] ?? 5);
  return base / speedFactor(target, toolId) / gatherSpeedFactor(strengthStats);
}

/* ---- active mining session (lives in state.mining) ---- */
export function startMining(target, toolId, stats = null) {
  const check = checkInteract(target, toolId);
  if (!check.ok) {
    notify(`<span class="toast-kind">⛔</span> ${check.msg}`, false);
    return false;
  }
  state.mining = {
    target,
    toolId,
    progress: 0,
    duration: durationFor(target, toolId, stats),
  };
  return true;
}

export function cancelMining() {
  if (!state.mining) return;
  state.mining = null;
  hideProgressBar();
}

function interrupt(msg) {
  cancelMining();
  if (msg) notify(`<span class="toast-kind">⚠️</span> ${msg}`, false);
}

/* ---- one tick: advances progress, handles interrupts ---- */
export function updateMining(dt) {
  const m = state.mining;
  if (!m) return;
  const k = state.keys;

  // interrupt on movement keys or jump/dodge
  const moving = hasAny(k, controls.movement.forwardKeys) || hasAny(k, controls.movement.backKeys) ||
    hasAny(k, controls.movement.leftKeys) || hasAny(k, controls.movement.rightKeys);
  if (moving || k.has(controls.movement.jumpKey)) {
    interrupt('Mining interrupted — you started moving.');
    return;
  }

  // face the target while digging
  const tx = m.target.x - state.pos.x, tz = m.target.z - state.pos.z;
  if (tx * tx + tz * tz > 0.001) {
    const targetYaw = Math.atan2(tx, tz);
    state.yaw = THREE.MathUtils.damp(state.yaw, targetYaw, 10, dt);
  }

  m.progress += dt;
  updateProgressBar(m);
  if (m.progress >= m.duration) {
    finishMining();
  }
}

function finishMining() {
  const m = state.mining;
  if (!m) return;
  state.mining = null;
  hideProgressBar();
  const target = m.target;
  const inst = target.inst;

  if (target.kind === 'tree') {
    const drop = treeYield(target.type, inst);
    addItemToInventory(drop.item, drop.qty);
    inst.userData.dead = true;
    const group = ctx.firTrees?.children?.includes(inst) ? ctx.firTrees : (ctx.oakTrees?.children?.includes(inst) ? ctx.oakTrees : null);
    if (group) group.remove(inst);
    const def = { x: inst.position.x, z: inst.position.z, yaw: inst.rotation.y, scale: inst.userData.targetScale ?? 1 };
    if (target.type === 'fir') queueFirRespawn(def, ctx.baseFirMesh);
    else queueOakRespawn(def, ctx.baseOakMesh);
    notify(`🪵 Cut the ${target.type} tree — got ${drop.qty} ${drop.item.replace('_', ' ')}`, true);
  } else {
    const drop = rockYield(target.type, inst);
    addItemToInventory(drop.item, drop.qty);
    inst.userData.dead = true;
    const def = { x: inst.position.x, z: inst.position.z, yaw: inst.rotation.y, scale: inst.userData.targetScale ?? inst.scale.x ?? 1 };
    if (target.kind === 'rock') {
      if (ctx.rocks) ctx.rocks.remove(inst);
      queueRockRespawn(def, ctx.baseRockMesh);
    } else if (target.type === 'iron') {
      if (ctx.ironRocks) ctx.ironRocks.remove(inst);
      queueOreRockRespawn('iron', def, ctx.baseOreMeshes?.iron);
    } else {
      const group = ctx.oreRocks?.[target.type];
      if (group) group.remove(inst);
      queueOreRockRespawn(target.type, def, ctx.baseOreMeshes?.[target.type]);
    }
    notify(`⛏️ Mined the ${target.kind === 'rock' ? 'rock' : target.type} — got ${drop.qty} ${drop.item.replace('_', ' ')}`, true);
  }
}

/* ---- progress bar DOM ---- */
function ensureBar() {
  let el = document.getElementById('mining-bar');
  if (!el) {
    el = document.createElement('div');
    el.id = 'mining-bar';
    el.innerHTML = '<div class="mining-fill"></div><div class="mining-text"></div>';
    document.body.appendChild(el);
  }
  return el;
}

function updateProgressBar(m) {
  const el = ensureBar();
  el.style.display = 'block';
  const pct = Math.min(100, (m.progress / m.duration) * 100);
  const fill = el.querySelector('.mining-fill');
  const text = el.querySelector('.mining-text');
  if (fill) fill.style.width = `${pct}%`;
  const verb = m.target.kind === 'tree' ? 'Cutting' : 'Mining';
  const name = m.target.kind === 'tree' ? `${m.target.type} tree` : (m.target.kind === 'rock' ? 'rock' : `${m.target.type} rock`);
  if (text) text.textContent = `${verb} ${name} — ${(m.duration - m.progress).toFixed(1)}s`;
}

function hideProgressBar() {
  const el = document.getElementById('mining-bar');
  if (el) el.style.display = 'none';
}

/* external interrupt: damage / NPC hit etc. */
export function interruptFromDamage(msg = 'Interrupted — you took damage.') {
  if (!state.mining) return; // no active mining session — nothing to interrupt
  interrupt(msg);
}

/* ---- nearest valid resource target within range (or null) ---- */
export function nearestResource(maxRange) {
  const targets = collectTargets(ctx);
  let nearest = null, dist = Infinity;
  for (const t of targets) {
    const d = Math.hypot(t.x - state.pos.x, t.z - state.pos.z);
    if (d < dist) { dist = d; nearest = t; }
  }
  if (nearest && dist <= maxRange) return nearest;
  return null;
}

/* ---- tool-switch interrupt: cancels the session when the held slot changes ---- */
export function interruptOnToolSwitch() {
  if (!state.mining) return;
  interrupt('Mining interrupted — tool changed.');
}
