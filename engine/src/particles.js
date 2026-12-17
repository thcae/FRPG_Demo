/* ====================================================================
   Particles — emission-based particle system (THREE.Points + shader).
   One draw call per emitter, CPU-integrated physics (gravity, drag,
   spread), per-particle size/color/alpha/fade. Designed to power
   weather (rain/snow), spell effects (magic/sparks) and hit effects
   (sparks/smoke/hit bursts) — the same engine for everything.

   API:
     addEmitter(spec)          — spec: { id, position,  follow?, rate,
                                  lifetime, size, colorStart, colorEnd,
                                  alpha, gravity, drag, spread, speed,
                                  direction, sizeGrowth, blending,
                                  maxParticles, duration, texture? }
     removeEmitter(id)
     clearParticles()
     makeEmitterSpec(preset, position, overrides) — named weather/spell/hit presets
     updateParticles(dt)        — called from main.js each frame
   =============================================================== */
import * as THREE from 'three';
import { ctx } from './state.js';

/* ---- shared circular sprite texture (soft dot), reused across emitters ---- */
let spriteTex = null;
function getSpriteTexture() {
  if (spriteTex) return spriteTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.5)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  spriteTex = new THREE.CanvasTexture(c);
  return spriteTex;
}

const VERT = /* glsl */`
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aAlpha;
  uniform float uScale;
  uniform float uMaxPoint;   // hardware gl_PointSize limit (queried from the GPU)
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float depth = -mv.z;
    if (depth < 1.0 || aSize <= 0.0) {
      // points behind / at the camera, or dead particles: park them outside the
      // clip volume. (gl_PointSize 0 is undefined on some drivers, so use 1.)
      gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
      gl_PointSize = 1.0;
      return;
    }
    gl_PointSize = clamp(aSize * uScale / depth, 1.0, min(400.0, uMaxPoint));
    gl_Position = projectionMatrix * mv;
  }
`;
const FRAG = /* glsl */`
  uniform sampler2D uTex;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 tex = texture2D(uTex, gl_PointCoord);
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    gl_FragColor = vec4(vColor, vAlpha * tex.a * (1.0 - smoothstep(0.35, 0.5, d)));
  }
`;
const FRAG_ALPHA_ONLY = /* glsl */`
  uniform sampler2D uTex;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 tex = texture2D(uTex, gl_PointCoord);
    gl_FragColor = vec4(vColor, vAlpha * tex.a);
  }
`;
const DEFAULT_MAX = 512;

function makeMaterial(spec) {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: spec.alphaOnly ? FRAG_ALPHA_ONLY : FRAG,
    uniforms: {
      uScale: { value: 1.0 },
      uMaxPoint: { value: 64.0 },
      uTex: { value: spec.texture ?? getSpriteTexture() },
    },
    transparent: true,
    depthWrite: spec.depthWrite ?? false,
    depthTest: true,
    blending: spec.blending ?? THREE.NormalBlending,
  });
}

function randomIn(min, max) { return min + Math.random() * (max - min); }

class Emitter {
  constructor(spec) {
    this.spec = spec;
    this.id = spec.id ?? `emitter-${Math.random().toString(36).slice(2, 8)}`;
    this.maxParticles = spec.maxParticles ?? DEFAULT_MAX;
    this.positions = new Float32Array(this.maxParticles * 3);
    this.velocities = new Float32Array(this.maxParticles * 3);
    this.life = new Float32Array(this.maxParticles);
    this.maxLife = new Float32Array(this.maxParticles);
    this.size = new Float32Array(this.maxParticles);
    this.baseSize = new Float32Array(this.maxParticles);
    this.colors = new Float32Array(this.maxParticles * 3);
    this.alphas = new Float32Array(this.maxParticles);
    this.cursor = 0;          // ring-buffer spawn cursor
    this.aliveCount = 0;
    this.emitAcc = 0;         // emission accumulator
    this.elapsed = 0;
    this.isBurst = !!spec.duration;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    geo.setDrawRange(0, this.maxParticles);
    this.geometry = geo;
    this.material = makeMaterial(spec);
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    if (spec.renderOrder !== undefined) this.points.renderOrder = spec.renderOrder;
    this.points.name = `particles:${this.id}`;
    this.origin = spec.follow ? { ref: spec.follow } : { ref: null, x: spec.position?.x ?? 0, y: spec.position?.y ?? 0, z: spec.position?.z ?? 0 };
  }

