/* ====================================================================
   Skills — 3D skill trees floating above the mana-god eyes in the sky.
   Each eye gets a tree: the eye disc is the root (bottom), two branches
   going upward into the sky (one left, one right), with one passive and
   one active upgrade per branch. Nodes are billboard planes that always
   face the camera, so the tree reads clearly from any angle.
   Nodes are clickable: the selected node highlights and a small HTML panel shows its name/type/description. Passives cost 2 lvl points, actives cost 3 lvl points; unlocked skills can be dragged into the hotbar and used.
   ==================================================================== */
import * as THREE from 'three';
import { ctx, state } from './state.js';
import { FLAME_WALL_COOLDOWN, FLAME_WALL_DAMAGE, flameWallMaxLength } from './state.js';

/* ---- data: 5 eye trees, 4 upgrades each (2 passive + 2 active) ---- */
const EYE_SKILL_DEFS = [
  { key: 'fire', name: 'Fire Eye', color: '#ff5a1f', halo: '#ffb64a' },
  { key: 'frost', name: 'Frost Eye', color: '#4db8ff', halo: '#a5e2ff' },
  { key: 'arcane', name: 'Arcane Eye', color: '#b06ee0', halo: '#e0b3ff' },
  { key: 'nature', name: 'Nature Eye', color: '#3ee06a', halo: '#a6ff8a' },
  { key: 'holy', name: 'Holy Eye', color: '#ffd34d', halo: '#ffe98f' },
];

const BRANCH_NODES = [
  { branch: 'left', type: 'passive', level: 1 },
  { branch: 'left', type: 'active', level: 2 },
  { branch: 'right', type: 'passive', level: 1 },
  { branch: 'right', type: 'active', level: 2 },
];

const SKILL_NAMES = {
  fire: ['Emberflow', 'Inferno', 'Cinder Blessing', 'Flame Wall'],
  frost: ['Cryo Veil', 'Frost Nova', 'Chill Aura', 'Glacial Ward'],
  arcane: ['Arcanic Flow', 'Mana Burst', 'Eye-Lash', 'Eyefall'],
  nature: ['Verdant Grace', 'Thorn Grasp', 'Bloom', 'Emerald Surge'],
  holy: ['Radiant Aegis', 'Divine Judgment', 'Luminous Pulse', 'Light Cascade'],
};
const SKILL_DESCS = {
  fire: [
    'Passive — your attacks ignite the foe, dealing ongoing burn damage.',
    'Active — a roaring blaze erupts on the battlefield, searing everything nearby.',
    'Passive — a warm ember aura shields you from the cold of the world.',
    'Active — choose 2 points on the ground and create a wall of fire dealing damage.',
  ],
  frost: [
    'Passive — a frost veil slows and chills foes who close in on you.',
    'Active — a burst of frost radiates outward, freezing nearby enemies.',
    'Passive — a chill aura empowers your defense against frost and cold.',
    'Active — a ward of ice that protects you from shattering blows.',
  ],
  arcane: [
    'Passive — mana flows through your movements, quickening your casting.',
    'Active — a burst of arcane light discharges from your hand, searing foes.',
    'Passive — your gaze bends enemies toward you with an eye-lash of force.',
    'Active — a falling rain of mana sparks that illuminates the battlefield.',
  ],
  nature: [
    'Passive — verdant grace lets your tread restore a touch of vitality.',
    'Active — roots lash outward, grabbing nearby enemies in living thorns.',
    'Passive — a blooming aura softens your armor and heals you slowly.',
    'Active — emerald surge: a sudden burst of life that feeds your growth.',
  ],
  holy: [
    'Passive — radiant aegis shields you from weakening attacks.',
    'Active — a divine judgment beam smites whoever lingers too long.',
    'Passive — a luminous pulse wards you against dark and hostile tides.',
    'Active — light cascade: a beam of holy light pours over the battlefield.',
  ],
};

