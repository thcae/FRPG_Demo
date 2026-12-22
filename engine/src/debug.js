/* ====================================================================
   Debug hook — window.__GAME_DEBUG__
   Exposing live engine state and debug actions for console/dev use.
   Installed by main.js at boot; works even before the game starts.
   ==================================================================== */
import * as THREE from 'three';
import { state, ctx, grantPlayerXP, xpForLevel, INGAME_DAY_SECONDS, PLAYER_HEIGHT } from './state.js';
import { reset } from './player.js';
import { setWeatherOverride, clearWeatherOverride, getWeatherLabel, WEATHER_TIERS, isWeatherOverride } from './weather.js';

function posOf(group) {
  if (!group) return null;
  const p = group.position;
  return { x: p.x, y: p.y, z: p.z };
}

function enemySnapshot() {
  if (!ctx.enemy) return null;
  return {
    pos: { x: ctx.enemy.pos?.x ?? ctx.enemy.group?.position?.x ?? null, z: ctx.enemy.pos?.z ?? ctx.enemy.group?.position?.z ?? null },
    hp: ctx.enemy.hp,
    maxHp: ctx.enemy.maxHp,
    lvl: ctx.enemy.lvl,
    state: ctx.enemy.state,
    flee: ctx.enemy.flee,
  };
}

function npcSnapshot(npc) {
  return {
    pos: posOf(npc.group),
    lvl: npc.lvl,
    name: npc.name,
    type: npc.type,
  };
}

function entitySnapshot(e) {
  const group = e.group ?? e;
  const itemId = e.userData?.itemId ?? null;
  return { pos: posOf(group), name: e.name ?? itemId ?? null, type: e.type ?? itemId ?? null, id: e.id ?? null };
}

function listEditorEnemies() {
  return (ctx.editorEnemies || []).map(e => ({
    pos: posOf(e.group ?? e),
    lvl: e.lvl,
    name: e.name,
  }));
}

function buildHook() {
  const hook = {
    /* live references */
    state, ctx, THREE,

    /* ---- info ---- */
    info() {
      const daySeconds = state.ingameTime % INGAME_DAY_SECONDS;
      const engineHours = daySeconds / 3600;
      const day = Math.floor(state.ingameTime / INGAME_DAY_SECONDS) + 1;
      return {
        frame: state.frame,
        fps: state.fps,
        ingameTime: state.ingameTime,
        engineHours,
        day,
        playerLvl: state.playerLvl,
        playerXp: state.playerXp,
        xpToNext: xpForLevel(state.playerLvl),
        gold: state.gold,
        playerHp: state.playerHp,
        playerMaxHp: state.playerMaxHp,
        playerDead: state.playerDead,
        stamina: state.stamina,
        mana: state.mana,
        maxMana: state.maxMana,
        stats: { ...state.playerStats },
        lvlPoints: state.playerLvlPoints,
        weather: getWeatherLabel(),
        weatherOverride: isWeatherOverride(),
        geoMode: state.geoMode,
        brushMode: state.brushMode,
        editorMode: state.editorMode,
        lvlMode: state.lvlMode,
        debugHitboxes: state.debugHitboxes,
      };
    },

    pos() {
      return { x: state.pos.x, y: state.pos.y, z: state.pos.z };
    },

    /* ---- teleport / movement ---- */
    teleport(x = 0, y = PLAYER_HEIGHT, z = 0) {
      state.pos.set(x, y, z);
      state.vel.set(0, 0, 0);
      state.grounded = false;
      ctx.playerGroup?.position.set(x, y - PLAYER_HEIGHT, z);
      return { x, y, z };
    },

    /* ---- player stats ---- */
    setGold(n) { state.gold = n; return state.gold; },
    addGold(n) { state.gold += n; return state.gold; },
    setHp(n) { state.playerHp = Math.max(0, Math.min(state.playerMaxHp, n)); state.playerDead = state.playerHp <= 0; return state.playerHp; },
    heal() { state.playerHp = state.playerMaxHp; state.playerDead = false; return state.playerHp; },
    setStamina(n) { state.stamina = n; return state.stamina; },
    setMana(n) { state.mana = Math.min(n, state.maxMana); return state.mana; },
    grantXp(killedLvl = state.playerLvl) {
      const { gain, lvl } = grantPlayerXP(killedLvl);
      return { gain, lvl };
    },
    resetPlayer() {
      reset();
      return state.pos.clone();
    },

    /* ---- combat / enemy ---- */
    enemy: () => enemySnapshot(),
    healEnemy() {
      if (!ctx.enemy) return null;
      ctx.enemy.hp = ctx.enemy.maxHp;
      return enemySnapshot();
    },
    killEnemy() {
      if (!ctx.enemy) return null;
      ctx.enemy.hp = 0;
      return enemySnapshot(); // removed by the enemy update loop
    },

    /* ---- world / entities ---- */
    npcs() { return ctx.npcs.map(npcSnapshot); },
    chests() { return ctx.chests.map(entitySnapshot); },
    workbenches() { return ctx.workbenches.map(entitySnapshot); },
    smithyOvens() { return ctx.smithyOvens.map(entitySnapshot); },
    buildings() { return ctx.placedBuildings.map(entitySnapshot); },
    editorEnemies() { return listEditorEnemies(); },
    treeCounts() {
      return {
        firs: ctx.firTrees ? ctx.firTrees.length : 0,
        oaks: ctx.oakTrees ? ctx.oakTrees.length : 0,
        rocks: ctx.rocks ? ctx.rocks.length : 0,
        ironRocks: ctx.ironRocks ? ctx.ironRocks.length : 0,
        oreRocks: Object.values(ctx.oreRocks || {}).reduce((n, r) => n + (r ? r.length : 0), 0),
      };
    },

    /* ---- debug toggles / weather ---- */
    toggleHitboxes() {
      state.debugHitboxes = !state.debugHitboxes;
      return state.debugHitboxes;
    },
    setWeather(tier) {
      const valid = WEATHER_TIERS.includes(tier) ? tier : WEATHER_TIERS[Math.round(tier)] ?? tier;
      setWeatherOverride(valid);
      return getWeatherLabel();
    },
    clearWeatherOverride() {
      clearWeatherOverride();
      return getWeatherLabel();
    },
    setTimeOfDay(hours) {
      state.ingameTime = hours * 3600;
      return state.ingameTime;
    },
  };

  return hook;
}

export function installDebugHook() {
  window.__GAME_DEBUG__ = buildHook();
  return window.__GAME_DEBUG__;
}
