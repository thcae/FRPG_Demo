/* ====================================================================
   Player — physics, reset, and death/respawn.
   ==================================================================== */
import * as THREE from 'three';
import { controls, hasAny } from './controls.js';
import { resolveCollisions } from './collisions.js';
import { cancelMining } from './mining.js';
import { ctx, state, MAP_SIZE, GRAVITY, WALK_SPEED, RUN_SPEED, JUMP_VELOCITY, PLAYER_HEIGHT,
  STAMINA_MAX, STAMINA_REGEN, STAMINA_SPRINT_RATE, DODGE_COST, DODGE_DISTANCE, DODGE_DURATION, DODGE_MIN_SPRINT_TIME,
  addEffect, tickEffects, MANA_REGEN_RATE, refreshManaMax } from './state.js';

export function reset() {
  cancelMining();
  state.pos.set(0, PLAYER_HEIGHT, 0);
  state.vel.set(0, 0, 0);
  state.grounded = true;
  state.playerHp = state.playerMaxHp;
  state.playerDead = false;
  refreshManaMax();
  state.mana = state.maxMana;
  state.stamina = STAMINA_MAX;
  state.staminaExhausted = false;
  state.sprintTime = 0;
  state.dodgeTimer = 0;
  state.effects = [];
  ctx.playerGroup.position.copy(state.pos);
  if (ctx.enemy) { ctx.enemy.hp = ctx.enemy.maxHp; ctx.enemy.state = 'wander'; ctx.enemy.cooldown = 0; }
  else { /* enemy dead: main.js respawns it */ }
}

export function respawnPlayerAfterDeath() {
  cancelMining();
  state.playerHp = state.playerMaxHp;
  state.playerDead = false;
  refreshManaMax();
  state.mana = state.maxMana;
  state.pos.set(0, PLAYER_HEIGHT, 0);
  state.vel.set(0, 0, 0);
  state.grounded = true;
  state.stamina = STAMINA_MAX;
  state.staminaExhausted = false;
  state.sprintTime = 0;
  state.dodgeTimer = 0;
  state.effects = [];
  ctx.playerGroup.position.copy(state.pos);
  if (ctx.enemy) ctx.enemy.hp = ctx.enemy.maxHp;
}

export function applyEditorPhysics(dt) {
  const k = state.keys;
  const ed = controls.editor;
  const forward = hasAny(k, controls.movement.forwardKeys) ? 1 : (hasAny(k, controls.movement.backKeys) ? -1 : 0);
  const strafe = hasAny(k, controls.movement.rightKeys) ? 1 : (hasAny(k, controls.movement.leftKeys) ? -1 : 0);

  // face movement direction relative to camera yaw
  const sin = Math.sin(state.camYaw), cos = Math.cos(state.camYaw);
  const dir = new THREE.Vector3(sin * forward - cos * strafe, 0, cos * forward + sin * strafe);
  if (dir.lengthSq() > 0) dir.normalize();

  // vertical: Space rises, Ctrl descends, otherwise hover (damp toward 0)
  const down = k.has(ed.downKey);
  if (k.has(ed.upKey)) {
    state.vel.y = ed.flySpeed;
  } else if (down) {
    state.vel.y = -ed.flySpeed;
  } else {
    state.vel.y = THREE.MathUtils.damp(state.vel.y, 0, ed.hoverDamp, dt);
  }

  // horizontal: faster flight (no stamina / dodge); Shift doubles the speed
  const speed = k.has(ed.speedKey) ? ed.moveSpeed * ed.fastMultiplier : ed.moveSpeed;
  state.vel.x = dir.x * speed;
  state.vel.z = dir.z * speed;

  // facing
  if (dir.lengthSq() > 0) {
    const targetYaw = Math.atan2(dir.x, dir.z);
    state.yaw = THREE.MathUtils.damp(state.yaw, targetYaw, 10, dt);
  }

  state.pos.x += state.vel.x * dt;
  state.pos.z += state.vel.z * dt;
  state.pos.y += state.vel.y * dt;

  // clamp to map bounds and altitude range
  const half = MAP_SIZE / 2;
  state.pos.x = THREE.MathUtils.clamp(state.pos.x, -half + 2, half - 2);
  state.pos.z = THREE.MathUtils.clamp(state.pos.z, -half + 2, half - 2);
  state.pos.y = THREE.MathUtils.clamp(state.pos.y, ed.minY, ed.maxY);

  ctx.playerGroup.position.set(state.pos.x, state.pos.y - PLAYER_HEIGHT, state.pos.z);
  ctx.playerGroup.rotation.y = state.yaw;
}

