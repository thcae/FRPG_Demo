/* ====================================================================
   3D hitboxes — one box per world instance, conforming to the model's
   actual bounding box (full footprint + height), scaled with the
   instance and rotated by its yaw.
   Each instance stores userData.box = { cx, cz, yaw, hx, hz, bottom, top }
   in world space (cx/cz = rotated footprint centre, hx/hz = half extents
   along the local x/z axes, bottom/top = world vertical range).
   The player is a square (2*PLAYER_RADIUS wide, PLAYER_HEIGHT tall)
   centred on the player's position; feet at pos.y - PLAYER_HEIGHT.
   ==================================================================== */
import * as THREE from 'three';

const tmpSize = new THREE.Vector3();

// Compute the world-space box DIRECTLY from the instance (its transform
// already applied). Axis-aligned in world space, conservative for rotated models.
export function worldBoxOf(inst) {
  if (!inst) return null;
  const box = new THREE.Box3().setFromObject(inst);
  if (box.isEmpty()) return null;
  return {
    yaw: 0,   // axis-aligned world box (conservative for rotated models)
    cx: (box.min.x + box.max.x) / 2,
    cz: (box.min.z + box.max.z) / 2,
    hx: Math.max((box.max.x - box.min.x) / 2, 0.05),
    hz: Math.max((box.max.z - box.min.z) / 2, 0.05),
    bottom: box.min.y,
    top: box.max.y,
  };
}

// Compute the world-space box for an instance given its dims and transform.
export function worldBoxFor(dims, inst) {
  const s = inst.scale.x;                 // uniform scale
  const yaw = inst.rotation.y || 0;
  const lx = dims.cx * s, lz = dims.cz * s;
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  // three.js Y rotation: x' = c*x + s*z ; z' = -s*x + c*z
  const worldCx = inst.position.x + lx * cos + lz * sin;
  const worldCz = inst.position.z - lx * sin + lz * cos;
  const bottom = inst.position.y + dims.bottomLocal * s;
  const top = bottom + dims.height * s;
  return {
    yaw,
    cx: worldCx,
    cz: worldCz,
    hx: dims.hx * s,
    hz: dims.hz * s,
    bottom,
    top,
  };
}

// Build and store the 3D box on an instance.
// dims: local dims (see above). If dims is undefined, compute the box directly
// from the instance (axis-aligned world bbox).
export function setBox(inst, dims, scale) {
  if (dims) {
    inst.userData.box = worldBoxFor(dims, inst);
    inst.userData.dims = dims;
  } else {
    inst.userData.box = worldBoxOf(inst);
    inst.userData.dims = null;
  }
}

// Recompute world box after a scale change (trees grow) or multi-box.
export function refreshBox(inst) {
  const ud = inst.userData || {};
  if (Array.isArray(ud.boxes)) {
    refreshBoxes(inst);
    return;
  }
  if (ud.cyl) {
    const radius = ud.cyl.radius;
    inst.userData.cyl = torsoCylinderOf(inst, radius);
    return;
  }
  const dims = inst.userData && inst.userData.dims;
  if (dims) {
    inst.userData.box = worldBoxFor(dims, inst);
  } else {
    inst.userData.box = worldBoxOf(inst);
  }
}

// Vertical overlap between a 3D box and the player.
export function verticallyOverlaps(box, playerBottom, playerTop) {
  return box.top > playerBottom && box.bottom < playerTop;
}

// Push the player (state.pos, feet at pos.y - PLAYER_HEIGHT) out of a 3D box.
// The player is treated as a square with half extent `r` in world space;
// the instance box is expanded by `r` along the local x/z axes.
export function pushBox(box, pos, r) {
  if (!box) return;
  const cos = Math.cos(box.yaw), sin = Math.sin(box.yaw);
  const dx = pos.x - box.cx;
  const dz = pos.z - box.cz;
  // world → local (rotate by -yaw)
  const lx = cos * dx - sin * dz;
  const lz = sin * dx + cos * dz;
  if (Math.abs(lx) >= box.hx + r || Math.abs(lz) >= box.hz + r) return;
  const exitX = (box.hx + r) - Math.abs(lx);
  const exitZ = (box.hz + r) - Math.abs(lz);
  let push = 0, dirX = 0, dirZ = 0;
  if (exitX < exitZ) {
    push = exitX;
    const dir = lx >= 0 ? 1 : -1;
    dirX = dir; dirZ = 0;
  } else {
    push = exitZ;
    const dir = lz >= 0 ? 1 : -1;
    dirX = 0; dirZ = dir;
  }
  // local dir → world (rotate by +yaw): x' = c*x + s*z ; z' = -s*x + c*z
  const wx = cos * dirX + sin * dirZ;
  const wz = -sin * dirX + cos * dirZ;
  pos.x += wx * push;
  pos.z += wz * push;
}

