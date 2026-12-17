/* ====================================================================
   Hitbox debug overlay — press F8 to show/hide every 3D hitbox in the
   world. Each instance's bounding box is drawn as a wireframe cuboid
   (bottom ring, top ring, and verticals), colored per instance type.
   The player hitbox (a cuboid matching the player size) is drawn at the
   player position. Toggled in main.js via `state.debugHitboxes`.
   ==================================================================== */
import * as THREE from 'three';
import { getBoxes } from './hitbox3d.js';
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
    if (inst.userData && getBoxes(inst).length) out.push(inst);
  }
  for (const inst of ctx.placedModels || []) {
    if (inst.userData && inst.userData.box) out.push(inst);
  }
  for (const chest of ctx.chests || []) {
    if (chest.group && chest.group.userData.box) out.push(chest.group);
  }
  for (const npc of ctx.npcs || []) {
    if (npc.group && npc.group.userData.box) out.push(npc.group);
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
    for (const box of getBoxes(inst)) {
      const cuboid = boxEdges(box, color);
      group.add(cuboid);
    }
  }
  // player hitbox (cuboid) at the player position
  const playerBox = {
    yaw: 0,
    cx: state.pos.x,
    cz: state.pos.z,
    hx: PLAYER_RADIUS,
    hz: PLAYER_RADIUS,
    bottom: state.pos.y - PLAYER_HEIGHT,
    top: state.pos.y,
  };
  const playerCuboid = boxEdges(playerBox, 0x55ddff);
  group.add(playerCuboid);
  ctx.hitboxDebug = group;
  ctx.scene.add(group);
}
