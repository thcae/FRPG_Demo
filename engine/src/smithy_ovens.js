/* ====================================================================
   Smithy oven — low-poly smithy oven (Blender GLB), placed in the map.
   Loaded once and placed at SMITHY_OVEN_DEFS.
   ==================================================================== */
import * as THREE from 'three';
import { ctx } from './state.js';
import { loadGLB } from './world.js';
import { setBox } from './hitbox3d.js';
import { attachOvenLabel } from './labels.js';

/* ---- smithy oven definitions come from the loaded map ---- */

export const SMITHY_OVEN_HEIGHT = 2.2;

// Place the smithy ovens from the loaded map in the scene.
export async function loadSmithyOvens(map) {
  const defs = map.smithyOvens || [];
  const mesh = await loadGLB('./models/smithy_oven.glb', SMITHY_OVEN_HEIGHT);

  for (const def of defs) {
    const inst = mesh ? mesh.clone(true) : buildFallbackSmithyOven();
    inst.position.set(def.x, 0, def.z);
    inst.rotation.y = def.yaw;
    inst.scale.setScalar(def.scale);
    setBox(inst);
    inst.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    ctx.scene.add(inst);
    ctx.smithyOvens = ctx.smithyOvens || [];
    ctx.smithyOvens.push(inst);
    attachOvenLabel(inst);
  }

  window.__smithyOvens = ctx.smithyOvens;
  console.log('[engine] smithy ovens loaded:', defs.length, 'in one group');
}

// simple low-poly fallback smithy oven (only if the GLB failed to load)
function buildFallbackSmithyOven() {
  const g = new THREE.Group();
  const stone = new THREE.MeshStandardMaterial({ color: 0x7a6d63, roughness: 0.85, metalness: 0.0 });
  const stoneDark = new THREE.MeshStandardMaterial({ color: 0x4a4139, roughness: 0.9, metalness: 0.0 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x3a3a3f, roughness: 0.45, metalness: 0.85 });
  const fire = new THREE.MeshStandardMaterial({ color: 0xf2761f, emissive: 0xf2761f, emissiveIntensity: 0.6 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.22, 1.0), stoneDark);
  base.position.y = 0.11;
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.15, 0.85), stone);
  body.position.y = 0.65;
  const opening = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.62, 0.12), iron);
  opening.position.set(0, 0.55, 0.47);
  const hearth = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.40, 0.10), fire);
  hearth.position.set(0, 0.38, 0.50);
  const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.85, 7), stoneDark);
  chimney.position.set(0.42, 1.55, -0.28);
  g.add(base, body, opening, hearth, chimney);
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