/* Return all world boxes for an instance (multi-box or single-box). */
export function getBoxes(inst) {
  const ud = inst && inst.userData;
  if (!ud) return [];
  if (Array.isArray(ud.boxes)) return ud.boxes;
  if (ud.box) return [ud.box];
  return [];
}

/* Build and store multiple world boxes for an instance (e.g. Door Wall). */
export function setBoxMulti(inst, defs) {
  const s = inst.scale.x;
  const yaw = inst.rotation.y || 0;
  const boxes = defs.map((d) => {
    return worldBoxFor({ ...d, cx: d.cx, cz: d.cz != null ? d.cz : 0 }, inst);
  });
  inst.userData.boxes = boxes;
  inst.userData.boxDims = defs.map((d) => ({ cx: d.cx, cz: d.cz || 0, hx: d.hx, hz: d.hz, bottomLocal: d.bottomLocal, height: d.height }));
  inst.userData.dims = null;
  inst.userData.box = boxes[0];
}

/* Recompute boxes for a multi-box instance. */
export function refreshBoxes(inst) {
  const ud = inst && inst.userData;
  if (!ud || !Array.isArray(ud.boxes)) return;
  const defs = Array.isArray(ud.boxDims) ? ud.boxDims : null;
  if (!defs) return;
  ud.boxes = defs.map((d) => worldBoxFor(d, inst));
  ud.box = ud.boxes[0];
}

/* ------------------------------------------------------------------
   Torso cylinder for the male/female base models (and NPC figures).
   A slender cylinder around the torso that ignores the arms — the
   arms stick out sideways of the body, so a small radius keeps the
   hitbox clear of them.
   dims: { radius, bottomLocal, height } (local, scaled by inst).
   The world cylinder is axis-aligned in x/z (yaw-independent).
   ------------------------------------------------------------------ */

// Build and store the torso cylinder on an instance.
// Radius default is 0.28 (torso ~0.5 wide, arms ignored).
export function torsoCylinderOf(inst, radius = 0.28) {
  if (!inst) return null;
  const box = new THREE.Box3().setFromObject(inst);
  if (box.isEmpty()) return null;
  const yaw = inst.rotation.y || 0;
  return {
    yaw,
    cx: (box.min.x + box.max.x) / 2,
    cz: (box.min.z + box.max.z) / 2,
    radius,
    bottom: box.min.y,
    top: box.max.y,
  };
}

export function setTorsoCylinder(inst, radius = 0.28) {
  if (!inst) return null;
  const cyl = torsoCylinderOf(inst, radius);
  if (!cyl) return null;
  inst.userData.cyl = cyl;
  inst.userData.box = null;
  inst.userData.dims = null;
  return cyl;
}

// Return the world cylinder stored on an instance, or null.
export function getCylinder(inst) {
  const ud = inst && inst.userData;
  return ud && ud.cyl ? ud.cyl : null;
}

// Push the player (feet/head) out of a torso cylinder (horizontal only).
export function pushCylinder(cyl, pos, r) {
  if (!cyl) return;
  const dx = pos.x - cyl.cx;
  const dz = pos.z - cyl.cz;
  const dist = Math.hypot(dx, dz);
  const min = cyl.radius + r;
  if (dist >= min) return;
  const push = min - dist;
  const nx = dist > 0.0001 ? dx / dist : 0;
  const nz = dist > 0.0001 ? dz / dist : 1;
  pos.x += nx * push;
  pos.z += nz * push;
}
