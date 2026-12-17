/* ====================================================================
    Stats — shared default stat block for the player, NPCs and enemies.

    All entities start with these stats at level 1. On level-up they gain
    1 level point (`lvlPoints`) which can later be spent to raise stats.
    To add more stats, add them to DEFAULT_STATS and adjust `createStats()`.
    ==================================================================== */

/* ---- default stat list (single source of truth — extend this to add stats) ---- */
export const DEFAULT_STATS = {
  strength: 1,
  agility: 1,
  intelligence: 1,
  endurance: 1,
};

/* Create a fresh copy of the default stats (all start at 1). */
export function createStats() {
  return { ...DEFAULT_STATS };
}

/* Unallocated level points for an entity at `lvl` (1 point per level above 1).
   Fully-leveled entities (e.g. player after level-ups) collect these via
   `addLvlPoint` instead of being pre-filled. */
export function lvlPointsFor(lvl) {
  return Math.max(0, (lvl || 1) - 1);
}

/* Award 1 level point (used during player level-ups; also available for other entities). */
export function addLvlPoint(entity) {
  entity.lvlPoints = (entity.lvlPoints || 0) + 1;
  return entity.lvlPoints;
}

/* ---- gather speed: strength scales pickaxe / axe gather speed ----
 * Each strength point adds 25% faster gathering (duration divided by this factor).
 * Pass the entity's stats (e.g. player stats or an NPC's stats); defaults to 1. */
export function gatherSpeedFactor(stats) {
  const strength = stats?.strength ?? 1;
  return 1 + strength * 0.25;
}
