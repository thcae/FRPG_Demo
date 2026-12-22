/* ====================================================================
   Hitbox debug overlay — press F8 to show/hide every 3D hitbox in the
   world. Each instance's bounding box is drawn as a wireframe cuboid
   (bottom ring, top ring, and verticals), colored per instance type.
   The player hitbox (a cuboid matching the player size) is drawn at the
   player position. Toggled in main.js via `state.debugHitboxes`.
   ==================================================================== */
import * as THREE from 'three';
import { getBoxes, getCylinder } from './hitbox3d.js';
import { ctx, state, GROUND_Y, PLAYER_HEIGHT } from './state.js';

const PLAYER_RADIUS = 0.36;   // matches collisions.js

function boxEdges(box, color) {
  const yaw = box.yaw || 0;
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  // local footprint corners (symmetric half-extents)
  const localCorners = [
    new THREE.Vector3(-box.hx, 0, -box.hz),
    new THREE.Vector3(box.hx, 0, -box.hz),
    new THREE.Vector3(box.hx, 0, box.hz),
    new THREE.Vector3(-box.hx, 0, box.hz),
  ];
  const worldCorners = localCorners.map(p => new THREE.Vector3(
    box.cx + (p.x * cos + p.z * sin), 0, box.cz + (-p.x * sin + p.z * cos)
  ));
  const pts = [];
  // bottom ring
  for (let i = 0; i < 4; i++) {
    const a = worldCorners[i], b = worldCorners[(i + 1) % 4];
    pts.push(new THREE.Vector3(a.x, box.bottom, a.z), new THREE.Vector3(b.x, box.bottom, b.z));
  }
  // top ring
  for (let i = 0; i < 4; i++) {
    const a = worldCorners[i], b = worldCorners[(i + 1) % 4];
    pts.push(new THREE.Vector3(a.x, box.top, a.z), new THREE.Vector3(b.x, box.top, b.z));
  }
  // verticals
  for (let i = 0; i < 4; i++) {
    const a = worldCorners[i];
    pts.push(new THREE.Vector3(a.x, box.bottom, a.z), new THREE.Vector3(a.x, box.top, a.z));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 });
  return new THREE.LineSegments(geo, mat);
}

function cylinderEdges(cyl, color) {
  const pts = [];
  const segments = 24;
  const r = cyl.radius;
  const cx = cyl.cx, cz = cyl.cz;
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    const x0 = cx + Math.cos(a0) * r, z0 = cz + Math.sin(a0) * r;
    const x1 = cx + Math.cos(a1) * r, z1 = cz + Math.sin(a1) * r;
    pts.push(new THREE.Vector3(x0, cyl.bottom, z0), new THREE.Vector3(x1, cyl.bottom, z1));
    pts.push(new THREE.Vector3(x0, cyl.top, z0), new THREE.Vector3(x1, cyl.top, z1));
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    pts.push(new THREE.Vector3(x, cyl.bottom, z), new THREE.Vector3(x, cyl.top, z));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 });
  return new THREE.LineSegments(geo, mat);
}

function allInstances() {
  const out = [];
  for (const group of [ctx.firTrees, ctx.oakTrees, ctx.rocks, ctx.ironRocks]) {
    if (group) for (const inst of group.children) {
      if (inst.userData && inst.userData.box) out.push(inst);
    }
  }
  for (const key of Object.keys(ctx.oreRocks || {})) {
    const group = ctx.oreRocks[key];
    if (group) for (const inst of group.children) {
      if (inst.userData && inst.userData.box) out.push(inst);
    }
  }
  for (const inst of ctx.workbenches || []) {
    if (inst.userData && inst.userData.box) out.push(inst);
  }
  for (const inst of ctx.smithyOvens || []) {
    if (inst.userData && inst.userData.box) out.push(inst);
  }
  for (const inst of ctx.placedBuildings || []) {
    if (inst.userData && (getBoxes(inst).length || inst.userData.cyl)) out.push(inst);
  }
  for (const inst of ctx.placedModels || []) {
    if (inst.userData && (inst.userData.box || inst.userData.cyl)) out.push(inst);
  }
  for (const chest of ctx.chests || []) {
    if (chest.group && chest.group.userData.box) out.push(chest.group);
  }
  for (const npc of ctx.npcs || []) {
    if (npc.group && (npc.group.userData.box || npc.group.userData.cyl)) out.push(npc.group);
  }
  if (ctx.enemy) out.push(ctx.enemy.group);
  for (const enemy of ctx.editorEnemies || []) out.push(enemy.group);
  return out;
}

export function updateHitboxDebug() {
  if (!ctx.scene) return;
  if (ctx.hitboxDebug) {
    ctx.scene.remove(ctx.hitboxDebug);
    ctx.hitboxDebug.children.forEach((ch) => {
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) ch.material.dispose();
    });
    ctx.hitboxDebug = null;
  }
  if (!state.debugHitboxes) return;
  const group = new THREE.Group();
  group.name = 'hitbox-debug';
  group.renderOrder = 999;
  for (const inst of allInstances()) {
    const color = inst.userData && inst.userData.itemId ? 0xffa040 : 0xff5555;
    const cyl = getCylinder(inst);
    if (cyl) {
      group.add(cylinderEdges(cyl, color));
      continue;
    }
    for (const box of getBoxes(inst)) {
      const cuboid = boxEdges(box, color);
      group.add(cuboid);
    }
  }
  // player hitbox (cuboid) at the player position
  const playerCylinder = {
    yaw: 0,
    cx: state.pos.x,
    cz: state.pos.z,
    radius: PLAYER_RADIUS,
    bottom: state.pos.y - PLAYER_HEIGHT,
    top: state.pos.y,
  };
  const playerCyl = cylinderEdges(playerCylinder, 0x55ddff);
  group.add(playerCyl);
  ctx.hitboxDebug = group;
  ctx.scene.add(group);
}

/* ---- highest world-geometry top in the player's vertical column -----------
   Returns the highest 'top' of any hitbox that overlaps the player's footprint,
   or GROUND_Y if none do. Used by the Lvl mode to place the camera 50m above. */
export function highestTopAtPlayer(pos) {
  let top = GROUND_Y;
  const r = PLAYER_RADIUS;
  for (const inst of allInstances()) {
    const cyl = getCylinder(inst);
    if (cyl) {
      const dist = Math.hypot(pos.x - cyl.cx, pos.z - cyl.cz);
      if (dist <= cyl.radius + r) top = Math.max(top, cyl.top);
      continue;
    }
    for (const box of getBoxes(inst)) {
      // conservative axis-aligned check using the larger half extent
      const half = Math.max(box.hx, box.hz) + r;
      if (Math.abs(pos.x - box.cx) <= half && Math.abs(pos.z - box.cz) <= half) {
        top = Math.max(top, box.top);
      }
    }
  }
  return top;
}
