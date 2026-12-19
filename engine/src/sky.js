import * as THREE from 'three';
import { makeSharedLighting } from './shaders/library.js';
import { makeGlowMaterial, makeDiscMaterial, makeDomeMaterial } from './shaders/sky_shader.js';
import { makeNightSkyMaterial } from './shaders/night_sky.js';
import { makeDaySkyMaterial } from './shaders/day_sky.js';
import { getSpriteTexture } from './particles.js';
import { ctx } from './state.js';
import { Lighting } from './shaders/lighting.js';
import { makeShaft, updateShaftCone, updateShaftMaterial } from './shaders/shafts.js';
import { makeEyeMaterial, updateEyeMaterial } from './shaders/eye_shader.js';
import { addEmitter } from './particles.js';


/* ---- Shooting stars ------------------------------------------------
   CPU-integrated shooting-star bursts: one bright head + tail particles,
   spawning rarely and only at night. Additive-blended so they read as
   light streaks against the night sky. */
class ShootingStars {
  constructor(scene) {
    this.scene = scene;
    this.COUNT = 256;
    this.positions = new Float32Array(this.COUNT * 3);
    this.colors = new Float32Array(this.COUNT * 3);
    this.alphas = new Float32Array(this.COUNT);
    this.size = new Float32Array(this.COUNT);
    this.stars = [];
    this.nextBurst = 1.5 + Math.random() * 6.0;
    this.active = false;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    geo.setDrawRange(0, this.COUNT);
    this.geometry = geo;
    this.material = new THREE.ShaderMaterial({
      vertexShader: /* glsl */`
        attribute float aSize;
        attribute vec3 aColor;
        attribute float aAlpha;
        uniform float uScale;
        uniform float uMaxPoint;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float depth = -mv.z;
          if (depth < 1.0) {
            gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
            gl_PointSize = 1.0;
            return;
          }
          gl_PointSize = clamp(aSize * uScale / depth, 1.0, min(16.0, uMaxPoint));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */`
        uniform sampler2D uTex;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 tex = texture2D(uTex, gl_PointCoord);
          float d = length(gl_PointCoord - vec2(0.5));
          if (d > 0.5) discard;
          gl_FragColor = vec4(vColor, vAlpha * tex.a);
        }
      `,
      uniforms: {
        uScale: { value: 1.0 },
        uMaxPoint: { value: 12.0 },
        uTex: { value: getSpriteTexture() },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10.6;
    this.points.visible = false;
    scene.add(this.points);
  }

  setActive(v) {
    this.active = v;
    this.points.visible = v;
    if (!v && this.stars.length) {
      for (const s of this.stars) s.alive = false;
      this.stars = [];
    }
  }

  _spawnStar(camPos) {
    if (!camPos || this.stars.length > 12) return;
    // Random point high in the sky above the player
    const az = Math.random() * Math.PI * 2;
    const el = 0.42 + Math.random() * 0.55;
    const dist = 230 + Math.random() * 80;
    const dir = new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)).normalize();
    const px = camPos.x + dir.x * dist;
    const py = Math.max(90, camPos.y + dir.y * dist);
    const pz = camPos.z + dir.z * dist;
    // random lateral direction, mostly horizontal, slightly downward
    const az2 = Math.random() * Math.PI * 2;
    const vel = new THREE.Vector3(Math.cos(az2), -(0.06 + Math.random() * 0.14), Math.sin(az2)).normalize()
      .multiplyScalar(190 + Math.random() * 120);
    this.stars.push({
      pos: new THREE.Vector3(px, py, pz),
      vel,
      age: 0,
      maxLife: 0.45 + Math.random() * 0.35,
      alive: true,
    });
  }

  update(dt, camPos, nightFactor, fovHeight) {
    if (!this.active) return;
    this.nextBurst -= dt;
    if (this.nextBurst <= 0) {
      this.nextBurst = 7.0 + Math.random() * 10.0;
      this._spawnStar(camPos);
      if (Math.random() < 0.30 && nightFactor > 0.6) {   // flare second star
        this._spawnStar(camPos);
      }
    }
    // faint warm/blue color, brighter at head
    let nextIdx = 0;
    for (const s of this.stars) {
      if (!s.alive) continue;
      s.age += dt;
      if (s.age >= s.maxLife) { s.alive = false; continue; }
      const t = s.age / s.maxLife;
      const vel = s.vel;
      const head = s.pos.clone();
      // head: tiny crisp dot
      const i3 = nextIdx * 3;
      this.positions[i3] = head.x; this.positions[i3 + 1] = head.y; this.positions[i3 + 2] = head.z;
      this.size[nextIdx] = 3.8 + (1 - t) * 2.2;
      this.colors[i3] = 1.00; this.colors[i3 + 1] = 0.98; this.colors[i3 + 2] = 0.90;
      this.alphas[nextIdx] = nightFactor * (1.0 - t) * 0.85;
      nextIdx++;
      // small halo glow at the head (dim, slightly wider)
      const i3b = nextIdx * 3;
      this.positions[i3b] = head.x; this.positions[i3b + 1] = head.y; this.positions[i3b + 2] = head.z;
      this.size[nextIdx] = 5.0 + (1 - t) * 2.5;
      this.colors[i3b] = 0.70; this.colors[i3b + 1] = 0.80; this.colors[i3b + 2] = 1.00;
      this.alphas[nextIdx] = nightFactor * (1.0 - t) * 0.22;
      nextIdx++;
      // trail: 9 thin streaks fading away from the head
      const TRAIL = 9;
      for (let k = 1; k <= TRAIL; k++) {
        const tt = t + k * 0.055;
        const tp = head.clone().addScaledVector(-vel, k * 0.024);
        if (tt < 1.15 && nextIdx < this.COUNT) {
          const i = nextIdx * 3;
          this.positions[i] = tp.x; this.positions[i + 1] = tp.y; this.positions[i + 2] = tp.z;
          this.size[nextIdx] = 4.5 - k * 0.30 + (1 - tt) * 1.4;
          this.colors[i] = 0.85; this.colors[i + 1] = 0.92; this.colors[i + 2] = 1.00;
          this.alphas[nextIdx] = nightFactor * (1.0 - tt) * (0.60 - k * 0.050);
          nextIdx++;
        }
      }
      s.pos.copy(s.pos).addScaledVector(vel, dt);
    }
    this.stars = this.stars.filter(s => s.alive);
    // fill remaining particles with zero alpha
    for (let i = nextIdx; i < this.COUNT; i++) this.alphas[i] = 0;
    // uScale uniform
    const height = fovHeight ?? 1;
    const fov = 60;
    const uScale = height / (2.0 * Math.tan(THREE.MathUtils.degToRad(fov * 0.5)));
    this.material.uniforms.uScale.value = uScale;
    this.material.uniforms.uMaxPoint.value = 12.0;
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
    this.geometry.attributes.aColor.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;
  }
}

// Sky dome, sun disc, sun glow and global lighting.
// Gradient palette keyframes keyed on sun elevation (degrees) so the sky
// transitions naturally through night -> dawn -> sunrise -> day.
export class Sky {
  constructor(scene, camera = null) {
    this.scene = scene;
    this.camera = camera;
    
    this.ambient = new THREE.AmbientLight(0xbfd6e8, 0.55);
    scene.add(this.ambient);

    this._sunDir = new THREE.Vector3(0, 1, 0);
    this._lastVisibility = 1;
    this._lastNightFactor = 0;
    this.sun = new THREE.DirectionalLight(0xfff2d8, 1.4);
    scene.add(this.sun);
    scene.add(this.sun.target);

    // --- custom shader system ---
    this.lighting = new Lighting();
    this.shared = this.lighting.shared;

    const sunGeo = new THREE.SphereGeometry(45, 32, 32);
    this.sunMat = new THREE.MeshBasicMaterial({ color: 0xffe9b0 });
    this.sunMesh = new THREE.Mesh(sunGeo, this.sunMat);
    this.sunMesh.renderOrder = 11;
    this.sunMesh.frustumCulled = false;
    scene.add(this.sunMesh);

    // Sun glow: shader billboard plane (replaces canvas sprite)
    {
      const gGeo = new THREE.PlaneGeometry(1, 1);
      const gMat = makeGlowMaterial(this.shared, { coreSize: 0.72, haloIntensity: 1.05 });
      this.glow = new THREE.Mesh(gGeo, gMat);
      this.glow.renderOrder = 10;
      this.glow.frustumCulled = false;
      this.glow.scale.set(240, 240, 1);
      scene.add(this.glow);
    }

    // Moon: blue-tinted, low light. Phases scale brightness and dark limb.
    this.moon = new THREE.DirectionalLight(0x9fb8e0, 0.0);
    scene.add(this.moon);
    scene.add(this.moon.target);
    this._moonDir = new THREE.Vector3(0, 1, 0);
    this._lastMoonVisibility = 0;
    this._lastPhase = 1;

    // Moon disc: custom shader (lit limb + phase eclipse handled in-shader)
    {
      const mGeo = new THREE.PlaneGeometry(1, 1);
      const mMat = makeDiscMaterial(this.shared);
      mMat.uniforms.uCoreSize.value = 0.78;
      mMat.uniforms.uOpacity.value = 1.0;
      this.moonMesh = new THREE.Mesh(mGeo, mMat);
      this.moonMesh.renderOrder = 11;
      this.moonMesh.frustumCulled = false;
      this.moonMesh.scale.set(150, 150, 1);
      scene.add(this.moonMesh);
    }
    // Moon glow: custom shader billboard (blue-tinted)
    {
      const mGeo = new THREE.PlaneGeometry(1, 1);
      const gMat = makeGlowMaterial(this.shared, { coreSize: 0.72, haloIntensity: 0.9 });
      this.moonGlow = new THREE.Mesh(mGeo, gMat);
      this.moonGlow.renderOrder = 10;
      this.moonGlow.frustumCulled = false;
      this.moonGlow.scale.set(280, 280, 1);
      scene.add(this.moonGlow);
    }


    // Volumetric sun/moon shafts — tapered beam cones through the sky
    this.sunShaft = makeShaft(this.shared, { tint: 0xffe0a8, glow: 0xffc98a, height: 400, baseRadius: 120 });
    scene.add(this.sunShaft);
    this.moonShaft = makeShaft(this.shared, { tint: 0xbfd6f2, glow: 0x9fb8e0, height: 400, baseRadius: 105 });
    scene.add(this.moonShaft);

    // Gradient sky dome with a sun glow baked into the horizon.
    this.dome = this._makeDome();
    scene.add(this.dome);

    // Night sky dome: procedural shader (stars/Milky-Way/nebulae/Polaris).
    this.nightDome = this._makeNightDome();
    scene.add(this.nightDome);

    // Day-only faint dome: Polaris only (custom shader, additive).
    this.dayDome = this._makeDayDome();
    scene.add(this.dayDome);

    // Shooting stars (custom CPU-integrated emitter, active at night).
    this.shootingStars = new ShootingStars(scene);

    // Five mana-god eyes in the sky (custom shader discs + ambient sparks).
    // Canonical mana colors: fire, frost, arcane, nature, holy.
    // The middle (arcane) eye is the most vivid; each eye gets a shaft.
    this.eyes = [];
    const eyeSpecs = [
      { az: 0.00, el: 0.62, r: 92,  color: '#ff5a1f', halo: '#ffb64a', pupil: '#1c0a04' },
      { az: 1.25, el: 0.74, r: 68,  color: '#4db8ff', halo: '#a5e2ff', pupil: '#040e1c' },
      { az: 2.50, el: 0.58, r: 110, color: '#b06ee0', halo: '#e0b3ff', pupil: '#100426' },
      { az: 3.75, el: 0.70, r: 62,  color: '#3ee06a', halo: '#a6ff8a', pupil: '#04140a' },
      { az: 4.75, el: 0.60, r: 84,  color: '#ffd34d', halo: '#ffe98f', pupil: '#140e02' },
    ];
    this.eyeShafts = [];
    for (const spec of eyeSpecs) {
      const dir = new THREE.Vector3(Math.cos(spec.el) * Math.cos(spec.az), Math.sin(spec.el), Math.cos(spec.el) * Math.sin(spec.az)).normalize();
      const pos = dir.clone().multiplyScalar(735);
      // custom shader eye disc (billboard plane)
      const eyeGeo = new THREE.PlaneGeometry(1, 1);
      const eyeMat = makeEyeMaterial(this.shared, { tint: spec.color, pupil: spec.pupil });
      const eyeMesh = new THREE.Mesh(eyeGeo, eyeMat);
      eyeMesh.scale.set(spec.r, spec.r, 1);
      eyeMesh.position.copy(pos);
      eyeMesh.renderOrder = 11;
      eyeMesh.frustumCulled = false;
      scene.add(eyeMesh);
      // mana glow billboard behind the eye (bright halo, additive)
      const gGeo = new THREE.PlaneGeometry(1, 1);
      const gMat = makeGlowMaterial(this.shared, { coreSize: 0.62, haloIntensity: 1.2 });
      gMat.uniforms.uCoreColor.value.copy(new THREE.Color(spec.halo));
      gMat.uniforms.uHaloColor.value.copy(new THREE.Color(spec.halo));
      const glowMesh = new THREE.Mesh(gGeo, gMat);
      glowMesh.position.copy(pos);
      glowMesh.scale.set(spec.r * 1.5, spec.r * 1.5, 1);
      glowMesh.renderOrder = 10;
      glowMesh.frustumCulled = false;
      scene.add(glowMesh);
      // ambient spark emitter at the eye position (CPU-integrated, additive)
      const sparkSpec = {
        id: `eye-sparks-${spec.az.toFixed(2)}`,
        position: pos.clone(),
        rate: 34,
        lifetime: [1.4, 2.6],
        size: [7.0, 16.0],
        alpha: 0.55,
        colorStart: spec.color,
        colorEnd: spec.halo,
        gravity: -0.35,          // drift upward through the sky
        drag: 0.35,
        spread: 0.0,
        spreadX: spec.r * 1.35,
        spreadY: spec.r * 1.05,
        spreadZ: spec.r * 1.35,
        speed: 0.55,
        direction: new THREE.Vector3(0, 1, 0),
        sizeGrowth: 0.6,
        blending: THREE.AdditiveBlending,
        renderOrder: 11.6,
        maxParticles: 160,
      };
      const sparks = addEmitter(sparkSpec);
      // per-eye mana shaft (tapered beam cone, ~70% sun-shaft intensity)
      const shaft = makeShaft(this.shared, { tint: spec.color, glow: spec.halo, height: 380, baseRadius: 55 });
      shaft.visible = false;
      scene.add(shaft);
      this.eyes.push({
        mesh: eyeMesh,
        glow: glowMesh,
        dir: dir.clone(),
        shaft,
        sparks,
        baseScale: spec.r,
        color: new THREE.Color(spec.color),
        haloColor: new THREE.Color(spec.halo),
        pupilColor: new THREE.Color(spec.pupil),
        timer: 6 + Math.random() * 10,
        blinkT: -1,
        blinkDur: 0.18,
        blinkOpen: 1,
      });
      this.eyeShafts.push(shaft);
    }

    this.fogColor = new THREE.Color(0x87b5cf);
    this.background = new THREE.Color(0x7fb2d9);
    scene.background = this.background;

    this._apply({ sunIntensity: 1.4, timeOfDay: 5.5, fogDensity: 0.012, timeSpeed: 0 }, 0);
  }

  // Blink animation for one eye: natural eyelid motion.
  // Snap shut quickly, brief hold closed, then slow release.
  // Returns open (0 = fully closed, 1 = fully open).
  _blink(eye, progress) {
    let open;
    if (progress < 0.30) {
      open = 1 - progress / 0.30;                // snap shut 1.0 -> 0.0
    } else if (progress < 0.45) {
      open = 0;                                  // brief hold closed
    } else {
      open = Math.pow((progress - 0.45) / 0.55, 1.6); // slow release 0 -> 1
    }
    open = Math.max(0, Math.min(1, open));
    const s = eye.baseScale * (0.08 + 0.92 * open);
    eye.mesh.scale.set(eye.baseScale, s, 1);
    eye.glow.scale.set(eye.baseScale * 1.5, s * 1.5, 1);
    return open;
  }

  _makeNightDome() {
    const geo = new THREE.SphereGeometry(780, 96, 64);
    const mat = makeNightSkyMaterial(this.shared, { opacity: 0.0 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 9;
    mesh.frustumCulled = false;
    return mesh;
  }

  _makeDayDome() {
    const geo = new THREE.SphereGeometry(780, 96, 64);
    const mat = makeDaySkyMaterial(this.shared, { opacity: 0.16 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 9;
    mesh.frustumCulled = false;
    return mesh;
  }

  _makeDome() {
    const geo = new THREE.SphereGeometry(780, 96, 64);
    const mat = makeDomeMaterial(this.shared);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 9;
    mesh.frustumCulled = false;
    return mesh;
  }

// Elevation keyframes: every 6°-ish from night to full day.
  // Colors are tuned to mimic real dawn/sunrise palettes.
  static KEYFRAMES = [
    { elev: -10, zenith: '#04060f', horizon: '#131a33', below: '#05070f', sun: '#ff9a50', glow: 0.0,  ambi: '#2c3a5e', ambI: 0.14, fog: '#0b1530' },
    { elev: -4,  zenith: '#0a1030', horizon: '#47224a', below: '#0a0d1e', sun: '#ff7a3c', glow: 0.18, ambi: '#33456b', ambI: 0.18, fog: '#1b1f3a' },
    { elev: -1,  zenith: '#16204a', horizon: '#c9524f', below: '#101430', sun: '#ff8a3d', glow: 0.45, ambi: '#3c4470', ambI: 0.26, fog: '#3a2a44' },
    { elev: 3,   zenith: '#27427a', horizon: '#ff7f35', below: '#1a1f38', sun: '#ff9448', glow: 0.85, ambi: '#4d5578', ambI: 0.34, fog: '#7c4a3e' },
    { elev: 7,   zenith: '#2f5f9e', horizon: '#ffb056', below: '#222a44', sun: '#ffb056', glow: 1.0,  ambi: '#66759b', ambI: 0.45, fog: '#a8775f' },
    { elev: 12,  zenith: '#3b6fb0', horizon: '#ffd29a', below: '#26314c', sun: '#ffd29a', glow: 0.55, ambi: '#8290b8', ambI: 0.55, fog: '#c49a7c' },
    { elev: 25,  zenith: '#4a7fc0', horizon: '#ffe3b8', below: '#2a3450', sun: '#ffe3b8', glow: 0.25, ambi: '#9aa8c8', ambI: 0.62, fog: '#d3b294' },
    { elev: 45,  zenith: '#3a6ea8', horizon: '#dcecf6', below: '#2a3550', sun: '#fff2d8', glow: 0.10, ambi: '#bfd6e8', ambI: 0.70, fog: '#87b5cf' },
    { elev: 85,  zenith: '#2f6fa8', horizon: '#cfe3f0', below: '#2a3550', sun: '#fff6e2', glow: 0.05, ambi: '#bfd6e8', ambI: 0.75, fog: '#87b5cf' },
  ];

  _palette(elev) {
    const k = Sky.KEYFRAMES;
    if (elev <= k[0].elev) return k[0];
    if (elev >= k[k.length - 1].elev) return k[k.length - 1];
    for (let i = 0; i < k.length - 1; i++) {
      const a = k[i], b = k[i + 1];
      if (elev >= a.elev && elev <= b.elev) {
        const t = (elev - a.elev) / (b.elev - a.elev);
        const lerp = (x, y) => new THREE.Color(x).lerp(new THREE.Color(y), t);
        return {
          zenith: lerp(a.zenith, b.zenith),
          horizon: lerp(a.horizon, b.horizon),
          below: lerp(a.below, b.below),
          sun: lerp(a.sun, b.sun),
          glow: THREE.MathUtils.lerp(a.glow, b.glow, t),
          ambi: lerp(a.ambi, b.ambi),
          ambI: THREE.MathUtils.lerp(a.ambI, b.ambI, t),
          fog: lerp(a.fog, b.fog),
        };
      }
    }
    return k[k.length - 1];
  }

  _apply(settings, dt = 0) {
    const elev = this._elevationFor(settings.timeOfDay ?? this._timeOfDay ?? 12);
    const azim = Math.PI * 0.15;
    const dist = 200;

    // Position sun and glow at the sun direction.
    const elevRad = THREE.MathUtils.degToRad(Math.max(elev, -10));
    const x = dist * Math.cos(elevRad) * Math.cos(azim);
    const y = dist * Math.sin(elevRad);
    const z = dist * Math.cos(elevRad) * Math.sin(azim);
    this.sun.position.set(x, y, z);
    const sunDir = new THREE.Vector3(x, y, z).normalize();

    // Visibility factor: smooth step in the window -5..6°.
    // This single value drives sun disc, glow, dome glow and ALL global lighting.
    const visibility = THREE.MathUtils.smoothstep(elev, -5, 6);
    const nightFactor = 1 - visibility;
    this._lastVisibility = visibility;
    // Sun is physically out when below the horizon; keep glow fading before that.
    const discVisibility = THREE.MathUtils.smoothstep(elev, -1.5, 2);

    const pal = this._palette(elev);

    // Dome uniforms
    const u = this.dome.material.uniforms;
    u.uZenith.value.copy(typeof pal.zenith === 'string' ? new THREE.Color(pal.zenith) : pal.zenith);
    u.uHorizon.value.copy(typeof pal.horizon === 'string' ? new THREE.Color(pal.horizon) : pal.horizon);
    u.uBelow.value.copy(typeof pal.below === 'string' ? new THREE.Color(pal.below) : pal.below);
    u.uSunColor.value.copy(typeof pal.sun === 'string' ? new THREE.Color(pal.sun) : pal.sun);
    u.uSunDir.value.copy(sunDir);
    u.uGlow.value = pal.glow * visibility;
    u.uGlowSpread.value = THREE.MathUtils.lerp(0.9, 2.2, 1 - Math.min(Math.abs(elev) / 25, 1));
    u.uOpacity.value = visibility;   // let the gradient dome fade out as night sets in
    this.dome.visible = visibility > 0.001;

    // Night sky dome fades in as the sun sinks below the horizon.
    this._lastNightFactor = nightFactor;
    this.nightDome.material.uniforms.uOpacity.value = nightFactor;
    this.nightDome.visible = nightFactor > 0.001;
    if (this.shootingStars) this.shootingStars.setActive(nightFactor > 0.35);

    // Only Polaris stays faintly visible by day (night dome handles it at night).
    this.dayDome.material.uniforms.uOpacity.value = visibility * 0.16;
    this.dayDome.visible = visibility > 0.001;
    const eyeVis = Math.max(nightFactor, 0.22);
    for (const eye of this.eyes) {
      const open = eye.blinkOpen ?? 1;
      // eye disc (custom shader): palette refresh + billboard orientation
      updateEyeMaterial(eye.mesh.material, { sclera: eye.color, halo: eye.haloColor, pupil: eye.pupilColor, opacity: eyeVis * (0.35 + 0.65 * open) });
      eye.mesh.visible = true;
      eye.glow.visible = open > 0.02;
      eye.glow.material.uniforms.uOpacity.value = eyeVis * 0.85 * open;
      eye.glow.material.uniforms.uCoreSize.value = 0.62 * open;
      eye.glow.material.uniforms.uHaloIntensity.value = 1.2 * open;
      eye.glow.material.uniforms.uCoreColor.value.copy(eye.haloColor);
      eye.glow.material.uniforms.uHaloColor.value.copy(eye.haloColor);
      if (this.camera) {
        eye.mesh.quaternion.copy(this.camera.quaternion);
        eye.glow.quaternion.copy(this.camera.quaternion);
      }
      // ambient sparks: fade in/out with eye visibility and blink state
      if (eye.sparks) {
        eye.sparks.spec.alpha = 0.55 * (0.35 + nightFactor * 0.75) * open;
        eye.sparks.spec.rate = 34 * (0.35 + nightFactor * 0.9) * open;
      }
      // per-eye mana shaft (~70% of the sun/moon shaft intensity): dim with blink
      const shaftOpacity = Math.min(1.0, eyeVis * 0.62 + 0.08) * open;
      updateShaftCone(eye.shaft, eye.dir, 735, 735);
      updateShaftMaterial(eye.shaft, { intensity: eyeVis * 1.05 * open, opacity: shaftOpacity, streak: 0.85 });
      eye.shaft.visible = eyeVis > 0.02 && open > 0.02;
    }

    // Background (fallback behind dome / for tone)
    this.background.copy(typeof pal.zenith === 'string' ? new THREE.Color(pal.zenith) : pal.zenith);
    this.scene.background = this.background;

    // Fog color: warm at dawn, cool by day, deep by night (always synced)
    this.fogColor.copy(typeof pal.fog === 'string' ? new THREE.Color(pal.fog) : pal.fog);

    // Sun directional light: intensity strictly tied to sun visibility
    const intensity = settings.sunIntensity * THREE.MathUtils.clamp(elev + 10, 0.2, 1) * visibility;
    this.sun.intensity = intensity;

    // Sun color: deep orange at low elevation, warm white at noon
    const daySun = new THREE.Color(0xfff2d8);
    const lowFactor = THREE.MathUtils.clamp(1 - elev / 35, 0, 1);
    const dayWarm = daySun.clone().lerp(new THREE.Color(0xffa54e), lowFactor * 0.85);
    const nightSun = new THREE.Color(0x8fa3cc);
    this.sun.color.copy(nightSun.clone().lerp(dayWarm, visibility));

    // Ambient: synced to the same palette and visibility
    const ambColor = typeof pal.ambi === 'string' ? new THREE.Color(pal.ambi) : pal.ambi;
    this.ambient.color.copy(ambColor);
    this.ambient.intensity = pal.ambI * (0.25 + visibility * 0.75);

    // Moon: opposite the sun, blue-tinted low light
    const day = settings.day ?? 1;
    const phase = this._phaseForDay(day);
    this._lastPhase = phase;
    const moonElev = this._moonElevationFor(settings.timeOfDay ?? this._timeOfDay ?? 12);
    const moonVisibility = THREE.MathUtils.smoothstep(moonElev, -5, 6);
    this._lastMoonVisibility = moonVisibility;
    const moonLow = THREE.MathUtils.clamp(1 - moonElev / 35, 0, 1); // low moon dimmer
    const moonI = 0.55 * moonVisibility * phase * (0.7 + 0.3 * moonLow);
    this.moon.intensity = moonI;
    const moonAzim = Math.PI * 0.15 + Math.PI;
    const moonElevRad = THREE.MathUtils.degToRad(Math.max(moonElev, -10));
    const mdx = dist * Math.cos(moonElevRad) * Math.cos(moonAzim);
    const mdy = dist * Math.sin(moonElevRad);
    const mdz = dist * Math.cos(moonElevRad) * Math.sin(moonAzim);
    this.moon.position.set(mdx, mdy, mdz);
    const moonDir = new THREE.Vector3(mdx, mdy, mdz).normalize();
    this._moonDir.copy(moonDir);

    // --- shared lighting (drives every shader) ---
    this.lighting.update({
      elevation: elev,
      visibility,
      sunDir,
      sunColor: typeof pal.sun === 'string' ? new THREE.Color(pal.sun) : pal.sun,
      sunIntensity: settings.sunIntensity ?? 1.4,
      moonDir,
      moonColor: new THREE.Color(0x9fb8e0),
      moonIntensity: moonI,
      moonVisibility: moonVisibility,
      moonPhase: phase,
      day,
    }, dt);
    this.moon.color.copy(new THREE.Color(0x9fb8e0).lerp(new THREE.Color(0xb9cee4), phase * 0.5));

    // Bright stars pulse during the lightning flash (shared uFlash).
    this.nightDome.material.uniforms.uStarBoost.value = this.shared.uFlash.value;

    // Ambient night boost from the moon (blue tint)
    const moonAmb = phase * moonVisibility * 0.30;
    this.ambient.intensity += moonAmb;
    this.ambient.color.lerp(new THREE.Color(0x8fa4d0), moonVisibility * phase * 0.35);

    // Fog blue tint at night from the moon
    this.fogColor.lerp(new THREE.Color(0x1a2440), moonVisibility * phase * 0.5);

    // Moon disc & glow (custom shaders, billboard to camera)
    this.moonMesh.position.copy(moonDir).multiplyScalar(735);
    this.moonGlow.position.copy(moonDir).multiplyScalar(735);
    this.moonMesh.visible = moonVisibility > 0.001;
    this.moonGlow.visible = moonVisibility > 0.001;
    if (this.camera) {
      this.moonMesh.quaternion.copy(this.camera.quaternion);
      this.moonGlow.quaternion.copy(this.camera.quaternion);
    }
    const moonScale = 140 + phase * 55;
    this.moonMesh.scale.set(moonScale, moonScale, 1);
    const moonGlowScale = moonScale * 1.45;
    this.moonGlow.scale.set(moonGlowScale, moonGlowScale, 1);
    this.moonMesh.material.uniforms.uOpacity.value = moonVisibility;
    this.moonMesh.material.uniforms.uPhase.value = phase;
    this.moonMesh.material.uniforms.uCoreColor.value.copy(new THREE.Color(0xf2f7ff));
    this.moonMesh.material.uniforms.uHaloColor.value.copy(new THREE.Color(0x9fb8e0));
    this.moonGlow.material.uniforms.uOpacity.value = moonVisibility * (0.45 + phase * 0.45);
    this.moonGlow.material.uniforms.uCoreSize.value = 0.72;
    this.moonGlow.material.uniforms.uHaloIntensity.value = 0.9;
    this.moonGlow.material.uniforms.uCoreColor.value.copy(new THREE.Color(0xa9c2e8));
    this.moonGlow.material.uniforms.uHaloColor.value.copy(new THREE.Color(0x7fa8d8));

    // Sun disc & glow
    this.sunMesh.position.copy(sunDir).multiplyScalar(735);
    this.glow.position.copy(sunDir).multiplyScalar(735);
    this.sunMesh.visible = discVisibility > 0.001;
    this.sunMat.opacity = 1;
    this.sunMat.transparent = false;
    this.sunMat.depthWrite = false;
    this.sunMat.depthTest = true;
    this.sunMat.color.copy(typeof pal.sun === 'string' ? new THREE.Color(pal.sun) : pal.sun);
    // Deep orange when low
    this.sunMat.color.lerp(new THREE.Color(0xffd08a), THREE.MathUtils.clamp(1 - Math.abs(elev) / 30, 0, 1));

    this._sunDir.copy(sunDir);
    // Sun glow: custom shader billboard
    if (this.camera) this.glow.quaternion.copy(this.camera.quaternion);
    const glowColor = this.sunMat.color.clone();
    const gMat = this.glow.material;
    gMat.uniforms.uOpacity.value = visibility * (0.55 + pal.glow * 0.55);
    gMat.uniforms.uCoreSize.value = 0.72;
    gMat.uniforms.uHaloIntensity.value = 1.05;
    gMat.uniforms.uCoreColor.value.copy(glowColor);
    gMat.uniforms.uHaloColor.value.copy(glowColor);
    const glowScale = 220 + (1 - Math.min(Math.abs(elev) / 30, 1)) * 130;
    this.glow.scale.set(glowScale, glowScale, 1);

    // Volumetric shafts: sun (warm) and moon (blue) beams through the clouds
    const sunShaftOpacity = visibility * (0.55 + pal.glow * 0.65);
    updateShaftCone(this.sunShaft, sunDir, 735, 735);
    updateShaftMaterial(this.sunShaft, { intensity: visibility * 1.5, opacity: Math.min(1.0, sunShaftOpacity + 0.15), streak: 0.95 });
    this.sunShaft.visible = visibility > 0.02;

    const moonShaftOpacity = moonVisibility * (0.45 + phase * 0.55);
    updateShaftCone(this.moonShaft, moonDir, 735, 735);
    updateShaftMaterial(this.moonShaft, { intensity: moonVisibility * 1.35, opacity: Math.min(1.0, moonShaftOpacity + 0.2), streak: 0.85 });
    this.moonShaft.visible = moonVisibility > 0.02 && moonElev > -2;
  }

  getFogColor() {
    return this.fogColor;
  }

  getSunDir() {
    return this._sunDir;
  }

  // Expose lighting sync values for other systems
  getLighting() {
    return { visibility: this._lastVisibility ?? 1, daylight: this._lastVisibility ?? 1, moonVisibility: this._lastMoonVisibility ?? 0, moonPhase: this._lastPhase ?? 1 };
  }

  getMoonDir() {
    return this._moonDir;
  }

  getMoonPhase() {
    return this._lastPhase ?? 1;
  }

  // Moon phase for an ingame day. Day 1 partial, Day 2 first full moon, then a 4-day cycle.
  _phaseForDay(day) {
    const cycle = [0.30, 1.00, 0.70, 0.45];
    return cycle[((day - 1) % 4 + 4) % 4];
  }

  // Moon elevation: rises at 04:30, sets at 01:30 (opposite the sun)
  _moonElevationFor(timeOfDay) {
    const t = ((timeOfDay % 6) + 6) % 6;
    const phase = ((t - 4.5) / 3) * Math.PI; // 0 at 04:30, pi at 01:30
    return Math.sin(phase) * 65;
  }

  // Sun path: rises ~1.5h, sets ~4.5h. Engine day length 6h, max ~65° elevation.
  _elevationFor(timeOfDay) {
    const t = ((timeOfDay % 6) + 6) % 6;
    const phase = ((t - 1.5) / 3) * Math.PI; // 0 at 01:30, π at 04:30
    return Math.sin(phase) * 65;
  }

  update(settings, dt = 0) {
    this._timeOfDay = settings.timeOfDay;
    this._apply(settings, dt);
    if (dt > 0) {
      if (this.shootingStars && this._lastNightFactor > 0.35) {
        const renderer = ctx.renderer;
        const height = renderer?.domElement?.height ?? 1;
        this.shootingStars.update(dt, this.camera?.position ?? null, this._lastNightFactor, height);
      }
      for (const eye of this.eyes) {
        if (eye.blinkT < 0) {
          eye.timer -= dt;
          if (eye.timer <= 0) { eye.blinkT = 0; eye.timer = 8 + Math.random() * 14; }
          eye.blinkOpen = 1;
          eye.mesh.material.uniforms.uFlicker.value = 0;
        } else {
          eye.blinkT += dt;
          if (eye.blinkT >= eye.blinkDur) {
            eye.blinkT = -1;
            eye.blinkOpen = 1;
            eye.mesh.scale.y = eye.baseScale;
            eye.glow.scale.y = eye.baseScale * 1.5;
            eye.mesh.material.uniforms.uFlicker.value = 0;
          } else {
            const open = this._blink(eye, eye.blinkT / eye.blinkDur);
            eye.blinkOpen = open;
            eye.mesh.material.uniforms.uFlicker.value = 1 - open; // 0 open -> 1 closed
          }
        }
      }
    }
  }
}