function buildNodeData() {
  // Order in BRANCH_NODES: left passive (0), left active (1), right passive (2), right active (3)
  const perEye = {};
  EYE_SKILL_DEFS.forEach((eye, i) => {
    const names = SKILL_NAMES[eye.key];
    const descs = SKILL_DESCS[eye.key];
    perEye[eye.key] = BRANCH_NODES.map((bn, j) => ({
      id: `${eye.key}-${bn.branch}-${bn.type}-${bn.level}`,
      name: names[j],
      desc: descs[j],
      type: bn.type,
      branch: bn.branch,
      level: bn.level,
      color: eye.color,
      halo: eye.halo,
    }));
  });
  return perEye;
}
const NODE_DATA = buildNodeData();

/* ---- icon / cost / unlock state ----
 * Passives cost 2 lvl points, actives cost 3. Flame Wall is the fire-right-active node. */
/* ---- Flame Wall dynamic description (current int, cooldown, damage) ---- */
function flameWallDesc() {
  const int = state.playerStats?.intelligence ?? 1;
  const maxLen = flameWallMaxLength();
  return `Active — choose 2 points on the ground and create a wall of fire dealing damage. Max length: ${maxLen} units (int ${int} × 0.5, capped 10) · ${FLAME_WALL_COOLDOWN}s cooldown · ${FLAME_WALL_DAMAGE} damage`;
}

const SKILL_ICONS = {
  fire: '🔥', frost: '❄', arcane: '✦', nature: '🌿', holy: '☀',
};
function skillCostFor(node) { return node.type === 'passive' ? 2 : 3; }

function isSkillUnlocked(id) { return !!state.unlockedSkills[id]; }

function unlockSkillNode(node) {
  if (isSkillUnlocked(node.id)) return false;
  const cost = skillCostFor(node);
  if (state.playerLvlPoints < cost) return false;
  state.playerLvlPoints -= cost;
  state.unlockedSkills[node.id] = true;
  return true;
}

// List of unlocked skill nodes (id, name, desc, type, branch, level, eye, color, icon)
function unlockedSkillsList() {
  const out = [];
  for (const key of Object.keys(NODE_DATA)) {
    for (const node of NODE_DATA[key]) {
      if (isSkillUnlocked(node.id)) {
        out.push({ id: node.id, name: node.name, desc: node.id === 'fire-right-active-2' ? flameWallDesc() : node.desc, type: node.type, branch: node.branch, level: node.level, eye: key, color: node.color, icon: SKILL_ICONS[key] || '✦' });
      }
    }
  }
  return out;
}

export function skillCost(id) { const node = (NODE_DATA[id.split('-')[0]] || []).find(n => n.id === id); return node ? skillCostFor(node) : 0; }
export function isUnlocked(id) { return !!state.unlockedSkills[id]; }
export function unlockSkill(id) {
  const node = (NODE_DATA[id.split('-')[0]] || []).find(n => n.id === id);
  if (!node) return false;
  return unlockSkillNode(node);
}
export function unlockedSkills() { return unlockedSkillsList(); }
export function skillIcon(id) { const eye = (id || '').split('-')[0]; return SKILL_ICONS[eye] || '✦'; }


