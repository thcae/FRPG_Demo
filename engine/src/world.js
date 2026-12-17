/* ====================================================================
   World — procedural placeholder hero, flat terrain, and GLB loading.
   ==================================================================== */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/GLTFLoader.js';
import { ctx, MAP_SIZE, GROUND_Y, PLAYER_HEIGHT } from './state.js';

/* ---- procedural placeholder hero (fallback) ---- */
export function buildProceduralHero() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x3b2f5a, roughness: 0.7, metalness: 0.2 });
  const matA = new THREE.MeshStandardMaterial({ color: 0xcfa14f, roughness: 0.4, metalness: 0.6 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.8, 6, 12), mat);
  body.position.y = 0.85;
  body.castShadow = true;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), matA);
  head.position.y = 1.6;
  head.castShadow = true;
  const sword = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.05, 0.06), matA);
  sword.position.set(0.42, 0.85, 0);
  sword.rotation.z = -0.4;
  sword.castShadow = true;
  g.add(body, head, sword);
  return g;
}

/* ---- flat empty terrain ---- */
export function createTerrain() {
  // one-time canvas texture, repeated
  const size = 64;
  const canvas2 = document.createElement('canvas');
  canvas2.width = canvas2.height = size;
  const ctx2 = canvas2.getContext('2d');
  ctx2.fillStyle = '#2a2133';
  ctx2.fillRect(0, 0, size, size);
  ctx2.fillStyle = '#312641';
  ctx2.fillRect(0, 0, 32, 32);
  ctx2.fillRect(32, 32, 32, 32);
  const tex = new THREE.CanvasTexture(canvas2);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(120, 120);
  tex.colorSpace = THREE.SRGBColorSpace;

  const geo = new THREE.PlaneGeometry(MAP_SIZE, MAP_SIZE, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.position.y = GROUND_Y;
  return mesh;
}

/* ---- Blender GLB loading ---- */
export async function loadGLB(url, targetHeight) {
  try {
    const loader = new GLTFLoader();
    const gltf = await new Promise((res, rej) => loader.load(url, res, undefined, rej));
    const model = gltf.scene;
    model.traverse(o => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
    });
    const box = new THREE.Box3().setFromObject(model);
    const height = box.max.y - box.min.y;
    const scale = height > 0.001 ? targetHeight / height : 1;
    model.scale.setScalar(scale);
    const box2 = new THREE.Box3().setFromObject(model);
    model.position.y = -box2.min.y;
    // glTF models exported from Blender face -Z in three.js (front at z<0);
    // rotate 180deg so the model's front matches the engine's +Z facing convention.
    model.rotation.y = Math.PI;
    return model;
  } catch (err) {
    console.warn('[engine] GLB load failed: ', url, err);
    return null;
  }
}

/* ---- player model: load Blender GLB, swap in fallback if it fails ---- */
export async function loadPlayerModel() {
  const model = await loadGLB('./models/fantasy_base_male.glb', PLAYER_HEIGHT);
  if (model) {
    ctx.playerModel = model;
    ctx.playerGroup.remove(ctx.playerMesh);
    ctx.playerGroup.add(model);
    ctx.glTFInfo = './models/fantasy_base_male.glb';
    console.log('[engine] GLTF loaded: ', ctx.glTFInfo);
    return true;
  }
  return false;
}
