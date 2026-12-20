/* ====================================================================
   Camera — professional 3rd-person orbit follow of the player.
   - Smoothed orbit (yaw/pitch) with critically-damped easing
   - Scroll (wheel) zoom with smooth distance easing
   - Never below the ground and never inside an obstacle hitbox
     (trees, rocks, ores, workbenches, smithy ovens, buildings): the
     camera is pulled back along the target→camera ray just before
     entering the 3D box.
   ==================================================================== */
import * as THREE from 'three';
import { getBoxes } from './hitbox3d.js';
import { ctx, state, GROUND_Y, CAMERA_HEIGHT, PLAYER_HEIGHT, MAP_SIZE } from './state.js';
import { controls } from './controls.js';
import { refreshBox } from './hitbox3d.js';

const CAM_RADIUS = 0.35;
const MIN_HEIGHT = 0.35;   // camera never goes below the ground
const MIN_SEP = 0.4;
const PLAYER_RADIUS = 0.55;   // camera clips inside the player past this distance
const LOOK_UP_PITCH = 0.05;   // pitch below this = trying to look up into the sky       // keep at least this far from the player

// Smoothed camera distance (target is state.camDist, set by the wheel).
let smoothDist = state.camDist;
let smoothYaw = state.camYaw;
let smoothPitch = state.camPitch;
let lookTarget = new THREE.Vector3(state.pos.x, state.pos.y, state.pos.z);

function eachObstacle(out) {
  const playerBottom = state.pos.y - PLAYER_HEIGHT;
  const playerTop = state.pos.y;
  const pushBox = (inst) => {
    if (!inst || inst.userData?.dead) return;
    const ud = inst.userData || {};
    if (ud.itemId === 'prop_door' && (ud.open || Math.abs(ud.swing || 0) > 0.15)) return;
    refreshBox(inst);
    const boxes = getBoxes(inst);
    for (const box of boxes) {
      // only obstacle when the box is vertically overlapping the player
      if (box.top <= playerBottom || box.bottom >= playerTop) continue;
      out.push(box);
    }
  };
  const pushGroup = (group) => {
    if (!group) return;
    for (const inst of group.children) pushBox(inst);
  };
  for (const group of [ctx.firTrees, ctx.oakTrees, ctx.rocks, ctx.ironRocks]) pushGroup(group);
  for (const key of Object.keys(ctx.oreRocks || {})) pushGroup(ctx.oreRocks[key]);
  for (const inst of ctx.workbenches || []) pushBox(inst);
  for (const inst of ctx.smithyOvens || []) pushBox(inst);
  for (const inst of ctx.placedBuildings || []) pushBox(inst);
  for (const inst of ctx.placedModels || []) pushBox(inst);
  for (const chest of ctx.chests || []) pushBox(chest.group);
  for (const npc of ctx.npcs || []) pushBox(npc.group);
  if (ctx.enemy) pushBox(ctx.enemy.group);
  for (const enemy of ctx.editorEnemies || []) pushBox(enemy.group);
  return out;
}

// Earliest T in [0,1] along the segment target→desired where the camera
// enters an obstacle box (or 1 if clear). Samples the ray; the box is
// expanded by CAM_RADIUS along the local footprint axes.
function firstObstacleT(target, desired, obstacles) {
  const d = new THREE.Vector3().subVectors(desired, target);
  const len = d.length();
  if (len < 1e-5) return 1;
  let t = 1;
  const steps = 24;
  const a = d.y * d.y;
  for (const o of obstacles) {
    const cos = Math.cos(o.yaw), sin = Math.sin(o.yaw);
    const hx = o.hx + CAM_RADIUS;
    const hz = o.hz + CAM_RADIUS;
    for (let i = 0; i <= steps; i++) {
      const tt = i / steps;
      const px = target.x + d.x * tt;
      const py = target.y + d.y * tt;
      const pz = target.z + d.z * tt;
      if (py <= GROUND_Y - 1) continue;
      if (py > o.bottom && py < o.top) {
        const dx = px - o.cx;
        const dz = pz - o.cz;
        const lx = cos * dx - sin * dz;
        const lz = sin * dx + cos * dz;
        if (Math.abs(lx) < hx && Math.abs(lz) < hz) {
          if (tt < t) t = Math.max(0.04, tt - 0.04);
          break;
        }
      }
    }
  }
  return t;
}

