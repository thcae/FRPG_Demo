/* ====================================================================
   Entities — enemies and NPCs (definitions, spawn, AI updates).
   ==================================================================== */
import * as THREE from 'three';
import { ctx, state, MAP_SIZE, PLAYER_HEIGHT, grantPlayerXP, isInvincible } from './state.js';
import { addItemToInventory, inventoryFreeSlots } from './ui.js';
import { buildProceduralHero, loadGLB } from './world.js';
import { respawnPlayerAfterDeath } from './player.js';
import { attachLabel, removeLabel } from './labels.js';
import { createStats, lvlPointsFor } from './stats.js';
import { interruptFromDamage } from './mining.js';
import { notify } from './resources.js';
import { setBox, refreshBox, setTorsoCylinder } from './hitbox3d.js';

/* ---- enemy definitions come from the loaded map ---- */
import { normalizeQuest, deserializeQuests } from './quests.js';
export async function makeEnemy(def) {
  if (!def || !def.pos) return null;
  const mesh = await loadGLB(def.url, def.height);
  const enemy = {
    group: new THREE.Group(),
    height: def.height,
    pos: new THREE.Vector3(def.pos.x, 0, def.pos.z),
    yaw: 0,
    hp: def.hp, maxHp: def.hp,
    attackSpeed: def.dex * def.attackSpeedMod,
    name: def.url.includes('rat') ? 'rat' : 'enemy',
    damage: def.damage,
    speed: def.speed,
    flee: def.flee === true,
    attackRange: def.attackRange || 2.0,
    detect: def.detect || 16,
    cooldown: 0, lungeTimer: 0, lvl: def.lvl || 1,
    state: 'wander',
    target: new THREE.Vector3(def.pos.x, 0, def.pos.z),
    wanderTimer: 0,
    stats: createStats(),
    lvlPoints: lvlPointsFor(def.lvl || 1),
    inventory: (def.inventory || []).map(i => ({ id: i.id, count: i.count, chance: i.chance ?? 100 })),
  };
  if (mesh) mesh.rotation.y = Math.PI; // rat head faces -Z in the export; flip so head faces +Z (movement dir)
  enemy.group.add(mesh || buildProceduralHero());
  enemy.group.position.copy(enemy.pos);
  ctx.scene.add(enemy.group);
  setBox(enemy.group);
  attachLabel(enemy);
  return enemy;
}

/* ---- NPC definitions come from the loaded map ---- */

let npcSeq = 0;
function makeNpcId(def) {
  if (def.id) return def.id;
  npcSeq += 1;
  const role = def.role === 'shop' ? 'shop' : 'quest';
  return `npc_${role}_${npcSeq}`;
}

export async function loadNPCModel(gender) {
  const url = gender === 'female' ? './models/fantasy_base_female.glb' : './models/fantasy_base_male.glb';
  const model = await loadGLB(url, PLAYER_HEIGHT)
    || (ctx.playerModel ? ctx.playerModel.clone(true) : buildProceduralHero());
  model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return model;
}

/* Swap the NPC's model to the given gender (default male). */
export async function setNPCGender(npc, gender) {
  const newModel = await loadNPCModel(gender === 'female' ? 'female' : 'male');
  const child = npc.group.children[0];
  if (child) npc.group.remove(child);
  npc.group.add(newModel);
  setTorsoCylinder(npc.group);
  npc.gender = gender === 'female' ? 'female' : 'male';
  return npc;
}

export async function makeNPC(def) {
  const gender = def.gender === 'female' ? 'female' : 'male';
  const npcModel = await loadNPCModel(gender);
  const npc = {
    group: new THREE.Group(),
    id: makeNpcId(def),
    name: def.name,
    gender,
    height: PLAYER_HEIGHT,
    pos: new THREE.Vector3(def.pos.x, PLAYER_HEIGHT, def.pos.z),
    yaw: Math.random() * Math.PI * 2,
    speed: 1.8,
    role: def.role,
    state: 'wander',
    target: new THREE.Vector3(def.pos.x, 0, def.pos.z),
    wanderTimer: 0, lvl: def.lvl || 1,
    stats: createStats(),
    lvlPoints: lvlPointsFor(def.lvl || 1),
    inventory: (def.inventory || []).map(i => ({ id: i.id, price: i.price || 0, count: i.count })),
    quests: deserializeQuests(def.quests),
  };
  npc.group.add(npcModel);
  npc.group.position.copy(npc.pos);
  npc.group.position.y = npc.pos.y - npc.height;
  ctx.scene.add(npc.group);
  setTorsoCylinder(npc.group);
  attachLabel(npc);
  return npc;
}