  originPos() {
    if (this.origin.ref) {
      const o = this.origin.ref;
      const pos = o.position ?? o.object?.position;
      if (pos) return pos;
      return o;
    }
    return { x: this.origin.x, y: this.origin.y, z: this.origin.z };
  }

  initParticle(i, px, py, pz, total, age, wasAlive) {
    const spec = this.spec;
    this.life[i] = Math.max(0.01, total - age);
    this.maxLife[i] = total;
    const i3 = i * 3;
    this.positions[i3] = px; this.positions[i3 + 1] = py; this.positions[i3 + 2] = pz;

    const sizeMin = spec.size[0] ?? spec.size;
    const sizeMax = spec.size[1] ?? spec.size;
    const sz = randomIn(sizeMin, sizeMax);
    this.size[i] = sz;
    this.baseSize[i] = sz;

    const dir = spec.direction ?? new THREE.Vector3(0, 1, 0);
    const speed = spec.speed ?? 1;
    if (spec.uniformVelocity) {
      this.velocities[i3] = dir.x * speed;
      this.velocities[i3 + 1] = dir.y * speed;
      this.velocities[i3 + 2] = dir.z * speed;
    } else {
      const spread = spec.spread ?? 0;
      const spreadMag = spread * speed * 0.5;
      this.velocities[i3] = dir.x * speed + randomIn(-spreadMag, spreadMag);
      this.velocities[i3 + 1] = dir.y * speed + randomIn(-spreadMag, spreadMag);
      this.velocities[i3 + 2] = dir.z * speed + randomIn(-spreadMag, spreadMag);
    }

    const c0 = spec.colorStart ?? 0xffffff;
    const c1 = spec.colorEnd ?? c0;
    const col = new THREE.Color(c0).lerp(new THREE.Color(c1), Math.random());
    this.colors[i3] = col.r; this.colors[i3 + 1] = col.g; this.colors[i3 + 2] = col.b;
    this.alphas[i] = 0;

    if (!wasAlive && this.aliveCount < this.maxParticles) this.aliveCount++;
  }

  spawnParticle() {
    const spec = this.spec;
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.maxParticles;
    const wasAlive = this.life[i] > 0;
    const origin = this.originPos();
    const spread = spec.spread ?? 0;
    const sx = spec.spreadX ?? spread;
    const sy = spec.spreadY ?? spread;
    const sZ = spec.spreadZ ?? spread;
    const px = origin.x + randomIn(-sx, sx);
    const py = origin.y + randomIn(-sy, sy);
    const pz = origin.z + randomIn(-sZ, sZ);
    const life = randomIn(spec.lifetime[0] ?? spec.lifetime, spec.lifetime[1] ?? (spec.lifetime + 0.5));
    this.initParticle(i, px, py, pz, life, 0, wasAlive);
  }

  // Populate the whole region immediately, all in the wind direction —
  // pre-spawns particles across the map with randomized fade-in progress
  // so the cover doesn't pop in.
  prepopulate(count, region) {
    const spec = this.spec;
    const fadeIn = spec.fadeIn ?? 2.0;
    for (let n = 0; n < count; n++) {
      if (this.aliveCount >= this.maxParticles) break;
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.maxParticles;
      const wasAlive = this.life[i] > 0;
      const total = randomIn(spec.lifetime[0] ?? spec.lifetime, spec.lifetime[1] ?? (spec.lifetime + 0.5));
      const px = randomIn(region.x0, region.x1);
      // ageByX: age matches how far the particle would have drifted from the
      // x0 spawn edge, so the cover starts in steady state (and clouds near
      // the far edge are already close to the end of their life).
      const age = region.ageByX
        ? total * Math.min(0.95, Math.max(0, (px - region.x0) / (region.x1 - region.x0)))
        : randomIn(0, fadeIn);
      const py = region.y + randomIn(-region.ySpread, region.ySpread);
      const pz = randomIn(region.z0, region.z1);
      this.initParticle(i, px, py, pz, total, age, wasAlive);
    }
  }

