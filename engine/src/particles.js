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
import { ctx, GROUND_Y } from './state.js';

/* ---- shared circular sprite texture (soft dot), reused across emitters ---- */
let spriteTex = null;
export function getSpriteTexture() {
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



/* ---- micro-splash teardrop texture (petal speck) ---- */
let petalTex = null;
export function getPetalTexture() {
  if (petalTex) return petalTex;
  const W = 32, H = 48;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d');
  // teardrop: bright head tapering to a sharp tail — a realistic mini-droplet.
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(255,255,255,1.0)');
  grad.addColorStop(0.30, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.62, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0.0)');
  g.fillStyle = grad;
  g.beginPath();
  g.ellipse(W/2, H*0.34, W*0.46, H*0.30, 0, 0, Math.PI*2);
  g.fill();
  // taper the tail into a sharp point
  g.beginPath();
  g.moveTo(W*0.14, H*0.44);
  g.lineTo(W/2, H*0.98);
  g.lineTo(W*0.86, H*0.44);
  g.closePath();
  g.fill();
  // bright round head
  g.fillStyle = 'rgba(255,255,255,0.98)';
  g.beginPath(); g.arc(W/2, H*0.28, W*0.26, 0, Math.PI*2); g.fill();
  // soften the edges
  g.globalCompositeOperation = 'destination-in';
  const mask = g.createLinearGradient(0, 0, 0, H);
  mask.addColorStop(0, 'rgba(0,0,0,0.95)');
  mask.addColorStop(1, 'rgba(0,0,0,0.30)');
  g.fillStyle = mask; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'source-over';
  petalTex = new THREE.CanvasTexture(canvas);
  petalTex.colorSpace = THREE.SRGBColorSpace;
  petalTex.generateMipmaps = false;
  petalTex.minFilter = THREE.LinearFilter;
  return petalTex;
}

/* ---- micro-splash ripple texture (thin expanding ring) ---- */
let rippleTex = null;
export function getRippleTexture() {
  if (rippleTex) return rippleTex;
  const W = 64, H = 64;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d');
  g.strokeStyle = 'rgba(255,255,255,0.75)';
  g.lineWidth = 2.5;
  g.beginPath();
  g.arc(W/2, H/2, W*0.40, 0, Math.PI*2);
  g.stroke();
  // soft inner glow + fade the ring outward
  g.globalCompositeOperation = 'destination-in';
  const fade = g.createRadialGradient(W/2, H/2, W*0.28, W/2, H/2, W*0.50);
  fade.addColorStop(0, 'rgba(0,0,0,0.90)');
  fade.addColorStop(0.60, 'rgba(0,0,0,1.0)');
  fade.addColorStop(1, 'rgba(0,0,0,0.0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'source-over';
  rippleTex = new THREE.CanvasTexture(canvas);
  rippleTex.colorSpace = THREE.SRGBColorSpace;
  rippleTex.generateMipmaps = false;
  rippleTex.minFilter = THREE.LinearFilter;
  return rippleTex;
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
    this.material = spec.material ?? makeMaterial(spec);
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    if (spec.renderOrder !== undefined) this.points.renderOrder = spec.renderOrder;
    this.points.name = `particles:${this.id}`;
    this.splash = spec.splash ? new SplashPool(spec.splash) : null;
    if (this.splash) {
      this.splashPoints = this.splash.points;
      this.splashRippleGroup = this.splash.rippleGroup;
    }
    this.originSampler = typeof spec.originSampler === 'function' ? spec.originSampler : null;
    this.origin = spec.follow ? { ref: spec.follow } : { ref: null, x: spec.position?.x ?? 0, y: spec.position?.y ?? 0, z: spec.position?.z ?? 0 };
  }

  originPos() {
    if (this.originSampler) return this.originSampler();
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
    const origin = this.originPos() ?? { x: 0, y: 180, z: 0 };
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
        if (this.splash && this.positions[i * 3 + 1] <= GROUND_Y + 0.5) {
          const i3 = i * 3;
          this.splash.spawnAt(this.positions[i3], this.positions[i3 + 1], this.positions[i3 + 2]);
        }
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
      // kill drops that reach the ground immediately (so they never despawn midair)
      if (this.positions[i3 + 1] <= GROUND_Y) {
        this.positions[i3 + 1] = GROUND_Y;
        this.life[i] = 0;
        this.aliveCount = Math.max(0, this.aliveCount - 1);
        this.alphas[i] = 0;
        if (this.splash) this.splash.spawnAt(this.positions[i3], GROUND_Y, this.positions[i3 + 2]);
        continue;
      }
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
    if (scene) {
      scene.remove(this.points);
      if (this.splash) this.splash.dispose(scene);
    }
    this.geometry.dispose();
    this.material.dispose();
  }
}



/* ---- event-driven splash pool (micro-splashes attached to drop death) ---- */
const DEFAULT_SPLASH_MAX = 240;

function makeSplashMaterial(texture, alphaOnly) {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: alphaOnly ? FRAG_ALPHA_ONLY : FRAG,
    uniforms: {
      uScale: { value: 1.0 },
      uMaxPoint: { value: 64.0 },
      uTex: { value: texture },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
  });
}