function enemyDefFromMap(map) {
  // Map formats: single "enemy" (dev_map) or "enemies" array (editor-saved maps).
  if (map?.enemy) return map.enemy;
  const arr = map?.enemies || [];
  return arr.length ? arr[0] : null;
}

export async function loadEnemyAndNPCs(map) {
  const def = enemyDefFromMap(map);
  ctx.enemy = def ? await makeEnemy(def) : null;
  window.__enemy = ctx.enemy;
  window.__npcs = ctx.npcs;

  for (const npcDef of (map.npcs || [])) {
    const npc = await makeNPC(npcDef);
    ctx.npcs.push(npc);
  }
  window.__npcs = ctx.npcs;
}

export async function respawnEnemy(map) {
  const def = enemyDefFromMap(map);
  ctx.enemy = def ? await makeEnemy(def) : null;
  window.__enemy = ctx.enemy;
}

/* ---- drops: enemy inventory spills on death ---- */
export function dropEnemyInventory(enemy) {
  if (!enemy || !enemy.inventory) return;
  // If the inventory is full, all loot spawns in a loot box at the death position.
  const full = inventoryFreeSlots() <= 0;
  const leftover = [];
  for (const slot of enemy.inventory) {
    // Drop chance: each slot is rolled against its chance (100 = always).
    const chance = slot.chance ?? 100;
    if (Math.random() * 100 >= chance) continue;
    if (full) {
      leftover.push({ id: slot.id, count: slot.count });
      continue;
    }
    if (slot.id === 'gold') {
      state.gold += slot.count;
    } else {
      const added = addItemToInventory(slot.id, slot.count);
      const left = slot.count - added;
      if (left > 0) leftover.push({ id: slot.id, count: left });
    }
  }
  if (leftover.length) {
    // spawn a loot chest at the enemy's death position
    loadLootChestAt(enemy.pos, leftover).catch(() => {});
  }
  // track quest progress for all accepted headhunter quests targeting this enemy
  for (const npc of ctx.npcs || []) {
    for (const quest of (npc.quests || [])) {
      const q = normalizeQuest(quest);
      if (!q) continue;
      if (q.type !== 'headhunter') continue;
      if (q.target !== enemy.name) continue;
      if (!state.acceptedQuests.includes(q.id)) continue;
      state.questProgress[q.id] = (state.questProgress[q.id] || 0) + 1;
    }
  }
}

// Spawn a loot chest at the death position (async: loads the loot chest GLB).
export async function loadLootChestAt(pos, inventory) {
  const def = { type: 'loot', pos: { x: pos.x, z: pos.z }, inventory };
  const chest = await makeChest(def);
  ctx.chests.push(chest);
  window.__chests = ctx.chests;
}

export function wanderWanderTargets(e) {
  const half = MAP_SIZE / 2 - 4;
  e.target.set(Math.random() * 2 * half - half, 0, Math.random() * 2 * half - half);
  e.wanderTimer = 2 + Math.random() * 3;
}