export function updateCamera(dt) {
  // Ease the orbit toward the user-driven values (critically damped feel)
  const damp = k => 1 - Math.exp(-k * dt);
  smoothDist += (state.camDist - smoothDist) * damp(controls.camera.zoomDamp);
  smoothYaw += (state.camYaw - smoothYaw) * damp(controls.camera.followDamp);
  smoothPitch += (state.camPitch - smoothPitch) * damp(controls.camera.followDamp);

  const target = new THREE.Vector3(state.pos.x, state.pos.y - PLAYER_HEIGHT + CAMERA_HEIGHT, state.pos.z);
  const d = smoothDist;
  const cp = Math.cos(smoothPitch), sp = Math.sin(smoothPitch);
  const off = new THREE.Vector3(
    -Math.sin(smoothYaw) * cp * d,
    sp * d,
    -Math.cos(smoothYaw) * cp * d
  );
  const desired = target.clone().add(off);

  // Never below the ground (keep full horizontal distance so zoom stays visible)
  const groundBlocked = desired.y < GROUND_Y + MIN_HEIGHT;
  if (groundBlocked) {
    // Looking up while blocked by the ground: zoom closer to the player so
    // the camera stays just above the ground and can see the sky.
    const lookUp = smoothPitch < LOOK_UP_PITCH;
    if (lookUp) {
      const dShort = Math.max(1.4, d * 0.4);
      desired.copy(target).add(new THREE.Vector3(
        -Math.sin(smoothYaw) * cp * dShort,
        sp * dShort,
        -Math.cos(smoothYaw) * cp * dShort
      ));
    } else {
      desired.set(
        target.x - Math.sin(smoothYaw) * d,
        GROUND_Y + MIN_HEIGHT,
        target.z - Math.cos(smoothYaw) * d
      );
    }
  }

  // Never inside an obstacle: pull back along the ray just before entry
  const obstacles = eachObstacle([]);
  if (obstacles.length) {
    const offset = new THREE.Vector3().subVectors(desired, target);
    const t = firstObstacleT(target, desired, obstacles);
    desired.copy(target).add(offset.multiplyScalar(t));
  }

  // Final ground clamp
  desired.y = Math.max(desired.y, GROUND_Y + MIN_HEIGHT);

  // Smoothed look target (chest height)
  const lookGoal = new THREE.Vector3(state.pos.x, state.pos.y - 0.35, state.pos.z);
  lookTarget.lerp(lookGoal, damp(controls.camera.lookDamp));

  // Smooth follow
  ctx.camera.position.lerp(desired, damp(controls.camera.followDamp));

  // If the camera ever got inside the player, make the player invisible
  if (ctx.playerGroup) {
    const head = new THREE.Vector3(state.pos.x, state.pos.y - PLAYER_HEIGHT + PLAYER_HEIGHT * 0.5, state.pos.z);
    const distToPlayer = ctx.camera.position.distanceTo(head);
    ctx.playerGroup.visible = distToPlayer >= PLAYER_RADIUS;
  }

  ctx.camera.lookAt(lookTarget);
  if (state.cameraFov !== ctx.camera.fov) ctx.camera.fov = state.cameraFov, ctx.camera.updateProjectionMatrix();
}

/* ---- Geometry preview (📐) — three orthographic viewports -------------
   Per-view tint: gold (front), cool blue (side), green (top).
   Each view is a full-height strip rendered with setScissor/setViewport.
   Sky/fog are frozen (not advanced) during geo mode.
   ------------------------------------------------------------------------ */

export const GEO_VIEWS = [
  { view: 'front', tint: '#f3d98c', label: 'Front' },
  { view: 'side',  tint: '#6ea8d6', label: 'Side' },
  { view: 'top',   tint: '#7fc47f', label: 'Top' },
];

let geoCameras = null;

function ensureGeoCameras() {
  if (geoCameras) return geoCameras;
  geoCameras = GEO_VIEWS.map(() => {
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2500);
    cam.frustumCulled = false;
    return cam;
  });
  return geoCameras;
}

// views: array of { view, tint, zoom, hideLabel, pan: {x, y} }
// zoom: >1 zooms in (smaller frustum).
const HALF = MAP_SIZE / 2;

export function updateGeoCameras(views, renderer) {
  const cams = ensureGeoCameras();
  const w = renderer.domElement.width / renderer.getPixelRatio();
  const h = renderer.domElement.height / renderer.getPixelRatio();
  // window.innerWidth/innerHeight is the CSS size; use that for aspect
  const innerW = window.innerWidth;
  const innerH = window.innerHeight;
  const colW = innerW / 3;
  const colH = innerH;
  const aspect = colW / colH;
  for (let i = 0; i < 3; i++) {
    const v = views[i] || GEO_VIEWS[i];
    const cam = cams[i];
    const zoom = v.zoom && v.zoom > 0 ? v.zoom : 1;
    const halfW = (HALF * 1.1) / zoom;
    const halfH = halfW / aspect;
    const pan = v.pan || { x: 0, y: 0 };
    if (v.view === 'front') {
      // camera in front (+Z), looking at map center along -Z
      cam.position.set(pan.x, pan.y, HALF * 3);
      cam.up.set(0, 1, 0);
      cam.lookAt(pan.x, pan.y, 0);
    } else if (v.view === 'side') {
      // camera in side (+X), looking at map center along -X
      cam.position.set(HALF * 3, pan.y, pan.x);
      cam.up.set(0, 1, 0);
      cam.lookAt(0, pan.y, pan.x);
    } else {
      // top: looking straight down, camera at +Y
      cam.position.set(pan.x, HALF * 3, pan.y);
      cam.up.set(0, 0, -1);
      cam.lookAt(pan.x, 0, pan.y);
    }
    cam.left = -halfW; cam.right = halfW; cam.top = halfH; cam.bottom = -halfH;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }
  return cams;
}

// Collect all sky meshes so they can be hidden during wireframe passes.
export function collectSkyMeshes(sky) {
  const list = [];
  if (!sky) return list;
  for (const key of ['dome', 'nightDome', 'dayDome', 'sunMesh', 'glow', 'moonMesh', 'moonGlow', 'sunShaft', 'moonShaft']) {
    if (sky[key]) list.push(sky[key]);
  }
  for (const shaft of (sky.eyeShafts || [])) if (shaft) list.push(shaft);
  for (const eye of (sky.eyes || [])) {
    if (eye.mesh) list.push(eye.mesh);
    if (eye.glow) list.push(eye.glow);
  }
  if (sky.shootingStars && sky.shootingStars.points) list.push(sky.shootingStars.points);
  return list;
}
