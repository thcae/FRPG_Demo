/* ====================================================================
   Doors — Prop_Door_Wood instances that open/close by hinge rotation.
   Each door is a pivot group at the doorway location: the panel geometry
   is shifted so the hinge sits at the panel's left edge (local x=0), and
   the panel swings open by rotating the pivot around its vertical axis.
   A closed door blocks the player via a 3D box hitbox; an open door
   has none.
   =================================================================== */
import * as THREE from 'three';
import { ctx } from './state.js';
import { setBox } from './hitbox3d.js';

export const DOOR_OPEN_ANGLE = -1.9; // ~109 degrees
const DOOR_HITBOX = 1.1;
const DOOR_SPEED = 6.0;

/* Build a door instance from a tileset source entry and register it. */
export function makeDoorInstance(entry, x, y, z, yaw = 0) {
  const w = entry && entry.width ? entry.width : 1.6;
  const source = entry.object;
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);
  pivot.rotation.y = yaw || 0;

  const child = source.clone(true);
  child.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  // Shift the panel geometry so the hinge (left edge) sits at child origin:
  // span [0, w] relative to the hinge. The child origin is then offset by
  // -w/2 from the pivot (the doorway center), so the panel is centered on
  // the doorway and swings around its left edge.
  child.traverse((o) => {
    if (o.isMesh && o.geometry) {
      o.geometry = o.geometry.clone();
      o.geometry.translate(w / 2, 0, 0);
    }
  });
  child.position.x = -w / 2;
  pivot.add(child);

  const dims = { hx: w / 2, hz: (entry.depth ? entry.depth / 2 : 0.22), height: entry.height || 2.2, cx: 0, cz: 0, bottomLocal: 0 };
  pivot.userData = {
    itemId: 'prop_door',
    kind: 'building',
    height: entry.height || 2.2,
    top: entry.height || 2.2,
    open: false,
    swing: 0,
    width: w,
    dims,
  };
  setBox(pivot, dims, 1);

  ctx.scene.add(pivot);
  ctx.placedBuildings = ctx.placedBuildings || [];
  ctx.placedBuildings.push(pivot);
  return pivot;
}

/* Toggle a door open/closed. */
export function toggleDoor(door) {
  if (!door) return false;
  door.userData.open = !door.userData.open;
  door.userData.box = door.userData.open ? null : door.userData.box;
  return door.userData.open;
}

/* Animate all doors toward their target angle and maintain hitboxes. */
export function updateDoors(dt) {
  for (const door of ctx.placedBuildings || []) {
    if (!door.userData || door.userData.itemId !== 'prop_door') continue;
    const target = door.userData.open ? DOOR_OPEN_ANGLE : 0;
    const speed = DOOR_SPEED * dt;
    let swing = door.userData.swing;
    if (swing > target) swing = Math.max(swing - speed, target);
    else if (swing < target) swing = Math.min(swing + speed, target);
    door.userData.swing = swing;
    // rotate the child panel around the hinge (child origin == hinge)
    const child = door.children[0];
    if (child) child.rotation.y = swing;
    if (door.userData.open || Math.abs(swing) > 0.15) door.userData.box = null;
    else if (!door.userData.box && door.userData.dims) setBox(door, door.userData.dims, 1);
  }
}

export function isDoorInstance(inst) {
  return !!(inst && inst.userData && inst.userData.itemId === 'prop_door');
}