export function updateNPC(npc, dt, engaged = false) {
  const toPlayer = new THREE.Vector3(state.pos.x - npc.pos.x, 0, state.pos.z - npc.pos.z);
  const playerDist = toPlayer.length();

  // If the player is actively interacting with the NPC, it stops and faces the player.
  if (engaged) {
    if (playerDist > 0.001) {
      const targetYaw = Math.atan2(toPlayer.x, toPlayer.z);
      npc.yaw = THREE.MathUtils.damp(npc.yaw, targetYaw, 8, dt);
    }
    npc.group.position.set(npc.pos.x, npc.pos.y - npc.height, npc.pos.z);
    npc.group.rotation.y = npc.yaw;
    return;
  }

  // wander: walk toward a target, repick when reached or timer expires
  npc.wanderTimer -= dt;
  const diff = new THREE.Vector3(npc.target.x - npc.pos.x, 0, npc.target.z - npc.pos.z);
  if (diff.lengthSq() < 0.25 || npc.wanderTimer <= 0) wanderWanderTargets(npc);
  let dir = new THREE.Vector3(diff.x, 0, diff.z);
  if (dir.lengthSq() > 0) dir.normalize();

  // Avoid running into the player: steer around him and push away if too close
  const avoidDist = 3.0;
  if (playerDist < avoidDist && playerDist > 0.001) {
    dir.normalize();
    // perpendicular side that keeps the NPC moving around the player, not through him
    const perp = new THREE.Vector3(-toPlayer.z, 0, toPlayer.x).normalize();
    const side = Math.sign(dir.x * perp.x + dir.z * perp.z) || 1;
    dir.addScaledVector(perp, 1.4 * side);
    // if very close, back away slightly instead of walking straight at him
    if (playerDist < 1.4) {
      dir.addScaledVector(toPlayer, -1.0);
    }
    dir.normalize();
  }

  npc.pos.x += dir.x * npc.speed * dt;
  npc.pos.z += dir.z * npc.speed * dt;
  const half = MAP_SIZE / 2 - 2;
  npc.pos.x = THREE.MathUtils.clamp(npc.pos.x, -half, half);
  npc.pos.z = THREE.MathUtils.clamp(npc.pos.z, -half, half);
  if (dir.lengthSq() > 0) {
    const targetYaw = Math.atan2(dir.x, dir.z);
    npc.yaw = THREE.MathUtils.damp(npc.yaw, targetYaw, 6, dt);
  }
  npc.group.position.set(npc.pos.x, npc.pos.y - npc.height, npc.pos.z);
  npc.group.rotation.y = npc.yaw;
}

export function updateEnemy(enemy, dt) {
  const d = new THREE.Vector3(state.pos.x - enemy.pos.x, 0, state.pos.z - enemy.pos.z);
  const dist = d.length();
  const dirToPlayer = dist > 0.001 ? d.clone().divideScalar(dist) : new THREE.Vector3(0, 0, 1);

  // Flee behaviour: runs away when low HP (rats). Additional behavior, toggleable per enemy.
  if (enemy.flee && enemy.hp < enemy.maxHp * 0.35 && dist < enemy.detect) {
    const away = new THREE.Vector3(-dirToPlayer.x, 0, -dirToPlayer.z);
    enemy.pos.x += away.x * enemy.speed * 1.8 * dt;
    enemy.pos.z += away.z * enemy.speed * 1.8 * dt;
    if (away.lengthSq() > 0) {
      const targetYaw = Math.atan2(away.x, away.z);
      enemy.yaw = THREE.MathUtils.damp(enemy.yaw, targetYaw, 8, dt);
    }
    enemy.state = 'flee';
  } else if (dist < enemy.detect) {
    // Chase without clipping: stop at attackRange, then attack every 1/attackSpeed s
    if (dist > enemy.attackRange) {
      enemy.state = 'chase';
      enemy.pos.x += dirToPlayer.x * enemy.speed * dt;
      enemy.pos.z += dirToPlayer.z * enemy.speed * dt;
      const targetYaw = Math.atan2(dirToPlayer.x, dirToPlayer.z);
      enemy.yaw = THREE.MathUtils.damp(enemy.yaw, targetYaw, 8, dt);
      enemy.cooldown = Math.min(enemy.cooldown, 0.25); // quick to first attack on entry
    } else {
      enemy.state = 'attack';
      const targetYaw = Math.atan2(dirToPlayer.x, dirToPlayer.z);
      enemy.yaw = THREE.MathUtils.damp(enemy.yaw, targetYaw, 10, dt);
      enemy.cooldown -= dt;
      if (enemy.cooldown <= 0) {
        // launch attack: lunge toward player + damage
        enemy.cooldown = 1 / enemy.attackSpeed;
        enemy.lungeTimer = 0.25;
        if (!isInvincible()) {
          state.playerHp = Math.max(0, state.playerHp - enemy.damage);
          notify(`<span class="toast-kind">💥</span> You took ${enemy.damage} damage`, false);
          interruptFromDamage();
          if (state.playerHp <= 0 && !state.playerDead) {
            state.playerDead = true;
            respawnPlayerAfterDeath();
          }
        }
      }
      if (enemy.lungeTimer > 0) {
        enemy.lungeTimer -= dt;
        const lunge = Math.min(enemy.lungeTimer / 0.25, 1);
        const away = dist - 1.3; // keep at least 1.3 u from the player
        if (away > 0) {
          const step = Math.min(enemy.speed * 1.6 * dt, away);
          enemy.pos.x += dirToPlayer.x * step;
          enemy.pos.z += dirToPlayer.z * step;
        }
      }
    }
  } else {
    // Wander (off player)
    enemy.state = 'wander';
    if (enemy.wanderTimer <= 0 || enemy.target.distanceTo(enemy.pos) < 0.5) {
      wanderWanderTargets(enemy);
    }
    enemy.wanderTimer -= dt;
    const diff = new THREE.Vector3(enemy.target.x - enemy.pos.x, 0, enemy.target.z - enemy.pos.z);
    if (diff.lengthSq() > 0) diff.normalize();
    enemy.pos.x += diff.x * enemy.speed * 0.5 * dt;
    enemy.pos.z += diff.z * enemy.speed * 0.5 * dt;
    const targetYaw = Math.atan2(diff.x, diff.z);
    if (diff.lengthSq() > 0) enemy.yaw = THREE.MathUtils.damp(enemy.yaw, targetYaw, 6, dt);
  }
  const half = MAP_SIZE / 2 - 2;
  enemy.pos.x = THREE.MathUtils.clamp(enemy.pos.x, -half, half);
  enemy.pos.z = THREE.MathUtils.clamp(enemy.pos.z, -half, half);
  enemy.group.position.set(enemy.pos.x, 0, enemy.pos.z);
  enemy.group.rotation.y = enemy.yaw;

  // Death: drop the enemy's inventory, remove the body
  if (enemy.hp <= 0) {
    killEnemyBody(enemy);
    return;
  }
}