class SplashPool {
  constructor(spec) {
    // spec: { texture (petal), alpha, colorStart, colorEnd, count, spread, size, speed,
    //         gravity, lifetime, fadeIn, ripple:{...} }
    this.spec = spec;
    this.max = spec.maxParticles ?? DEFAULT_SPLASH_MAX;
    // specks pool
    this.positions = new Float32Array(this.max * 3);
    this.velocities = new Float32Array(this.max * 3);
    this.life = new Float32Array(this.max);
    this.maxLife = new Float32Array(this.max);
    this.size = new Float32Array(this.max);
    this.baseSize = new Float32Array(this.max);
    this.colors = new Float32Array(this.max * 3);
    this.alphas = new Float32Array(this.max);
    this.cursor = 0;
    this.aliveCount = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    geo.setDrawRange(0, this.max);
    this.geometry = geo;
    this.material = makeSplashMaterial(spec.texture ?? getPetalTexture(), spec.alphaOnly ?? false);
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = spec.renderOrder ?? 12.6;
    this.points.name = 'particles:splash-specks';

    // ripple pool — flat ground rings (not billboards): one ring mesh per ripple
    this.rippleMax = spec.ripple?.maxParticles ?? 48;
    this.ripple = {
      positions: new Float32Array(this.rippleMax * 3),
      life: new Float32Array(this.rippleMax),
      maxLife: new Float32Array(this.rippleMax),
      size: new Float32Array(this.rippleMax),
      baseSize: new Float32Array(this.rippleMax),
      colors: new Float32Array(this.rippleMax * 3),
      alphas: new Float32Array(this.rippleMax),
      cursor: 0,
      aliveCount: 0,
      meshes: [],
    };
    const rippleTex = spec.ripple?.texture ?? getRippleTexture();
    const rippleMat = new THREE.MeshBasicMaterial({
      map: rippleTex,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      opacity: 0,
    });
    const rgeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < this.rippleMax; i++) {
      const mat = rippleMat.clone();
      mat.opacity = 0;
      const mesh = new THREE.Mesh(rgeo, mat);
      mesh.rotation.x = -Math.PI / 2;        // lie flat on the ground
      mesh.renderOrder = (spec.renderOrder ?? 12.6) + 1;
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.ripple.meshes.push(mesh);
    }
    this.rippleGeometry = rgeo;
    this.rippleMaterial = rippleMat;
    this.rippleGroup = new THREE.Group();
    this.rippleGroup.name = 'particles:splash-ripple';
    for (let i = 0; i < this.rippleMax; i++) this.rippleGroup.add(this.ripple.meshes[i]);
  }

  spawnAt(px, py, pz) {
    const spec = this.spec;
    // specks
    const count = spec.count ?? 3;
    const sizeMin = spec.size[0] ?? spec.size;
    const sizeMax = spec.size[1] ?? spec.size;
    const lifeMin = spec.lifetime[0] ?? spec.lifetime;
    const lifeMax = spec.lifetime[1] ?? (spec.lifetime + 0.5);
    const spread = spec.spread ?? 0.5;
    const speed = spec.speed ?? 3.0;
    const spreadMag = spread * speed * 0.5;
    for (let n = 0; n < count; n++) {
      if (this.aliveCount >= this.max) break;
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      const wasAlive = this.life[i] > 0;
      const i3 = i * 3;
      const total = randomIn(lifeMin, lifeMax);
      this.life[i] = Math.max(0.01, total);
      this.maxLife[i] = total;
      this.positions[i3] = px + randomIn(-spread, spread) * 0.3;
      this.positions[i3 + 1] = py + 0.02;
      this.positions[i3 + 2] = pz + randomIn(-spread, spread) * 0.3;
      this.velocities[i3] = randomIn(-spreadMag, spreadMag);
      this.velocities[i3 + 1] = randomIn(0.7, 2.0);
      this.velocities[i3 + 2] = randomIn(-spreadMag, spreadMag);
      const sz = randomIn(sizeMin, sizeMax);
      this.size[i] = sz;
      this.baseSize[i] = sz;
      const c0 = spec.colorStart ?? 0xffffff;
      const c1 = spec.colorEnd ?? c0;
      const col = new THREE.Color(c0).lerp(new THREE.Color(c1), Math.random());
      this.colors[i3] = col.r; this.colors[i3 + 1] = col.g; this.colors[i3 + 2] = col.b;
      this.alphas[i] = 0;
      if (!wasAlive) this.aliveCount++;
    }
    // ripple — flat ring on the ground
    const rp = spec.ripple;
    if (rp) {
      if (this.ripple.aliveCount < this.rippleMax) {
        const i = this.ripple.cursor;
        this.ripple.cursor = (this.ripple.cursor + 1) % this.rippleMax;
        const i3 = i * 3;
        const lifeMinR = rp.lifetime[0] ?? rp.lifetime;
        const lifeMaxR = rp.lifetime?.[1] ?? (rp.lifetime + 0.5);
        const total = randomIn(lifeMinR, lifeMaxR);
        this.ripple.life[i] = Math.max(0.01, total);
        this.ripple.maxLife[i] = total;
        this.ripple.positions[i3] = px;
        this.ripple.positions[i3 + 1] = py + 0.015;
        this.ripple.positions[i3 + 2] = pz;
        const szMin = rp.size?.[0] ?? rp.size;
        const szMax = rp.size?.[1] ?? rp.size;
        const sz = randomIn(szMin, szMax);
        this.ripple.size[i] = sz;
        this.ripple.baseSize[i] = sz;
        const c0 = rp.colorStart ?? 0xffffff;
        const c1 = rp.colorEnd ?? c0;
        const col = new THREE.Color(c0).lerp(new THREE.Color(c1), Math.random());
        this.ripple.colors[i3] = col.r; this.ripple.colors[i3 + 1] = col.g; this.ripple.colors[i3 + 2] = col.b;
        this.ripple.alphas[i] = 0;
        const mesh = this.ripple.meshes[i];
        mesh.position.set(px, py + 0.015, pz);
        mesh.visible = true;
        mesh.material.opacity = 0;
        mesh.material.color = col;
        mesh.scale.set(sz, sz, 1);
        this.ripple.aliveCount++;
      }
    }
  }

  update(dt, uScale, uMaxPoint) {
    const spec = this.spec;
    const gravity = spec.gravity ?? 40;
    const drag = spec.drag ?? 0;
    const baseAlpha = spec.alpha ?? 0.85;
    const fadeIn = spec.fadeIn ?? 0.04;
    const sizeGrowth = spec.sizeGrowth ?? 0;

    for (let i = 0; i < this.max; i++) {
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
      const fin = Math.min(age / fadeIn, 1.0);
      const i3 = i * 3;
      this.velocities[i3 + 1] -= gravity * dt;
      if (drag > 0) {
        const d = Math.exp(-drag * dt);
        this.velocities[i3] *= d; this.velocities[i3 + 1] *= d; this.velocities[i3 + 2] *= d;
      }
      this.positions[i3] += this.velocities[i3] * dt;
      this.positions[i3 + 1] += this.velocities[i3 + 1] * dt;
      this.positions[i3 + 2] += this.velocities[i3 + 2] * dt;
      this.size[i] = this.baseSize[i] * (1.0 + sizeGrowth * t);
      const rem = this.life[i] / total;
      this.alphas[i] = baseAlpha * fin * rem;
    }

    const rp = this.spec.ripple;
    if (rp) {
      const sizeGrowthR = rp.sizeGrowth ?? 3.2;
      const baseAlphaR = rp.alpha ?? 0.6;
      const fadeInR = rp.fadeIn ?? 0.03;
      const rmax = this.rippleMax;
      for (let i = 0; i < rmax; i++) {
        if (this.ripple.life[i] <= 0) {
          const m0 = this.ripple.meshes[i];
          if (m0.visible) m0.visible = false;
          this.ripple.alphas[i] = 0;
          continue;
        }
        this.ripple.life[i] -= dt;
        if (this.ripple.life[i] <= 0) {
          this.ripple.aliveCount = Math.max(0, this.ripple.aliveCount - 1);
          this.ripple.alphas[i] = 0;
          this.ripple.meshes[i].visible = false;
          continue;
        }
        const total = this.ripple.maxLife[i];
        const age = total - this.ripple.life[i];
        const t = age / total;
        const fin = Math.min(age / fadeInR, 1.0);
        const rem = this.ripple.life[i] / total;
        const sz = this.ripple.baseSize[i] * (1.0 + sizeGrowthR * t);
        const mesh = this.ripple.meshes[i];
        mesh.scale.set(sz, sz, 1);
        mesh.material.opacity = baseAlphaR * fin * rem;
        this.ripple.alphas[i] = baseAlphaR * fin * rem;
      }
    }

    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
    this.geometry.attributes.aColor.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;
    this.material.uniforms.uScale.value = uScale;
    this.material.uniforms.uMaxPoint.value = uMaxPoint;
    return this.aliveCount + this.ripple.aliveCount > 0;
  }

  dispose(scene) {
    if (scene) {
      scene.remove(this.points);
      scene.remove(this.rippleGroup);
    }
    this.geometry.dispose();
    this.material.dispose();
    this.rippleGeometry.dispose();
    this.rippleMaterial.dispose();
    this.rippleGroup.remove();
    for (let i = 0; i < this.rippleMax; i++) this.ripple.meshes[i].material.dispose();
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
      rate: 600, lifetime: [2.5, 4.0], size: [0.07, 0.16], alpha: 0.55,
      colorStart: 0x9fb2c2, colorEnd: 0x5f6f7d, gravity: 6.0, drag: 0.0,
      spread: 0.2, speed: 2.0, direction: new THREE.Vector3(1, -1, 0), uniformVelocity: true,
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
  if (emitter.splash) {
    ctx.scene.add(emitter.splash.points);
    ctx.scene.add(emitter.splash.rippleGroup);
  }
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
    const uScale = height / (2.0 * Math.tan(THREE.MathUtils.degToRad(fov * 0.5)));
    const uMaxPoint = getMaxPointSize();
    e.material.uniforms.uScale.value = uScale;
    e.material.uniforms.uMaxPoint.value = uMaxPoint;
    if (e.splash) e.splash.update(dt, uScale, uMaxPoint);
  }
}