export function applyPhysics(dt) {
  if (state.editorMode) { applyEditorPhysics(dt); return; }
  const k = state.keys;
  const forward = hasAny(k, controls.movement.forwardKeys) ? 1 : (hasAny(k, controls.movement.backKeys) ? -1 : 0);
  const strafe = hasAny(k, controls.movement.rightKeys) ? 1 : (hasAny(k, controls.movement.leftKeys) ? -1 : 0);
  // Sprint only when grounded and not exhausted — no stamina-using action while exhausted
  state.running = k.has(controls.movement.runKey) && state.grounded && !state.staminaExhausted;
  const speed = state.running ? RUN_SPEED : WALK_SPEED;

  // sprint time: must be sprinting (shift held + moving) for >= threshold before dodge
  const moving = (
    hasAny(k, controls.movement.forwardKeys) || hasAny(k, controls.movement.backKeys) ||
    hasAny(k, controls.movement.leftKeys) || hasAny(k, controls.movement.rightKeys)
  );
  if (state.running && moving) {
    state.sprintTime += dt;
    state.stamina = Math.max(0, state.stamina - STAMINA_SPRINT_RATE * dt);
    if (state.stamina <= 0) state.staminaExhausted = true;
  } else {
    state.sprintTime = 0;
  }

  // face movement direction relative to camera yaw
  const sin = Math.sin(state.camYaw), cos = Math.cos(state.camYaw);
  const dir = new THREE.Vector3(sin * forward - cos * strafe, 0, cos * forward + sin * strafe);
  if (dir.lengthSq() > 0) dir.normalize();

  // velocity in x/z; vertical from gravity/jump
  state.vel.x = dir.x * speed;
  state.vel.z = dir.z * speed;

  if (k.has(controls.movement.jumpKey)) {
    // Dodge: press jump while sprinting (>= threshold) — dash 2m, invincible
    if (state.grounded && state.sprintTime >= DODGE_MIN_SPRINT_TIME && !state.staminaExhausted && dir.lengthSq() > 0 && state.dodgeTimer <= 0) {
      state.stamina = Math.max(0, state.stamina - DODGE_COST);
      if (state.stamina <= 0) state.staminaExhausted = true;
      state.dodgeTimer = DODGE_DURATION;
      state.dodgeDir.copy(dir);
      addEffect('invincible', 'Invincibility', '✦', DODGE_DURATION);
      k.delete(controls.movement.jumpKey);
      // dodge: dash along current direction — overrides normal velocity for the dash window
      state.vel.x = dir.x * (DODGE_DISTANCE / DODGE_DURATION);
      state.vel.z = dir.z * (DODGE_DISTANCE / DODGE_DURATION);
      state.vel.y = 0; // no vertical impulse during a dodge
    } else if (state.grounded) {
      state.vel.y = JUMP_VELOCITY;
      state.grounded = false;
      state.keys.delete(controls.movement.jumpKey);
    } else {
      state.keys.delete(controls.movement.jumpKey); // consumed; invalid dodge (exhausted or no movement)
    }
  }
  if (state.dodgeTimer > 0) {
    state.dodgeTimer -= dt;
    // keep dash direction locked through the dash (override any normal velocity)
    state.vel.x = state.dodgeDir.x * (DODGE_DISTANCE / DODGE_DURATION);
    state.vel.z = state.dodgeDir.z * (DODGE_DISTANCE / DODGE_DURATION);
    state.vel.y = 0;
    if (state.dodgeTimer <= 0) state.dodgeTimer = 0;
  }
  state.vel.y -= GRAVITY * dt;
  state.pos.x += state.vel.x * dt;
  state.pos.z += state.vel.z * dt;
  state.pos.y += state.vel.y * dt;

  // ground collision (flat map)
  if (state.pos.y < PLAYER_HEIGHT) {
    state.pos.y = PLAYER_HEIGHT;
    state.vel.y = 0;
    state.grounded = true;
  }

  // fir/oak/rock/ore/workbench/smithy/building hitbox resolution (trees grow, box tracks growth)
  resolveCollisions();

  // map bounds (keep player inside the empty test area)
  const half = MAP_SIZE / 2;
  state.pos.x = THREE.MathUtils.clamp(state.pos.x, -half + 2, half - 2);
  state.pos.z = THREE.MathUtils.clamp(state.pos.z, -half + 2, half - 2);

  // stamina recharge (10%/s) — full regen recovers the exhausted state
  if (state.stamina < STAMINA_MAX && !(state.running && moving)) {
    state.stamina = Math.min(STAMINA_MAX, state.stamina + STAMINA_REGEN * dt);
    if (state.staminaExhausted && state.stamina >= STAMINA_MAX) state.staminaExhausted = false;
  }
  // mana regeneration (0.1% of max per second)
  state.mana = Math.min(state.maxMana, state.mana + state.maxMana * MANA_REGEN_RATE * dt);
  // effects tick
  tickEffects(dt);

  // facing: smooth turn toward move direction
  if (dir.lengthSq() > 0) {
    const targetYaw = Math.atan2(dir.x, dir.z);
    state.yaw = THREE.MathUtils.damp(state.yaw, targetYaw, 10, dt);
  }
  ctx.playerGroup.position.set(state.pos.x, state.pos.y - PLAYER_HEIGHT, state.pos.z);
  ctx.playerGroup.rotation.y = state.yaw;

  // subtle run/walk bob
  const bob = Math.abs(Math.sin(ctx.clock.elapsedTime * (state.running ? 14 : 9))) * (dir.lengthSq() > 0 ? 0.06 : 0);
  ctx.playerGroup.position.y += bob;
}