/* ---- per-node canvas textures (glyph + label) ---- */
const glyphCache = {};
function makeGlyphTexture(color, type) {
  const key = `${color}-${type}`;
  if (glyphCache[key]) return glyphCache[key];
  const S = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const g = canvas.getContext('2d');
  const cx = S / 2, cy = S / 2;
  const c = new THREE.Color(color);
  const rgb = `${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)}`;
  // radial halo
  const grad = g.createRadialGradient(cx, cy, 4, cx, cy, S * 0.48);
  grad.addColorStop(0, `rgba(${rgb},0.9)`);
  grad.addColorStop(0.45, `rgba(${rgb},0.38)`);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  g.strokeStyle = `rgba(${rgb},1)`;
  g.fillStyle = `rgba(${rgb},1)`;
  g.lineWidth = 3;
  g.lineCap = 'round';
  if (type === 'passive') {
    // crescent + small diamond core (still glowing)
    g.beginPath();
    g.arc(cx, cy, S * 0.20, 0, Math.PI * 2);
    g.stroke();
    g.save();
    g.translate(cx, cy);
    g.rotate(Math.PI / 4);
    g.fillRect(-S * 0.07, -S * 0.07, S * 0.14, S * 0.14);
    g.restore();
  } else {
    // 4-ray star burst
    for (let i = 0; i < 4; i++) {
      const ang = i * Math.PI / 2;
      const dx = Math.cos(ang), dy = Math.sin(ang);
      g.beginPath();
      g.moveTo(cx - dx * S * 0.06, cy - dy * S * 0.06);
      g.lineTo(cx + dx * S * 0.4, cy + dy * S * 0.4);
      g.stroke();
      g.beginPath();
      g.arc(cx + dx * S * 0.4, cy + dy * S * 0.4, S * 0.05, 0, Math.PI * 2);
      g.fill();
    }
    g.beginPath();
    g.arc(cx, cy, S * 0.10, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  glyphCache[key] = tex;
  return tex;
}

function makeLabelTexture(name, type, color) {
  const c = new THREE.Color(color);
  const rgb = `${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)}`;
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = 64;
  const g = canvas.getContext('2d');
  g.fillStyle = `rgba(${rgb},1)`;
  g.strokeStyle = `rgba(${rgb},0.9)`;
  g.lineWidth = 2;
  // top-left pill tag: type
  g.beginPath();
  const tag = type === 'active' ? 'ACTIVE' : 'PASSIVE';
  g.roundRect(6, 6, 92, 30, 8);
  g.fill();
  g.fillStyle = '#0e0a12';
  g.font = 'bold 15px monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(tag, 52, 21);
  // name
  g.fillStyle = 'rgba(255,255,255,0.96)';
  g.font = 'bold 17px Georgia, serif';
  g.textAlign = 'left';
  g.fillText(name, 104, 21);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ---- build one tree for an eye ---- */
function buildSkillTree(eyeIndex, ctx) {
  const eye = ctx.sky.eyes[eyeIndex];
  if (!eye) return null;
  const r = eye.baseScale;
  const def = EYE_SKILL_DEFS[eyeIndex];
  const nodes = NODE_DATA[def.key];
  const group = new THREE.Group();
  group.renderOrder = 12;
  group.visible = false;
  group.position.copy(eye.mesh.position);
  group.frustumCulled = false;

  const glyphColor = def.color;
  const labelColor = def.halo;
  const nodeObjs = [];
  // root marker (small bright dot just above the eye disc)
  const rootTex = makeGlyphTexture(glyphColor, 'active');
  const rootMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: rootTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, depthTest: false, opacity: 0.55 })
  );
  rootMesh.scale.set(r * 0.26, r * 0.26, 1);
  rootMesh.position.set(0, r * 0.34, 0);
  rootMesh.renderOrder = 12;
  rootMesh.userData = { id: 'root', name: def.name, type: 'root', desc: 'The root of the ' + def.name + ' tree.' };
  group.add(rootMesh);

  // branch line art: thin glowing strands from the root to each branch
  const lineMat = new THREE.LineBasicMaterial({ color: new THREE.Color(glyphColor), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
  for (const sign of [-1, 1]) {
    const lower = new THREE.Vector3(sign * r * 0.42, r * 0.78, 0);
    const upper = new THREE.Vector3(sign * r * 0.56, r * 1.42, 0);
    const points = [new THREE.Vector3(0, r * 0.34, 0), lower, upper];
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), lineMat);
    line.renderOrder = 12;
    line.frustumCulled = false;
    group.add(line);
  }

  // nodes: left passive lower-left, left active upper-left, right passive lower-right, right active upper-right
  for (const nd of nodes) {
    const sign = nd.branch === 'left' ? -1 : 1;
    const lowerY = 0.78;
    const upperY = 1.42;
    const x = sign * (nd.type === 'passive' ? 0.42 : 0.56) * r;
    const y = (nd.type === 'passive' ? lowerY : upperY) * r;
    const glyph = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: makeGlyphTexture(glyphColor, nd.type), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, depthTest: false })
    );
    const size = nd.type === 'active' ? 0.40 : 0.32;
    glyph.scale.set(size * r, size * r, 1);
    glyph.position.set(x, y, 0);
    glyph.renderOrder = 12;
    glyph.userData = { id: nd.id, type: nd.type, branch: nd.branch, name: nd.name, desc: nd.desc, eyeIndex };
    group.add(glyph);

    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: makeLabelTexture(nd.name, nd.type, glyphColor), transparent: true, depthWrite: false, depthTest: false, opacity: 0.9 })
    );
    label.scale.set(0.52 * r, 0.13 * r, 1);
    label.position.set(x, y + size * r * 1.05, 0);
    label.renderOrder = 12;
    group.add(label);

    nodeObjs.push({ ...nd, mesh: glyph, labelMesh: label, x, y, baseSize: size * r, labelH: 0.13 * r });
  }

  ctx.scene.add(group);
  return {
    group,
    eyeIndex,
    eye,
    r,
    nodes: nodeObjs,
    def,
    eyeName: def.name,
    rootMesh,
  };
}