  emit(dt) {
    const spec = this.spec;
    const rate = spec.rate ?? 0;
    if (rate <= 0) return;
    if (this.isBurst && this.elapsed >= spec.duration) return;
    this.emitAcc += rate * dt;
    const wanted = Math.floor(this.emitAcc);
    this.emitAcc -= wanted;
    for (let n = 0; n < wanted; n++) this.spawnParticle();
  }

  update(dt) {
    const spec = this.spec;
    this.elapsed += dt;
    this.emit(dt);

    const gravity = spec.gravity ?? 0;        // world-y acceleration (negative = fall down)
    const drag = spec.drag ?? 0;               // exponential damping per second
    const sizeGrowth = spec.sizeGrowth ?? 0;
    const baseAlpha = spec.alpha ?? 1.0;
    const alive = this.aliveCount;

    for (let i = 0; i < this.maxParticles; i++) {
      if (this.life[i] <= 0) { this.alphas[i] = 0; continue; }
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.aliveCount = Math.max(0, this.aliveCount - 1);
        this.alphas[i] = 0;
        continue;
      }
      const total = this.maxLife[i];
      const age = total - this.life[i];
      const t = age / total;
      const fadeIn = Math.min(age / (spec.fadeIn ?? 2.0), 1.0);
      const i3 = i * 3;
      this.velocities[i3 + 1] -= gravity * dt;
      if (drag > 0) {
        const d = Math.exp(-drag * dt);
        this.velocities[i3] *= d; this.velocities[i3 + 1] *= d; this.velocities[i3 + 2] *= d;
      }
      this.positions[i3] += this.velocities[i3] * dt;
      this.positions[i3 + 1] += this.velocities[i3 + 1] * dt;
      this.positions[i3 + 2] += this.velocities[i3 + 2] * dt;
      const scale = 1.0 + sizeGrowth * t;
      this.size[i] = this.baseSize[i] * scale;
      // fade-out: linear over the whole life by default, or only over the last
      // `fadeOutFrac` of it when the spec asks for that (used by clouds)
      const remaining = this.life[i] / total;
      const fadeOut = spec.fadeOutFrac ? Math.min(remaining / spec.fadeOutFrac, 1.0) : remaining;
      this.alphas[i] = baseAlpha * fadeIn * fadeOut;
    }

    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
    this.geometry.attributes.aColor.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;
    return alive > 0;
  }

  dispose(scene) {
    if (scene) scene.remove(this.points);
    this.geometry.dispose();
    this.material.dispose();
  }
}

/* ---- registry ---- */
function getRegistry() {
  if (!ctx.particles) ctx.particles = [];
  return ctx.particles;
}