/* ---- shared death handling for enemies (inventory drop, XP, removal) ---- */
export function killEnemyBody(enemy) {
  dropEnemyInventory(enemy);
  const { gain } = grantPlayerXP(enemy.lvl || 1);
  notify(`<span class="toast-kind">🗡️</span> Killed ${enemy.name} — Lvl ${enemy.lvl || 1}`, true);
  notify(`<span class="toast-kind">⭐</span> +${gain} XP`, true);
  ctx.scene.remove(enemy.group);
  removeLabel(enemy);
  if (window.__enemy === enemy) window.__enemy = null;
  if (ctx.enemy === enemy) ctx.enemy = null;
  return { gain };
}

/* ---- chest definitions come from the loaded map ---- */

export async function makeChest(def) {
  const isLoot = def.type === 'loot';
  const mesh = await loadGLB(isLoot ? './models/loot_chest.glb' : './models/chest.glb', 1.0);
  const chest = {
    group: new THREE.Group(),
    type: def.type,
    name: isLoot ? 'Loot Chest' : 'Chest',
    height: 1.0,
    pos: new THREE.Vector3(def.pos.x, 0, def.pos.z),
    yaw: Math.atan2(def.pos.x, def.pos.z) + Math.PI, // face roughly toward center
    inventory: (def.inventory || []).map(i => ({ id: i.id, count: i.count })),
  };
  chest.group.add(mesh || buildFallbackChest());
  chest.group.position.copy(chest.pos);
  chest.group.rotation.y = chest.yaw;
  ctx.scene.add(chest.group);
  setBox(chest.group);
  return chest;
}

// simple low-poly box fallback for a chest (only if the GLB failed to load)
export function buildFallbackChest() {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x4a2e1a, roughness: 0.8, metalness: 0.0 });
  const band = new THREE.MeshStandardMaterial({ color: 0x8a7430, roughness: 0.4, metalness: 0.8 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.42, 0.62), wood);
  base.position.y = 0.21;
  base.castShadow = true;
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.20, 0.62), wood);
  lid.position.y = 0.52;
  lid.castShadow = true;
  const lip = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.05, 0.66), band);
  lip.position.y = 0.63;
  lip.castShadow = true;
  const lock = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.10), band);
  lock.position.set(0, 0.52, 0.24);
  lock.castShadow = true;
  g.add(base, lid, lip, lock);
  return g;
}

export async function loadChests(map) {
  for (const def of (map.chests || [])) {
    const chest = await makeChest(def);
    ctx.chests.push(chest);
  }
  window.__chests = ctx.chests;
}

export function removeChest(chest) {
  if (chest && chest.group) {
    ctx.scene.remove(chest.group);
    const i = ctx.chests.indexOf(chest);
    if (i >= 0) ctx.chests.splice(i, 1);
    window.__chests = ctx.chests;
  }
}