let trees = [];
let selected = null;       // { tree, node }
let panelEl = null;

function ensurePanel() {
  if (panelEl) return panelEl;
  panelEl = document.createElement('div');
  panelEl.id = 'skill-panel';
  panelEl.className = 'skill-panel';
  panelEl.innerHTML = '<div class="skill-panel-head">✦</div><div class="skill-panel-name"></div><div class="skill-panel-type"></div><div class="skill-panel-desc"></div><div class="skill-panel-cost"></div><button class="skill-panel-unlock" type="button">Unlock</button>';
  panelEl.style.display = 'none';
  document.body.appendChild(panelEl);
  return panelEl;
}

export function initSkillTrees(ctx) {
  if (!ctx.sky || !Array.isArray(ctx.sky.eyes)) return null;
  trees = ctx.sky.eyes.map((_, i) => buildSkillTree(i, ctx)).filter(Boolean);
  ensurePanel();
  return trees;
}

/* ---- visibility per lvl focus ---- */
export function updateSkillTrees(lvlFocus, dt) {
  const visibleIdx = (state.lvlMode && lvlFocus > 0) ? lvlFocus - 1 : -1;
  for (const tree of trees) {
    const show = (tree.eyeIndex === visibleIdx);
    tree.group.visible = show;
    if (!show || !ctx.camera) {
      if (tree.eye) tree.group.position.copy(tree.eye.mesh.position);
      continue;
    }
    tree.group.position.copy(tree.eye.mesh.position);
    tree.group.quaternion.copy(ctx.camera.quaternion);
    // gentle pulse on glyphs + label breathing
    const t = performance.now() / 1000;
    for (const nd of tree.nodes) {
      const s = nd.baseSize * (1.0 + 0.07 * Math.sin(t * 2.4 + nd.x * 2.0 + nd.y));
      nd.mesh.scale.set(s, s, 1);
      nd.labelMesh.scale.set(0.52 * tree.r * (1 + 0.05 * Math.sin(t * 1.8 + nd.x)), 0.13 * tree.r, 1);
    }
  }
  // selection highlight
  if (selected && selected.tree.group.visible) {
    const sel = selected.node;
    const s = sel.baseSize * 1.45;
    sel.mesh.scale.set(s, s, 1);
  }
}

/* ---- click handling (call from the lvl-mode mousedown) ---- */
const raycaster = new THREE.Raycaster();
function nodeMeshList(tree) {
  return tree.nodes.map(n => n.mesh);
}

