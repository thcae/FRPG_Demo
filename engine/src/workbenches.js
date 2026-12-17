/* ====================================================================
   Workbench — low-poly workbench (Blender GLB), placed in the map.
   Loaded once and placed at WORKBENCH_DEFS.
   ==================================================================== */
import * as THREE from 'three';
import { ctx } from './state.js';
import { loadGLB } from './world.js';
import { setBox } from './hitbox3d.js';

/* ---- workbench definitions come from the loaded map ---- */

export const WORKBENCH_HEIGHT = 1.4;

// Place the workbenches from the loaded map in the scene.
export async function loadWorkbenches(map) {
  const defs = map.workbenches || [];
  const mesh = await loadGLB('./models/workbench.glb', WORKBENCH_HEIGHT);

  for (const def of defs) {
    const inst = mesh ? mesh.clone(true) : buildFallbackWorkbench();
    inst.position.set(def.x, 0, def.z);
    inst.rotation.y = def.yaw;
    inst.scale.setScalar(def.scale);
    setBox(inst);
    inst.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    ctx.scene.add(inst);
    ctx.workbenches = ctx.workbenches || [];
    ctx.workbenches.push(inst);
  }

  window.__workbenches = ctx.workbenches;
  console.log('[engine] workbenches loaded:', defs.length, 'in one group');
}

// simple low-poly fallback workbench (only if the GLB failed to load)
function buildFallbackWorkbench() {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x5a3c22, roughness: 0.8, metalness: 0.0 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x6b6d72, roughness: 0.4, metalness: 0.85 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.10, 0.9), wood);
  top.position.y = 0.85;
  top.castShadow = true;
  const legMat = new THREE.MeshStandardMaterial({ color: 0x3d2a17, roughness: 0.85, metalness: 0 });
  for (const x of [-0.6, 0.6]) for (const z of [-0.32, 0.32]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.8, 6), legMat);
    leg.position.set(x, 0.38, z);
    leg.castShadow = true;
    g.add(leg);
  }
  const anvil = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.22, 0.30), steel);
  anvil.position.set(0.35, 1.02, -0.05);
  anvil.castShadow = true;
  g.add(top, anvil);
  return g;
}
