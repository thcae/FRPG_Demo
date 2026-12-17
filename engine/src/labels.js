/* ====================================================================
    Labels — level + small HP bar above NPCs/enemies within LABEL_RANGE.
    DOM overlays projected from 3D world positions.
    NPC heads carry an icon: a gold coin over shops, and a "?"/"!" over
    questgivers — yellow when something is available, green when the
    player is fully engaged (quests in progress) or everything is claimable.
    ==================================================================== */
import * as THREE from 'three';
import { ctx, state } from './state.js';
import { questComplete, normalizeQuest } from './quests.js';

export const LABEL_RANGE = 25;

const tmp = new THREE.Vector3();

function makeLabelEl() {
  const el = document.createElement('div');
  el.className = 'entity-label';
  el.innerHTML = '<div class="el-icon"></div><div class="el-lvl">Lv 1</div><div class="el-bar"><div class="el-fill"></div></div>';
  const icon = el.querySelector('.el-icon');
  const lvl = el.querySelector('.el-lvl');
  const fill = el.querySelector('.el-fill');
  document.getElementById('labels').appendChild(el);
  return { el, icon, lvl, fill };
}

export function attachLabel(entity) {
  const parts = makeLabelEl();
  entity.labelEl = parts.el;
  entity.labelIconEl = parts.icon;
  entity.labelLvlEl = parts.lvl;
  entity.labelFillEl = parts.fill;
}

export function removeLabel(entity) {
  if (entity && entity.labelEl) {
    entity.labelEl.remove();
    entity.labelEl = null;
    entity.labelIconEl = null;
    entity.labelLvlEl = null;
    entity.labelFillEl = null;
  }
}

function questIcon(npc) {
  const quests = (npc.quests || []).map(q => normalizeQuest(q)).filter(Boolean);
  if (!quests.length) return { text: '', cls: '' };
  const accepted = quests.filter(q => state.acceptedQuests.includes(q.id));
  const done = accepted.filter(q => { const p = state.questProgress[q.id] || 0; return questComplete(q, p); });
  if (done.length === quests.length) return { text: '!', cls: 'green' };
  if (done.length > 0) return { text: '!', cls: 'yellow' };
  const unaccepted = quests.filter(q => !state.acceptedQuests.includes(q.id));
  if (unaccepted.length > 0) return { text: '?', cls: 'yellow' };
  if (accepted.length > 0) return { text: '?', cls: 'green' };
  return { text: '?', cls: 'yellow' };
}

function iconFor(entity) {
  if (!entity.role) return { text: '', cls: '' };
  if (entity.role === 'shop') return { text: '🪙', cls: 'gold' };
  if (entity.role === 'quest') return questIcon(entity);
  return { text: '', cls: '' };
}

export function updateLabel(entity) {
  if (!entity || !entity.labelEl) return;
  const dist = Math.hypot(entity.pos.x - state.pos.x, entity.pos.z - state.pos.z);
  if (dist > LABEL_RANGE) {
    entity.labelEl.style.display = 'none';
    return;
  }
  tmp.set(entity.pos.x, entity.height + 0.55, entity.pos.z);
  tmp.project(ctx.camera);
  if (tmp.z > 1 || tmp.z < -1) {
    entity.labelEl.style.display = 'none';
    return;
  }
  const x = (tmp.x * 0.5 + 0.5) * window.innerWidth;
  const y = (-tmp.y * 0.5 + 0.5) * window.innerHeight;
  entity.labelEl.style.display = 'block';
  entity.labelEl.style.left = `${x}px`;
  entity.labelEl.style.top = `${y}px`;
  const icon = iconFor(entity);
  if (entity.labelIconEl) {
    const text = icon.text;
    if (entity.labelIconEl.textContent !== text) entity.labelIconEl.textContent = text;
    const cls = `el-icon${icon.cls ? ` ${icon.cls}` : ''}`;
    if (entity.labelIconEl.className !== cls) entity.labelIconEl.className = cls;
  }
  const lvl = entity.lvl || 1;
  const lvlText = `Lv ${lvl}`;
  if (entity.labelLvlEl.textContent !== lvlText) entity.labelLvlEl.textContent = lvlText;
  const maxHp = entity.maxHp || 1;
  const hp = entity.hp ?? maxHp;
  const ratio = Math.max(0, Math.min(1, hp / maxHp));
  const pct = `${Math.round(ratio * 100)}%`;
  if (entity.labelFillEl.style.width !== pct) entity.labelFillEl.style.width = pct;
}

export function updateLabels() {
  if (ctx.enemy) updateLabel(ctx.enemy);
  for (const npc of ctx.npcs) updateLabel(npc);
  for (const oven of ctx.smithyOvens) updateOvenLabel(oven);
}

/* ---- smithy oven label (icon only, shown above the oven) ---- */
function makeOvenLabelEl() {
  const el = document.createElement('div');
  el.className = 'entity-label oven-label';
  el.innerHTML = '<div class="el-icon"></div>';
  const icon = el.querySelector('.el-icon');
  document.getElementById('labels').appendChild(el);
  return { el, icon };
}

export function attachOvenLabel(oven) {
  const parts = makeOvenLabelEl();
  oven.labelEl = parts.el;
  oven.labelIconEl = parts.icon;
}

export function removeOvenLabel(oven) {
  if (oven && oven.labelEl) {
    oven.labelEl.remove();
    oven.labelEl = null;
    oven.labelIconEl = null;
  }
}

const SMITHY_OVEN_HEIGHT = 2.2;
export function updateOvenLabel(oven) {
  if (!oven || !oven.labelEl) return;
  const pos = oven.position;
  const dist = Math.hypot(pos.x - state.pos.x, pos.z - state.pos.z);
  if (dist > LABEL_RANGE) {
    oven.labelEl.style.display = 'none';
    return;
  }
  tmp.set(pos.x, SMITHY_OVEN_HEIGHT + 0.55, pos.z);
  tmp.project(ctx.camera);
  if (tmp.z > 1 || tmp.z < -1) {
    oven.labelEl.style.display = 'none';
    return;
  }
  const x = (tmp.x * 0.5 + 0.5) * window.innerWidth;
  const y = (-tmp.y * 0.5 + 0.5) * window.innerHeight;
  oven.labelEl.style.display = 'block';
  oven.labelEl.style.left = `${x}px`;
  oven.labelEl.style.top = `${y}px`;
  const st = oven.userData._smithy;
  const done = st && !st.current && st.queue.length === 0;
  const hasItems = st && st.inventory.length > 0;
  const text = (done && hasItems) ? '!' : '';
  if (oven.labelIconEl.textContent !== text) oven.labelIconEl.textContent = text;
  const cls = `el-icon${text ? ' green' : ''}`;
  if (oven.labelIconEl.className !== cls) oven.labelIconEl.className = cls;
}
