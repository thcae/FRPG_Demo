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
  // texture: dirt PNG (repeat-wrapped) — fallback to a canvas checkerboard if the load fails
  const geo = new THREE.PlaneGeometry(MAP_SIZE, MAP_SIZE, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, color: 0x2a2133 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.position.y = GROUND_Y;

  new Promise((res, rej) => {
    const loader = new THREE.TextureLoader();
    loader.load('./textures/dirt.png', res, undefined, rej);
  }).then((tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(120, 120);
    tex.generateMipmaps = true;
    const maxAniso = ctx.renderer && ctx.renderer.capabilities ? ctx.renderer.capabilities.getMaxAnisotropy() : 1;
    tex.anisotropy = maxAniso;
    mat.map = tex;
    mat.color.set(0xffffff);
    mat.needsUpdate = true;
  }).catch((err) => {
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
    mat.map = tex;
    mat.color.set(0xffffff);
    mat.needsUpdate = true;
    console.warn('[engine] dirt ground texture failed:', err);
  });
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

/* ---- stem (trunk/branch/root) bark texture ---- */
export async function applyStemBarkTexture(model, textureUrl, tileSize = 1.0, materialPattern = /bark/i) {
  try {
    const texture = await new Promise((res, rej) => {
      const loader = new THREE.TextureLoader();
      loader.load(textureUrl, res, undefined, rej);
    });
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.generateMipmaps = true;
    const maxAniso = ctx.renderer && ctx.renderer.capabilities ? ctx.renderer.capabilities.getMaxAnisotropy() : 1;
    texture.anisotropy = maxAniso;

    const triplanar = (mat) => {
      // world-space triplanar tiling: blend 3 axis samples by world-normal weight —
      // works on any orientation (sideways branches, roots) without breaking.
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uTileSize = { value: tileSize };
        shader.vertexShader = 'varying vec3 vTriPlanarWorldPos;\nvarying vec3 vTriPlanarWorldNormal;\n' + shader.vertexShader.replace(
          '#include <project_vertex>',
          '#include <project_vertex>\n  vTriPlanarWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n  vTriPlanarWorldNormal = normalize(mat3(modelMatrix) * objectNormal);'
        );
        shader.fragmentShader = 'varying vec3 vTriPlanarWorldPos;\nvarying vec3 vTriPlanarWorldNormal;\nuniform float uTileSize;\n' + shader.fragmentShader.replace(
          '#include <map_fragment>',
          `
          vec3 n3 = normalize(vTriPlanarWorldNormal);
          float sumN = abs(n3.x) + abs(n3.y) + abs(n3.z);
          if (sumN < 0.001) sumN = 1.0;
          vec3 sampleX = textureLod(map, fract(vec2(vTriPlanarWorldPos.z / uTileSize, vTriPlanarWorldPos.y / uTileSize)), 0.0).rgb;
          vec3 sampleY = textureLod(map, fract(vec2(vTriPlanarWorldPos.x / uTileSize, vTriPlanarWorldPos.z / uTileSize)), 0.0).rgb;
          vec3 sampleZ = textureLod(map, fract(vec2(vTriPlanarWorldPos.x / uTileSize, vTriPlanarWorldPos.y / uTileSize)), 0.0).rgb;
          diffuseColor.rgb *= sampleX * (abs(n3.x) / sumN) + sampleY * (abs(n3.y) / sumN) + sampleZ * (abs(n3.z) / sumN);
          `
        );
      };
      mat.needsUpdate = true;
    };

    model.traverse(o => {
      if (!o.isMesh) return;
      if (!o.material || !materialPattern.test((o.material.name || ''))) return;
      o.material.map = texture;
      o.material.color.set(0xffffff);
      triplanar(o.material);
    });
    return true;
  } catch (err) {
    console.warn('[engine] stem bark texture failed:', textureUrl, err);
    return false;
  }
}

/* ---- leaf (foliage) colors ---- */
export function applyLeafColors(model, palette) {
  model.traverse(o => {
    if (!o.isMesh) return;
    if (!o.material || !palette[o.material.name]) return;
    o.material.map = null;
    o.material.color.set(palette[o.material.name]);
    o.material.needsUpdate = true;
  });
  return true;
}
