/* ====================================================================
   Collisions — 3D hitbox resolution for firs, oaks, rocks, ore rocks,
   workbenches, smithy ovens and placed buildings (walls, roofs, etc.).
   Each instance stores a 3D box in userData.box (see hitbox3d.js).
   The player is pushed out horizontally when the box's vertical range overlaps
   the player, and stands on the top of a box when descending onto it.
   ==================================================================== */
import { ctx, state, PLAYER_HEIGHT } from './state.js';
import { verticallyOverlaps, pushBox, refreshBox, getBoxes, getCylinder, pushCylinder } from './hitbox3d.js';


export const PLAYER_RADIUS = 0.36;

function eachInstance(out) {
  for (const group of [ctx.firTrees, ctx.oakTrees, ctx.rocks, ctx.ironRocks]) {
    if (group) for (const inst of group.children) out.push(inst);
  }
  for (const key of Object.keys(ctx.oreRocks)) {
    const group = ctx.oreRocks[key];
    if (group) for (const inst of group.children) out.push(inst);
  }
  if (ctx.workbenches) for (const inst of ctx.workbenches) out.push(inst);
  if (ctx.smithyOvens) for (const inst of ctx.smithyOvens) out.push(inst);
  if (ctx.placedBuildings) for (const inst of ctx.placedBuildings) {
    if (inst.userData && getBoxes(inst).length) out.push(inst);
  }
  if (ctx.placedModels) for (const inst of ctx.placedModels) out.push(inst);
  if (ctx.chests) for (const chest of ctx.chests) out.push(chest.group);
  if (ctx.npcs) for (const npc of ctx.npcs) out.push(npc.group);
  if (ctx.enemy) out.push(ctx.enemy.group);
  if (ctx.editorEnemies) for (const enemy of ctx.editorEnemies) out.push(enemy.group);
  if (ctx.placedGeometry) for (const inst of ctx.placedGeometry) out.push(inst);
  return out;
}

// Push the player (state.pos) out of every 3D instance box.
export function resolveCollisions() {
  const instances = [];
  eachInstance(instances);
  const r = PLAYER_RADIUS;
  for (const inst of instances) {
    if (!inst) continue;
    const ud = inst.userData || {};
    // open/swinging doors have no box
    if (ud.itemId === 'prop_door' && (ud.open || Math.abs(ud.swing || 0) > 0.15)) continue;
    // moving instances: refresh their 3D box each frame (they move)
    if (ud.itemId !== 'geo') refreshBox(inst);
    // torso cylinder (man/woman models, NPC figures) — ignore arms
    const cyl = getCylinder(inst);
    if (cyl) {
      const feet = state.pos.y - PLAYER_HEIGHT;
      const head = state.pos.y;
      if (!verticallyOverlaps(cyl, feet, head)) continue;
      pushCylinder(cyl, state.pos, r);
      continue;
    }
    const boxes = getBoxes(inst);
    const isFloor = ud.itemId === 'tile_floor';
    for (const box of boxes) {
      const feet = state.pos.y - PLAYER_HEIGHT;
      const head = state.pos.y;
      // horizontal footprint overlap with the box
      const cos = Math.cos(box.yaw), sin = Math.sin(box.yaw);
      const dx = state.pos.x - box.cx, dz = state.pos.z - box.cz;
      // world → local (rotate by -yaw)
      const lx = cos * dx - sin * dz;
      const lz = sin * dx + cos * dz;
      if (Math.abs(lx) >= box.hx + r || Math.abs(lz) >= box.hz + r) continue;
      // No vertical clamp: every box is resolved as a solid side collision —
      // the player walks against it and gets pushed out horizontally.
      // floors: if the player's hitbox is inside the floor box, put him on top
      if (isFloor && verticallyOverlaps(box, feet, head)) {
        state.pos.y = box.top + PLAYER_HEIGHT;
        state.vel.y = 0;
        state.grounded = true;
        continue;
      }
      // standing on top: descending and feet just at/above the box top
      if (state.vel.y < 0 && feet <= box.top + 0.02 && feet >= box.top - 0.4 && head > box.top) {
        state.pos.y = box.top + PLAYER_HEIGHT;
        state.vel.y = 0;
        state.grounded = true;
        continue;
      }
      if (!verticallyOverlaps(box, feet, head)) continue;
      if (!isFloor) pushBox(box, state.pos, r);
    }
  }
}
