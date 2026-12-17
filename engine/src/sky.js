import * as THREE from 'three';

// Sky dome, sun disc, sun glow and global lighting.
// Gradient palette keyframes keyed on sun elevation (degrees) so the sky
// transitions naturally through night -> dawn -> sunrise -> day.
export class Sky {
  constructor(scene) {
    this.scene = scene;
    
    this.ambient = new THREE.AmbientLight(0xbfd6e8, 0.55);
    scene.add(this.ambient);

    this._sunDir = new THREE.Vector3(0, 1, 0);
    this._lastVisibility = 1;
    this.sun = new THREE.DirectionalLight(0xfff2d8, 1.4);
    scene.add(this.sun);
    scene.add(this.sun.target);

    const sunGeo = new THREE.SphereGeometry(45, 32, 32);
    this.sunMat = new THREE.MeshBasicMaterial({ color: 0xffe9b0 });
    this.sunMesh = new THREE.Mesh(sunGeo, this.sunMat);
    this.sunMesh.renderOrder = 11;
    this.sunMesh.frustumCulled = false;
    scene.add(this.sunMesh);

    this.glow = this._makeGlowSprite();
    scene.add(this.glow);

    // Moon: blue-tinted, low light. Phases scale brightness and dark limb.
    this.moon = new THREE.DirectionalLight(0x9fb8e0, 0.0);
    scene.add(this.moon);
    scene.add(this.moon.target);
    this._moonDir = new THREE.Vector3(0, 1, 0);
    this._lastMoonVisibility = 0;
    this._lastPhase = 1;

    // Moon disc: canvas texture drawn per phase (lit fraction + blue tint).
    this.moonCanvas = document.createElement('canvas');
    this.moonCanvas.width = this.moonCanvas.height = 256;
    this.moonTex = new THREE.CanvasTexture(this.moonCanvas);
    this.moonTex.colorSpace = THREE.SRGBColorSpace;
    const moonMat = new THREE.SpriteMaterial({ map: this.moonTex, transparent: true, depthWrite: false, depthTest: true, opacity: 1, blending: THREE.NormalBlending, fog: false });
    this.moonMesh = new THREE.Sprite(moonMat);
    this.moonMesh.scale.set(150, 150, 1);
    this.moonMesh.renderOrder = 11;
    this.moonMesh.frustumCulled = false;
    scene.add(this.moonMesh);

    // Soft blue glow behind the moon (subtle, like sun but blue)
    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = glowCanvas.height = 256;
    const gctx = glowCanvas.getContext('2d');
    const ggrad = gctx.createRadialGradient(128, 128, 4, 128, 128, 128);
    ggrad.addColorStop(0, 'rgba(200, 220, 245, 0.55)');
    ggrad.addColorStop(0.45, 'rgba(170, 195, 230, 0.22)');
    ggrad.addColorStop(1, 'rgba(150, 175, 220, 0)');
    gctx.fillStyle = ggrad;
    gctx.fillRect(0, 0, 256, 256);
    const glowTex = new THREE.CanvasTexture(glowCanvas);
    glowTex.colorSpace = THREE.SRGBColorSpace;
    const glowMat = new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, depthTest: true, opacity: 0, blending: THREE.AdditiveBlending, fog: false });
    this.moonGlow = new THREE.Sprite(glowMat);
    this.moonGlow.renderOrder = 10;
    this.moonGlow.frustumCulled = false;
    this.moonGlow.scale.set(210, 210, 1);
    scene.add(this.moonGlow);


    // Gradient sky dome with a sun glow baked into the horizon.
    this.dome = this._makeDome();
    scene.add(this.dome);

    // Night sky dome: procedural canvas texture, fades in at night.
    this.nightTex = this._makeNightTexture();
    this.nightDome = this._makeNightDome();
    scene.add(this.nightDome);

    // Day-only faint dome: Polaris only; the five eyes are sprites.
    this.dayTex = this._makeDayTexture();
    this.dayDome = this._makeDayDome();
    scene.add(this.dayDome);

    // Five full-color eye sprites in the sky (replacing the old beige discs).
    // The middle eye is the most vivid; each eye has its own hue.
    this.eyes = [];
    const eyeSpecs = [
      { az: 0.00, el: 0.62, r: 92,  color: '#ffb02e' },
      { az: 1.25, el: 0.74, r: 68,  color: '#2dd4bf' },
      { az: 2.50, el: 0.58, r: 110, color: '#a78bfa' },
      { az: 3.75, el: 0.70, r: 62,  color: '#fb7185' },
      { az: 4.75, el: 0.60, r: 84,  color: '#4ade80' },
    ];
    for (const spec of eyeSpecs) {
      const tex = this._makeEyeTexture(spec.color);
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: true, opacity: 1, blending: THREE.NormalBlending, fog: false });
      const sprite = new THREE.Sprite(mat);
      sprite.scale.set(spec.r, spec.r, 1);
      sprite.renderOrder = 11;
      sprite.frustumCulled = false;
      const dir = new THREE.Vector3(Math.cos(spec.el) * Math.cos(spec.az), Math.sin(spec.el), Math.cos(spec.el) * Math.sin(spec.az)).normalize();
      sprite.position.copy(dir).multiplyScalar(735);
      scene.add(sprite);
      this.eyes.push({ sprite, baseScale: spec.r, timer: 6 + Math.random() * 10, blinkT: -1, blinkDur: 0.25 });
    }
    this._eyeBlinkTime = 0;

    this.fogColor = new THREE.Color(0x87b5cf);
    this.background = new THREE.Color(0x7fb2d9);
    scene.background = this.background;

    this._apply({ sunIntensity: 1.4, timeOfDay: 5.5, fogDensity: 0.012, timeSpeed: 0 });
  }

  // Polaris: bright, soft glow, four-point glint, fixed just under the zenith.
  _drawPolaris(ctx, W, H) {
    const px = W * 0.5, py = H * 0.12;
    const K = W / 8192;
    const pg = ctx.createRadialGradient(px, py, 0, px, py, 200 * K);
    pg.addColorStop(0, 'rgba(255, 235, 190, 0.9)');
    pg.addColorStop(0.18, 'rgba(255, 220, 160, 0.4)');
    pg.addColorStop(0.5, 'rgba(180, 210, 255, 0.14)');
    pg.addColorStop(1, 'rgba(180, 210, 255, 0)');
    ctx.fillStyle = pg;
    ctx.beginPath(); ctx.arc(px, py, 200 * K, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff8ec';
    ctx.beginPath(); ctx.arc(px, py, 10.4 * K, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255, 245, 225, 0.6)';
    ctx.lineWidth = 4.4 * K;
    ctx.beginPath();
    ctx.moveTo(px - 64 * K, py); ctx.lineTo(px + 64 * K, py);
    ctx.moveTo(px, py - 64 * K); ctx.lineTo(px, py + 64 * K);
    ctx.stroke();
  }

  // Day texture: transparent background, only Polaris; the five eyes are sprites.
  _makeDayTexture() {
    const W = 4096, H = 2048;
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    this._drawPolaris(ctx, W, H);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = 8;
    return tex;
  }


  // Draw a full-color eye: colored sclera ellipse + star pupil.
  _makeEyeTexture(color) {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    const cx = size / 2, cy = size / 2;
    // outer glow
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, size / 2);
    glow.addColorStop(0, color + '55');
    glow.addColorStop(0.55, color + '22');
    glow.addColorStop(1, color + '00');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);
    // sclera ellipse (full color)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.18);
    ctx.beginPath();
    ctx.ellipse(0, 0, size * 0.40, size * 0.28, 0, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = size * 0.05;
    ctx.strokeStyle = 'rgba(24, 20, 28, 0.85)';
    ctx.stroke();
    // faint highlight band
    ctx.beginPath();
    ctx.ellipse(0, -size * 0.08, size * 0.30, size * 0.10, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.fill();
    ctx.restore();
    // star pupil (dark, four-point sparkle)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    const rays = 4, inner = size * 0.055, outer = size * 0.20;
    for (let i = 0; i < rays * 2; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const a = (i / (rays * 2)) * Math.PI * 2 - Math.PI / 2;
      const px = Math.cos(a) * r, py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    const starGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, outer);
    starGrad.addColorStop(0, 'rgba(12, 10, 22, 0.98)');
    starGrad.addColorStop(0.8, 'rgba(12, 10, 22, 0.9)');
    starGrad.addColorStop(1, 'rgba(20, 16, 30, 0.75)');
    ctx.fillStyle = starGrad;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.stroke();
    // tiny bright tip
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(0, 0, size * 0.035, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // Blink animation for one eye (0 = open, 1 = closed).
  _blink(eye, progress) {
    const open = 1 - Math.sin(Math.min(progress, 1) * Math.PI); // 1 -> 0 -> 1
    const s = eye.baseScale * (0.10 + 0.90 * Math.max(0, open));
    eye.sprite.scale.set(eye.baseScale, s, 1);
  }

  _makeGlowSprite() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(128, 128, 4, 128, 128, 128);
    grad.addColorStop(0, 'rgba(255,240,200,0.95)');
    grad.addColorStop(0.25, 'rgba(255,214,150,0.5)');
    grad.addColorStop(0.6, 'rgba(255,180,100,0.18)');
    grad.addColorStop(1, 'rgba(255,170,90,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: true, opacity: 1, blending: THREE.AdditiveBlending, fog: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(240, 240, 1);
    sprite.renderOrder = 12;
    return sprite;
  }

  // Procedural night-sky texture: higher resolution, denser star field,
  // and a proper Milky-Way band (dense, thin, slightly clumpy).
  _makeNightTexture() {
    const W = 4096, H = 2048;
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    const K = W / 8192;

    // Vertical gradient: zenith (top) dark navy/indigo, violet horizon band at v=0.5.
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0.0, '#03050f');
    grad.addColorStop(0.30, '#060a1c');
    grad.addColorStop(0.44, '#0e1530');
    grad.addColorStop(0.5, '#1e1d44');    // horizon violet band
    grad.addColorStop(0.60, '#0d1428');
    grad.addColorStop(1.0, '#04060f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Fine vertical noise / dither to avoid banding
    for (let i = 0; i < 900; i++) {
      const x = Math.random() * W;
      const y = Math.random() * H * 0.62;
      ctx.fillStyle = `rgba(${Math.random() > 0.5 ? '140,160,215' : '90,110,165'}, ${0.02 + Math.random() * 0.03})`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Milky Way: dense, thin, slightly clumpy band along a diagonal arc.
    const mw = { x: W * 0.5, y: H * 0.30, rot: -0.38 };
    ctx.save();
    ctx.translate(mw.x, mw.y);
    ctx.rotate(mw.rot);
    // dense tiny points along the band, denser toward the galactic core
    for (let i = 0; i < 2200; i++) {
      const t = Math.random();
      const x = (t - 0.5) * W * 0.86;
      const spread = (36 + Math.sin(t * 3.1) * 28 + Math.random() * 48) * K;
      const y = Math.sin(t * 7.0) * 90 * K + (Math.random() - 0.5) * 2 * spread;
      const core = 1 - Math.abs(t - 0.58) / 0.42;
      const a = (0.06 + core * 0.34) * (0.5 + Math.random() * 0.5);
      const r = (2.0 + core * 5.2 + Math.random() * 2.4) * K;
      const col = ['#cfd6ee', '#e8d9cf', '#c4d4f0'][(Math.random() * 3) | 0];
      ctx.globalAlpha = a;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // clumpy bright core near t≈0.5
    for (let i = 0; i < 60; i++) {
      const x = W * 0.86 * (0.42 + Math.random() * 0.3 - 0.21);
      const y = (Math.random() - 0.5) * 110 * K;
      const r = (8 + Math.random() * 24) * K;
      const a = 0.05 + Math.random() * 0.12;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(205,215,240,${a})`);
      g.addColorStop(1, 'rgba(205,215,240,0)');
      ctx.globalAlpha = 1;
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;

    // Soft nebula-ish patches: 8 richer, with slightly stronger edges.
    const nebulae = [
      { x: 0.14, y: 0.26, r: 65, color: 'rgba(150, 90, 170, 0.22)' },
      { x: 0.38, y: 0.55, r: 55, color: 'rgba(90, 145, 175, 0.18)' },
      { x: 0.68, y: 0.20, r: 70, color: 'rgba(185, 100, 150, 0.17)' },
      { x: 0.82, y: 0.48, r: 50, color: 'rgba(110, 95, 185, 0.16)' },
      { x: 0.28, y: 0.36, r: 40, color: 'rgba(130, 160, 190, 0.13)' },
      { x: 0.52, y: 0.70, r: 38, color: 'rgba(150, 110, 160, 0.11)' },
      { x: 0.90, y: 0.34, r: 48, color: 'rgba(80, 140, 150, 0.13)' },
      { x: 0.43, y: 0.17, r: 38, color: 'rgba(170, 130, 150, 0.12)' },
    ];
    for (const nb of nebulae) {
      const cx = nb.x * W, cy = nb.y * H;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, nb.r);
      g.addColorStop(0, nb.color);
      g.addColorStop(0.6, nb.color.replace(/0\.[0-9]+/, '0.05'));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx, cy, nb.r, 0, Math.PI * 2); ctx.fill();
    }

    // Star field: ~1800 stars, faint/medium/bright, white/warm/pale blue.
    const starColors = ['#ffffff', '#ffe9c8', '#cfe0ff', '#ffffff', '#ffe9c8', '#cfe0ff', '#ffd9a0', '#ffffff', '#cfe0ff', '#ffe9c8'];
    for (let i = 0; i < 1800; i++) {
      const u = Math.random();
      const v = Math.pow(Math.random(), 0.7);
      const x = u * W;
      const y = H - v * H;
      if (y > H * 0.64) continue;      // keep below-horizon dark
      const mag = Math.random();
      const r = (mag > 0.88 ? 5.2 : mag > 0.55 ? 3.2 : 2.0) * K;
      const a = mag > 0.88 ? 0.95 : mag > 0.55 ? 0.65 : 0.35;
      const col = starColors[(Math.random() * starColors.length) | 0];
      ctx.globalAlpha = a;
      ctx.fillStyle = col;
      // Wrap near-edge stars so the RepeatWrapping seam doesn't cut them off.
      for (const dx of [0, -W, W]) {
        if (x + dx < -r || x + dx > W + r) continue;
        ctx.beginPath();
        ctx.arc(x + dx, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Bright sparkle stars with faint halo
    for (let i = 0; i < 60; i++) {
      const x = Math.random() * W;
      const y = Math.random() * H * 0.55;
      const haloR = (24 + Math.random() * 28) * K;
      // Wrap edge-crossing halos so the seam stays seamless.
      for (const dx of [0, -W, W]) {
        if (x + dx < -haloR || x + dx > W + haloR) continue;
        const g = ctx.createRadialGradient(x + dx, y, 0, x + dx, y, haloR);
        g.addColorStop(0, 'rgba(255, 240, 215, 0.5)');
        g.addColorStop(0.4, 'rgba(220, 230, 255, 0.18)');
        g.addColorStop(1, 'rgba(220, 230, 255, 0)');
        ctx.globalAlpha = 1;
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(x + dx, y, haloR, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff6e8';
        ctx.globalAlpha = 0.9;
        ctx.beginPath(); ctx.arc(x + dx, y, 3.8 * K, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    this._drawPolaris(ctx, W, H);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = 8;
    return tex;
  }
  _makeNightDome() {
    const geo = new THREE.SphereGeometry(780, 64, 48);
    const mat = new THREE.MeshBasicMaterial({ map: this.nightTex, side: THREE.BackSide, depthWrite: false, transparent: true, opacity: 0, fog: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 9;
    mesh.frustumCulled = false;
    return mesh;
  }

  _makeDayDome() {
    const geo = new THREE.SphereGeometry(780, 64, 48);
    const mat = new THREE.MeshBasicMaterial({ map: this.dayTex, side: THREE.BackSide, depthWrite: false, transparent: true, opacity: 0, fog: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 9;
    mesh.frustumCulled = false;
    return mesh;
  }

  _makeDome() {
    const geo = new THREE.SphereGeometry(780, 32, 24);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      transparent: true,
      opacity: 1.0,
      uniforms: {
        uZenith: { value: new THREE.Color(0x7fb2d9) },
        uHorizon: { value: new THREE.Color(0xcfe3f0) },
        uBelow: { value: new THREE.Color(0x0b1530) },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunColor: { value: new THREE.Color(0xffb36b) },
        uGlow: { value: 0.0 },
        uGlowSpread: { value: 1.6 },
        uOpacity: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uBelow;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uGlow;
        uniform float uGlowSpread;
        uniform float uOpacity;
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          // Vertical gradient: zenith at top, horizon at 0, below-horizon dark.
          float t = pow(clamp(h, 0.0, 1.0), 0.55);
          vec3 col = mix(uHorizon, uZenith, t);
          if (h < 0.0) col = mix(uHorizon, uBelow, clamp(-h * 4.5, 0.0, 1.0));
          // Sun glow: bright radial halo around the sun direction.
          float cosAngle = dot(d, normalize(uSunDir));
          float halo = pow(clamp(cosAngle, 0.0, 1.0), uGlowSpread);
          float wide = pow(clamp(cosAngle, 0.0, 1.0), 3.0) * 0.45;
          // Stronger glow right at the horizon band (sunrise/sunset).
          float band = 1.0 - clamp(abs(h) / 0.45, 0.0, 1.0);
          col += uSunColor * (halo * 1.15 + wide) * (0.35 + band * 1.1) * uGlow;
          gl_FragColor = vec4(col, uOpacity);
        }
      `,
    });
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

  _apply(settings) {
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

    // Night sky dome fades in as the sun sinks below the horizon.
    this.nightDome.material.opacity = nightFactor;
    this.nightDome.visible = nightFactor > 0.001;

    // Only Polaris + the five accretion discs stay faintly visible by day.
    this.dayDome.material.opacity = Math.max(nightFactor, 0.16);
    this.dayDome.visible = true;
    for (const eye of this.eyes) {
      eye.sprite.material.opacity = Math.max(nightFactor, 0.22);
      eye.sprite.visible = true;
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
    this.moon.color.copy(new THREE.Color(0x9fb8e0).lerp(new THREE.Color(0xb9cee4), phase * 0.5));

    // Ambient night boost from the moon (blue tint)
    const moonAmb = phase * moonVisibility * 0.30;
    this.ambient.intensity += moonAmb;
    this.ambient.color.lerp(new THREE.Color(0x8fa4d0), moonVisibility * phase * 0.35);

    // Fog blue tint at night from the moon
    this.fogColor.lerp(new THREE.Color(0x1a2440), moonVisibility * phase * 0.5);

    // Moon disc & glow
    this._drawMoonTexture(phase, this.background);
    this.moonMesh.position.copy(moonDir).multiplyScalar(735);
    this.moonGlow.position.copy(moonDir).multiplyScalar(735);
    this.moonMesh.visible = moonVisibility > 0.001;
    this.moonGlow.visible = moonVisibility > 0.001;
    this.moonMesh.material.opacity = 1;
    const moonScale = 140 + phase * 55;
    this.moonMesh.scale.set(moonScale, moonScale, 1);
    const moonGlowScale = moonScale * 0.78;
    this.moonGlow.scale.set(moonGlowScale, moonGlowScale, 1);
    this.moonGlow.material.opacity = moonVisibility * (0.25 + phase * 0.5);

    // Sun disc & glow (visible only above horizon)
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
    this.glow.material.opacity = visibility * (0.55 + pal.glow * 0.55);
    // Glow sprite tint follows sun color
    const glowColor = this.sunMat.color.clone();
    this.glow.material.color = glowColor;
    const glowScale = 220 + (1 - Math.min(Math.abs(elev) / 30, 1)) * 130;
    this.glow.scale.set(glowScale, glowScale, 1);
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

  // Draw the moon disc for a given phase (0..1). Blue-tinted lit limb.
  _drawMoonTexture(phase, skyColor = null) {
    const c = this.moonCanvas, ctx = c.getContext('2d');
    const r = 104, cx = 128, cy = 128;
    ctx.clearRect(0, 0, c.width, c.height);
    // Lit limb with a soft radial gradient (shinier, subtle crater-free)
    const grad = ctx.createRadialGradient(cx, cy, r * 0.05, cx, cy, r);
    grad.addColorStop(0, '#f2f7ff');
    grad.addColorStop(0.75, '#dfe9f6');
    grad.addColorStop(1, '#b9c6da');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    // Dark part revealed by the phase (single offset disk = crescent), clipped to the lit limb
    const p = Math.max(0, Math.min(1, phase));
    const dark = 1 - p;
    if (dark > 0.001) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.clip();
      const off = dark * 1.5 * r;
      ctx.beginPath();
      ctx.arc(cx - off, cy, r + 2, 0, Math.PI * 2);
      ctx.fillStyle = '#0d1626';
      ctx.fill();
      ctx.restore();
    }
    this.moonTex.needsUpdate = true;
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
    this._apply(settings);
    if (dt > 0) {
      this._eyeBlinkTime += dt;
      for (const eye of this.eyes) {
        if (eye.blinkT < 0) {
          eye.timer -= dt;
          if (eye.timer <= 0) { eye.blinkT = 0; eye.timer = 8 + Math.random() * 14; }
        } else {
          eye.blinkT += dt;
          if (eye.blinkT >= eye.blinkDur) { eye.blinkT = -1; eye.sprite.scale.y = eye.baseScale; }
          else this._blink(eye, eye.blinkT / eye.blinkDur);
        }
      }
    }
  }
}