/* ---- presets ---- */
export function makeEmitterSpec(preset, position = null, overrides = {}) {
  const presets = {
    rain: {
      rate: 60, lifetime: [2.5, 4.0], size: [0.35, 0.8], alpha: 0.55,
      colorStart: 0x8fb8d8, colorEnd: 0x5a84a8, gravity: 6.0, drag: 0.0,
      spread: 0.2, speed: 2.0, direction: new THREE.Vector3(0, 1, 0),
      blending: THREE.NormalBlending,
    },
    snow: {
      rate: 40, lifetime: [5.0, 8.0], size: [0.4, 0.9], alpha: 0.75,
      colorStart: 0xffffff, colorEnd: 0xe8eef5, gravity: 1.2, drag: 0.4,
      spread: 0.2, speed: 0.6, direction: new THREE.Vector3(0, 1, 0),
      blending: THREE.NormalBlending,
    },
    sparks: {
      rate: 120, lifetime: [0.4, 1.0], size: [0.15, 0.45], alpha: 1.0,
      colorStart: 0xffd25a, colorEnd: 0xff6a1a, gravity: 4.0, drag: 0.0,
      spread: 0.6, speed: 7.0, direction: new THREE.Vector3(0, 1, 0),
      blending: THREE.AdditiveBlending,
    },
    smoke: {
      rate: 25, lifetime: [2.0, 4.0], size: [0.8, 1.6], alpha: 0.45,
      colorStart: 0x6b6b6b, colorEnd: 0x2e2e2e, gravity: -1.6, drag: 0.2,
      spread: 0.5, speed: 0.8, direction: new THREE.Vector3(0, 1, 0),
      blending: THREE.NormalBlending, sizeGrowth: 1.5,
    },
    magic: {
      rate: 60, lifetime: [1.2, 2.2], size: [0.35, 0.9], alpha: 0.9,
      colorStart: 0xc07bff, colorEnd: 0x43d3ff, gravity: 0.5, drag: 0.0,
      spread: 0.4, speed: 3.5, direction: new THREE.Vector3(0, 1, 0),
      blending: THREE.AdditiveBlending,
    },
    hit: {
      rate: 0, duration: 0.6, lifetime: [0.2, 0.9], size: [0.3, 0.8], alpha: 1.0,
      colorStart: 0xffffff, colorEnd: 0xff5a5a, gravity: 3.0, drag: 0.0,
      spread: 0.3, speed: 6.0, direction: new THREE.Vector3(0, 1, 0),
      blending: THREE.AdditiveBlending,
    },
  };
  if (!presets[preset]) throw new Error(`Unknown particle preset: ${preset}`);
  const base = { ...presets[preset], ...overrides };
  // one-shot bursts use rate bursting once: spawn during duration with continuous rate
  if (base.duration && typeof overrides.rate === 'undefined') base.rate = 120;
  if (position) base.position = position;
  return base;
}

/* ---- main API ---- */
export function addEmitter(spec) {
  if (!ctx.scene) return null;
  const list = getRegistry();
  const emitter = new Emitter(spec);
  list.push(emitter);
  ctx.scene.add(emitter.points);
  return emitter;
}

export function removeEmitter(id) {
  const list = getRegistry();
  const i = list.findIndex(e => e.id === id);
  if (i === -1) return false;
  list[i].dispose(ctx.scene);
  list.splice(i, 1);
  return true;
}

export function clearParticles() {
  const list = getRegistry();
  for (const e of list) e.dispose(ctx.scene);
  list.length = 0;
}

// Largest point size the GPU can actually draw (WebGL only guarantees 1).
let hwMaxPoint = null;
function getMaxPointSize() {
  if (hwMaxPoint !== null) return hwMaxPoint;
  try {
    const gl = ctx.renderer.getContext();
    const r = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE);
    hwMaxPoint = Math.max(1, r && r[1] ? r[1] : 64);
  } catch (e) {
    hwMaxPoint = 64;
  }
  return hwMaxPoint;
}

export function updateParticles(dt) {
  const list = getRegistry();
  if (!ctx.scene) return;
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i];
    const alive = e.update(dt);
    // burst emitters clean themselves up once all their particles are dead
    if (e.isBurst && !alive && e.elapsed >= e.spec.duration) {
      e.dispose(ctx.scene);
      list.splice(i, 1);
      continue;
    }
    // set uScale uniform so point sizes are pixel-accurate
    const fov = ctx.camera?.fov ?? 60;
    const height = ctx.renderer?.domElement?.height ?? 1;
    e.material.uniforms.uScale.value = height / (2.0 * Math.tan(THREE.MathUtils.degToRad(fov * 0.5)));
    e.material.uniforms.uMaxPoint.value = getMaxPointSize();
  }
}
