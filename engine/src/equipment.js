/* ====================================================================
   Equipment — held-item activation (attack / use).

   Hotbar slots are equipment slots. Pressing the slot's number:
     - a different slot  -> switches the held item (selects it)
     - the currently held slot -> activates the item (attack / use)
   Left mouse button (mouse 1) while the mouse is captured (Tab)
   also activates the currently held item.

   Nothing held in hand -> a bare punch: strength stat scales damage,
   agility stat scales cooldown.
   ======================================================================= */
import * as THREE from 'three';
import { ctx, state, addEffect } from './state.js';
import { selectedItem, selectedSlot, setHotbarSlot, removeOneItemFromInventory } from './ui.js';
import { notify } from './resources.js';
import { activateFlameWall } from './flamewall.js';

/* ---- weapon / tool definitions: damage (base), range, cooldown ---- */
function toolDef(tier) {
  const base = [6, 8, 11, 14, 18, 22, 28, 34][tier];
  return { kind: 'weapon', damage: base, range: 2.4, cooldown: 0.75 };
}

export const EQUIPMENT = {
  dagger:         { kind: 'weapon', damage: 9,  range: 2.1, cooldown: 0.45 },
  bow:             { kind: 'weapon', damage: 12, range: 6.0, cooldown: 1.2 },
  hammer_stone:    toolDef(2), hammer_iron: toolDef(3), hammer_silver: toolDef(4),
  hammer_gold: toolDef(5), hammer_mythril: toolDef(6), hammer_adamantite: toolDef(7),
  axe_wood_fir:    toolDef(0), axe_wood_oak: toolDef(1), axe_stone: toolDef(2),
  axe_iron: toolDef(3), axe_silver: toolDef(4), axe_gold: toolDef(5),
  axe_mythril: toolDef(6), axe_adamantite: toolDef(7),
  pickaxe_wood_oak: toolDef(1), pickaxe_stone: toolDef(2), pickaxe_iron: toolDef(3),
  pickaxe_silver: toolDef(4), pickaxe_gold: toolDef(5), pickaxe_mythril: toolDef(6),
  pickaxe_adamantite: toolDef(7),
  scroll:          { kind: 'heal', amount: 30, cooldown: 0.3 },
  stone:           { kind: 'heal', amount: 25, cooldown: 0.3 },
  spellbook:       { kind: 'weapon', damage: 20, range: 4.0, cooldown: 1.5 },
};

/* Bare punch (nothing held in hand): strength scales damage, agility scales cooldown. */
export function punchDef() {
  const s = state.playerStats;
  const damage = 5 + s.strength * 3;
  const cooldown = 0.8 / (1 + s.agility * 0.25);
  return { kind: 'weapon', damage, range: 2.0, cooldown, label: 'Punch' };
}

/* ---- cooldown helper: agility scales any equipment's cooldown ---- */
function scaledCooldown(base) {
  return base / (1 + state.playerStats.agility * 0.25);
}

function scaledDamage(base) {
  return base + state.playerStats.strength * 2;
}

/* Record a per-slot cooldown for the currently held hotbar slot. */
function recordSlotCooldown(cd) {
  const slot = selectedSlot();
  state.slotCooldown[slot] = { remaining: cd, total: cd };
}

/* Activate the currently held equipment. Returns true if the action launched. */
export function useHeldEquipment() {
  const entry = selectedItem();
  if (state.attackCd > 0) return false;

  // Held skill: activate it (Flame Wall enters targeting mode)
  if (entry && entry.skill) {
    if (entry.id === 'fire-right-active-2') return activateFlameWall();
    notify(`<span class="toast-kind">⛔</span> ${entry.id} is not usable yet`, false);
    return false;
  }

  // Nothing held: bare punch
  if (!entry) {
    if (!ctx.enemy) return false;
    const def = punchDef();
    const d = enemyDistance();
    if (d > def.range) return false;
    state.attackCd = Math.max(0.05, def.cooldown);
    recordSlotCooldown(state.attackCd);
    launchAttack(def, Math.max(0, Math.round(def.damage)));
    return true;
  }

  const items = entry; // { id, count }
  const def = EQUIPMENT[items.id];

  if (!def) {
    // Non-equipment item (materials, gold, bone, ...): no action
    notify(`<span class="toast-kind">⛔</span> ${items.id} is not usable`, false);
    return false;
  }

  if (def.kind === 'ward') {
    addEffect('invincible', 'Ward', '🛡', def.duration);
    state.attackCd = scaledCooldown(def.cooldown);
    recordSlotCooldown(state.attackCd);
    removeOneItemFromInventory(items.id);
    notify(`🛡 Ward raised — ${def.duration.toFixed(1)}s invulnerable`, true);
    return true;
  }

  if (def.kind === 'heal') {
    if (state.playerHp >= state.playerMaxHp) {
      notify(`<span class="toast-kind">⛔</span> Already at full HP`, false);
      return false;
    }
    state.playerHp = Math.min(state.playerMaxHp, state.playerHp + def.amount);
    state.attackCd = scaledCooldown(def.cooldown);
    recordSlotCooldown(state.attackCd);
    removeOneItemFromInventory(items.id);
    notify(`🧪 ${def.amount} HP restored`, true);
    return true;
  }

  if (def.kind === 'weapon') {
    if (!ctx.enemy) return false;
    const d = enemyDistance();
    if (d > def.range) return false;
    state.attackCd = scaledCooldown(def.cooldown);
    recordSlotCooldown(state.attackCd);
    launchAttack(def, Math.max(0, Math.round(scaledDamage(def.damage))));
    return true;
  }

  return false;
}

function enemyDistance() {
  return new THREE.Vector3(ctx.enemy.pos.x - state.pos.x, 0, ctx.enemy.pos.z - state.pos.z).length();
}

function launchAttack(def, damage) {
  ctx.enemy.hp = Math.max(0, ctx.enemy.hp - damage);
  notify(`<span class="toast-kind">⚔️</span> ${def.kind === 'weapon' ? 'Attack' : 'Use'} — ${damage} damage`, true);
}

/* Switch to a hotbar slot. If the slot is the currently held one, activate it;
   otherwise just switch the held item. */
export function hotbarAction(slotIdx) {
  const sel = selectedSlot();
  if (sel === slotIdx) {
    useHeldEquipment();
  } else {
    setHotbarSlot(slotIdx);
  }
}