export function handleSkillClick(clientX, clientY, lvlFocus) {
  if (!state.lvlMode || !lvlFocus || lvlFocus <= 0) return false;
  const visibleIdx = lvlFocus - 1;
  const tree = trees.find(t => t.eyeIndex === visibleIdx);
  if (!tree || !tree.group.visible) return false;
  const ndc = new THREE.Vector2((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, ctx.camera);
  const meshes = [...nodeMeshList(tree), tree.rootMesh];
  const hits = raycaster.intersectObjects(meshes, false);
  if (!hits.length) {
    // clicking empty sky: deselect
    selected = null;
    updatePanel();
    return true;
  }
  const hitMesh = hits[0].object;
  if (hitMesh === tree.rootMesh) {
    selected = { tree, node: { name: tree.def.name, type: 'root', desc: 'The root of the ' + tree.def.name + ' tree.', mesh: hitMesh, baseSize: tree.r * 0.26, id: 'root' } };
    updatePanel();
    return true;
  }
  const nd = tree.nodes.find(n => n.mesh === hitMesh);
  if (!nd) return false;
  selected = { tree, node: nd };
  updatePanel();
  return true;
}


function updatePanel() {
  const el = ensurePanel();
  if (!selected || !selected.tree || !selected.tree.group.visible) {
    el.style.display = 'none';
    return;
  }
  const p = selected.node;
  const v = p.mesh.getWorldPosition(new THREE.Vector3()).project(ctx.camera);
  const x = (v.x * 0.5 + 0.5) * window.innerWidth;
  const y = (-v.y * 0.5 + 0.5) * window.innerHeight;
  const head = el.querySelector('.skill-panel-head');
  const name = el.querySelector('.skill-panel-name');
  const type = el.querySelector('.skill-panel-type');
  const desc = el.querySelector('.skill-panel-desc');
  head.textContent = `✦ ${selected.tree.eyeName} ✦`;
  name.textContent = p.name;
  type.textContent = p.type.toUpperCase() + ' · ' + selected.tree.def.key.toUpperCase();
  type.style.color = p.type === 'active' ? '#ffe98f' : (p.type === 'root' ? '#f4ecff' : '#9fd8a0');
  desc.textContent = p.id === 'fire-right-active-2' ? flameWallDesc() : p.desc;
  const costRow = el.querySelector('.skill-panel-cost');
  const unlockBtn = el.querySelector('.skill-panel-unlock');
  const isRoot = p.type === 'root';
  const unlocked = !isRoot && isSkillUnlocked(p.id);
  const cost = !isRoot ? skillCostFor(p) : 0;
  if (isRoot) {
    costRow.textContent = '';
    unlockBtn.style.display = 'none';
  } else if (unlocked) {
    costRow.textContent = '✦ Unlocked';
    unlockBtn.style.display = 'none';
  } else {
    costRow.textContent = `${p.type === 'passive' ? 'Passive' : 'Active'} · ${cost} lvl points`;
    unlockBtn.style.display = '';
    unlockBtn.textContent = `Unlock (${cost} pts)`;
    unlockBtn.disabled = state.playerLvlPoints < cost;
    unlockBtn.onclick = () => {
      if (unlockSkillNode(p)) {
        // clear selection-highlight state and refresh panel
        updatePanel();
      }
    };
  }
  const mw = window.innerWidth, mh = window.innerHeight;
  el.style.left = Math.max(120, Math.min(mw - 220, x)) + 'px';
  el.style.top = Math.max(30, Math.min(mh - 60, y - 30)) + 'px';
  el.style.display = 'block';
}

export function hideSkillPanel() {
  selected = null;
  const el = ensurePanel();
  el.style.display = 'none';
}

// Per-frame HTML panel placement (called each lvl-mode update)
export function updateSkillPanel() {
  if (selected) updatePanel();
}

export function clearSkillTreesSelection() {
  selected = null;
  hideSkillPanel();
}

export function hideAllTrees(ctx) {
  selected = null;
  for (const tree of trees) tree.group.visible = false;
  const el = ensurePanel();
  el.style.display = 'none';
}
