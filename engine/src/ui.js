/* ====================================================================
   UI — classic hotbar (10 slots) + 5-page, 20-slot-per-page inventory
   + a shop/quest panel for NPC interaction.

   Inventory is populated only by game sources: NPC shops, questgivers
   (quest rewards) and enemy drops on death. No starting items.
   ==================================================================== */
import { controls } from './controls.js';
import { lvlPointsFor } from './stats.js';
import { state, ctx, STAMINA_MAX, xpForLevel, INGAME_DAY_SECONDS, INGAME_DAY_HOURS, spendPlayerLvlPoint, STAT_META } from './state.js';
import { setWeatherOverride, clearWeatherOverride, isWeatherOverride, WEATHER_TIERS, getWeatherTier } from './weather.js';
import { getQuestDef, questProgress, questComplete, normalizeQuest, questLabel, questDesc, QUEST_TYPES, makeGatherQuest, makeHeadhunterQuest, makeDeliveryQuest } from './quests.js';
import { enterPlacement, exitPlacement, isPlacementOpen } from './placement.js';
import { unlockedSkills, skillIcon, isUnlocked } from './skills.js';
import { interruptOnToolSwitch } from './mining.js';
import { setNPCGender } from './entities.js';

export function setChestRemove(fn) { chestRemove = fn; }

/* ---- item catalog (icon: unicode glyph, class for the tile color) ---- */
const ITEMS = {
  dagger:  { id: 'dagger',  name: 'Silver Dagger', icon: '†', cls: 'weapon' },
  bow:     { id: 'bow',     name: 'Wood Bow', icon: '➶',  cls: 'weapon' },
  scroll:  { id: 'scroll',  name: 'Scroll of Vigor', icon: '📜', cls: 'consumable' },
  spellbook: { id: 'spellbook', name: 'Spellbook', icon: '📖', cls: 'book' },
  gold:    { id: 'gold',    name: 'Gold Pieces', icon: '🪙',  cls: 'currency' },
  bone:    { id: 'bone',    name: 'Rat Bone', icon: '🦴',   cls: 'misc' },
  stone:   { id: 'stone',   name: 'Healing Stone', icon: '🔮', cls: 'consumable' },
    pickaxe_wood_oak: { id: 'pickaxe_wood_oak', name: 'Oak-Wood Pickaxe', icon: '⛏', cls: 'tool' },
    pickaxe_stone: { id: 'pickaxe_stone', name: 'Stone Pickaxe', icon: '⛏', cls: 'tool' },
    pickaxe_iron: { id: 'pickaxe_iron', name: 'Iron Pickaxe', icon: '⛏', cls: 'tool' },
    pickaxe_silver: { id: 'pickaxe_silver', name: 'Silver Pickaxe', icon: '⛏', cls: 'tool' },
    pickaxe_gold: { id: 'pickaxe_gold', name: 'Gold Pickaxe', icon: '⛏', cls: 'tool' },
    pickaxe_mythril: { id: 'pickaxe_mythril', name: 'Mythril Pickaxe', icon: '⛏', cls: 'tool' },
    pickaxe_adamantite: { id: 'pickaxe_adamantite', name: 'Adamantite Pickaxe', icon: '⛏', cls: 'tool' },
    axe_wood_fir: { id: 'axe_wood_fir', name: 'Fir-Wood Axe', icon: '🪓', cls: 'tool' },
    axe_wood_oak: { id: 'axe_wood_oak', name: 'Oak-Wood Axe', icon: '🪓', cls: 'tool' },
    axe_stone: { id: 'axe_stone', name: 'Stone Axe', icon: '🪓', cls: 'tool' },
    axe_iron: { id: 'axe_iron', name: 'Iron Axe', icon: '🪓', cls: 'tool' },
    axe_silver: { id: 'axe_silver', name: 'Silver Axe', icon: '🪓', cls: 'tool' },
    axe_gold: { id: 'axe_gold', name: 'Gold Axe', icon: '🪓', cls: 'tool' },
    axe_mythril: { id: 'axe_mythril', name: 'Mythril Axe', icon: '🪓', cls: 'tool' },
    axe_adamantite: { id: 'axe_adamantite', name: 'Adamantite Axe', icon: '🪓', cls: 'tool' },
    hammer_stone: { id: 'hammer_stone', name: 'Stone Hammer', icon: '🔨', cls: 'tool' },
    hammer_iron: { id: 'hammer_iron', name: 'Iron Hammer', icon: '🔨', cls: 'tool' },
    hammer_silver: { id: 'hammer_silver', name: 'Silver Hammer', icon: '🔨', cls: 'tool' },
    hammer_gold: { id: 'hammer_gold', name: 'Gold Hammer', icon: '🔨', cls: 'tool' },
    hammer_mythril: { id: 'hammer_mythril', name: 'Mythril Hammer', icon: '🔨', cls: 'tool' },
    hammer_adamantite: { id: 'hammer_adamantite', name: 'Adamantite Hammer', icon: '🔨', cls: 'tool' },
    fir_wood: { id: 'fir_wood', name: 'Fir Wood', icon: '🪵', cls: 'material' },
    oak_wood: { id: 'oak_wood', name: 'Oak Wood', icon: '🪵', cls: 'material' },
    raw_stone: { id: 'raw_stone', name: 'Raw Stone', icon: '🪨', cls: 'material' },
    iron_ore: { id: 'iron_ore', name: 'Iron Ore', icon: '⛏', cls: 'material' },
    silver_ore: { id: 'silver_ore', name: 'Silver Ore', icon: '⛏', cls: 'material' },
    gold_ore: { id: 'gold_ore', name: 'Gold Ore', icon: '⛏', cls: 'material' },
    mythril_ore: { id: 'mythril_ore', name: 'Mythril Ore', icon: '⛏', cls: 'material' },
    adamantite_ore: { id: 'adamantite_ore', name: 'Adamantite Ore', icon: '⛏', cls: 'material' },
    coal_ore: { id: 'coal_ore', name: 'Coal Ore', icon: '⛏', cls: 'material' },
    charcoal: { id: 'charcoal', name: 'Charcoal', icon: '⚫', cls: 'material' },
    iron_bar: { id: 'iron_bar', name: 'Iron Bar', icon: '🔩', cls: 'material' },
    silver_bar: { id: 'silver_bar', name: 'Silver Bar', icon: '✦', cls: 'material' },
    gold_bar: { id: 'gold_bar', name: 'Gold Bar', icon: '🟨', cls: 'material' },
    mythril_bar: { id: 'mythril_bar', name: 'Mythril Bar', icon: '🔮', cls: 'material' },
    adamantite_bar: { id: 'adamantite_bar', name: 'Adamantite Bar', icon: '⬢', cls: 'material' },
};

let hotbarSel = 0;                 // selected hotbar slot (0-9)
let chestRemove = null;             // wired by main.js (removal callback)
let inventorySel = null;           // reserved for page nav

/* ---- internal state ---- */
const MAX_STACK = 50;
const STACKABLE_RESOURCES = new Set([
  'fir_wood', 'oak_wood', 'raw_stone',
  'iron_ore', 'silver_ore', 'gold_ore', 'mythril_ore', 'adamantite_ore', 'coal_ore',
  'charcoal',
  'bone', 'stone', 'scroll',
  'iron_bar', 'silver_bar', 'gold_bar', 'mythril_bar', 'adamantite_bar',
]);

const inv = [];                    // flat 5*20 = 100 slots (index -> { id, count } or null)
const hotbar = [];                 // 10 slots -> { invIndex } or { skillIndex } or null (links to inventory)
let skills = [];                  // unlocked skill collection (index -> { id, name, desc, type, branch, level, eye, color, icon })
let invTab = 'items';             // 'items' | 'skills'

function isStackable(itemId) { return STACKABLE_RESOURCES.has(itemId); }
let currentPage = 1;

// refresh hooks set by createUI (renderHotbar/renderInventory/renderNPCPanel)
let refreshFn = null;
function refresh() { if (refreshFn) refreshFn(); }

function buildInventory() {
  while (inv.length < controls.inventory.pages * controls.inventory.slotsPerPage)
    inv.push(null);
}

/* ---- inventory helpers (items only come from game sources) ---- */
export function inventoryFreeSlots() {
  return inv.filter(x => x === null).length;
}

// add items to player inventory (stackable resources stack up to MAX_STACK)
export function addItemToInventory(itemId, count = 1) {
  if (!ITEMS[itemId] || count < 1) return 0;
  let added = 0;
  if (isStackable(itemId)) {
    // fill existing stacks first
    for (let i = 0; i < inv.length && added < count; i++) {
      const slot = inv[i];
      if (slot && slot.id === itemId && slot.count < MAX_STACK) {
        const room = MAX_STACK - slot.count;
        const n = Math.min(room, count - added);
        slot.count += n;
        added += n;
      }
    }
    // then empty slots
    for (let i = 0; i < inv.length && added < count; i++) {
      if (inv[i] === null) {
        const n = Math.min(MAX_STACK, count - added);
        inv[i] = { id: itemId, count: n };
        added += n;
      }
    }
  } else {
    for (let n = 0; n < count; n++) {
      for (let i = 0; i < inv.length; i++) {
        if (inv[i] === null) { inv[i] = { id: itemId, count: 1 }; added++; break; }
      }
    }
  }
  refresh();
  return added;
}

// add items to a { id, count } stack array (NPC / chest / oven inventories)
// — resource items stack up to MAX_STACK
export function addToStacks(stacks, itemId, count = 1) {
  if (!ITEMS[itemId] || count < 1) return 0;
  const stackable = isStackable(itemId);
  let added = 0;
  const max = stackable ? MAX_STACK : 1;
  for (const slot of stacks) {
    if (added >= count) break;
    if (slot.id === itemId && slot.count < max) {
      const n = Math.min(max - slot.count, count - added);
      slot.count += n;
      added += n;
    }
  }
  while (added < count) {
    const stack = { id: itemId, count: Math.min(max, count - added) };
    stacks.push(stack);
    added += stack.count;
  }
  return added;
}

export function removeOneItemFromInventory(itemId) {
  for (let i = 0; i < inv.length; i++) {
    const slot = inv[i];
    if (slot && slot.id === itemId) {
      slot.count -= 1;
      if (slot.count <= 0) inv[i] = null;
      for (let s = 0; s < hotbar.length; s++) {
        if (hotbar[s] && hotbar[s].invIndex === i && !inv[i]) hotbar[s] = null;
      }
      refresh();
      return true;
    }
  }
  refresh();
  return false;
}

export function removeQtyItemFromInventory(itemId, qty) {
  let removed = 0;
  for (let i = 0; i < inv.length && removed < qty; i++) {
    const slot = inv[i];
    if (slot && slot.id === itemId) {
      const n = Math.min(slot.count, qty - removed);
      slot.count -= n;
      removed += n;
      if (slot.count <= 0) inv[i] = null;
      if (!inv[i]) {
        for (let s = 0; s < hotbar.length; s++) {
          if (hotbar[s] && hotbar[s].invIndex === i) hotbar[s] = null;
        }
      }
    }
  }
  refresh();
  return removed;
}

/* ---- selected tool in hand (hotbar) ---- */
export function selectedTool() {
  const entry = hotbar[hotbarSel];
  if (!entry) return null;
  if (entry.skillIndex != null) {
    const sk = skills[entry.skillIndex];
    if (!sk) return null;
    return { id: sk.id, name: sk.name, icon: sk.icon, cls: 'skill', skill: true, type: sk.type };
  }
  const slot = inv[entry.invIndex];
  return slot ? ITEMS[slot.id] : null;
}

export function selectedSlot() {
  return hotbarSel;
}

export function setHotbarSlot(i) {
  const next = ((i % controls.hotbar.size) + controls.hotbar.size) % controls.hotbar.size;
  if (next !== hotbarSel) interruptOnToolSwitch();
  hotbarSel = next;
  refresh();
}

/* Held entry: the { id, count } of the currently selected hotbar slot */
export function selectedItem() {
  const entry = hotbar[hotbarSel];
  if (!entry) return null;
  if (entry.skillIndex != null) {
    const sk = skills[entry.skillIndex];
    return sk ? { id: sk.id, count: 1, skill: true, type: sk.type } : null;
  }
  const slot = inv[entry.invIndex];
  return slot ? { id: slot.id, count: slot.count } : null;
}

/* ---- gold helpers (gold is stored in state, not in inventory slots) ---- */
export function spendGold(amount) {
  state.gold -= amount;
  return state.gold;
}

/* ---- DOM setup ---- */
export function createUI(canvas) {
  buildInventory();
  for (let i = 0; i < controls.hotbar.size; i++) hotbar.push(null);

  const uiEl = document.createElement('div');
  uiEl.id = 'ui';
  document.body.appendChild(uiEl);

  /* Draggable panels: drag the header to reposition a panel within the UI layer */
  function makeDraggable(panel) {
    const header = panel.querySelector('.inv-header');
    if (!header) return;
    header.style.cursor = 'grab';
    header.style.userSelect = 'none';
    header.addEventListener('mousedown', (e) => {
      if (e.target.closest('.inv-close')) return;
      e.preventDefault();
      const parent = panel.parentElement;
      const rect = panel.getBoundingClientRect();
      const parentRect = parent.getBoundingClientRect();
      const offsetX = e.clientX - rect.left;
      const offsetY = e.clientY - rect.top;
      panel.style.bottom = 'auto';
      panel.style.right = 'auto';
      panel.style.left = (rect.left - parentRect.left) + 'px';
      panel.style.top = (rect.top - parentRect.top) + 'px';
      header.style.cursor = 'grabbing';
      const move = (ev) => {
        const maxLeft = Math.max(0, parent.clientWidth - panel.offsetWidth);
        const maxTop = Math.max(0, parent.clientHeight - panel.offsetHeight);
        const x = ev.clientX - parentRect.left - offsetX;
        const y = ev.clientY - parentRect.top - offsetY;
        panel.style.left = Math.min(maxLeft, Math.max(0, x)) + 'px';
        panel.style.top = Math.min(maxTop, Math.max(0, y)) + 'px';
      };
      const up = () => {
        header.style.cursor = 'grab';
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });
  }

  /* Hotbar */
  const hotbarEl = document.createElement('div');
  hotbarEl.id = 'hotbar';
  for (let i = 0; i < controls.hotbar.size; i++) {
    const key = controls.hotbar.keys[i];
    const cell = document.createElement('div');
    cell.className = 'hotbar-cell';
    cell.dataset.slot = String(i);
    cell.draggable = true;
    cell.innerHTML = `<span class="key">${key}</span><span class="glyph"></span>`;
    hotbarEl.appendChild(cell);
  }
  uiEl.appendChild(hotbarEl);

  // selected-item label
  const label = document.createElement('div');
  label.id = 'hotbar-label';
  uiEl.appendChild(label);

  /* HP bar (above the hotbar, tick marks every 10%) */
  const hpBar = document.createElement('div');
  hpBar.id = 'hp-bar';
  const hpFill = document.createElement('div');
  hpFill.className = 'hp-fill';
  const ticks = document.createElement('div');
  for (let i = 1; i < 10; i++) {
    const tick = document.createElement('span');
    tick.className = 'tick';
    tick.style.left = `${i * 10}%`;
    ticks.appendChild(tick);
  }
  const hpText = document.createElement('div');
  hpText.className = 'hp-text';
  hpBar.appendChild(hpFill);
  hpBar.appendChild(ticks);
  hpBar.appendChild(hpText);
  uiEl.appendChild(hpBar);

  function renderHP() {
    const max = state.playerMaxHp || 1;
    const pct = Math.max(0, state.playerHp) / max;
    hpFill.style.width = `${(pct * 100).toFixed(1)}%`;
    hpText.textContent = `HP ${state.playerHp}/${max}`;
  }

  /* Mana bar (below HP bar, above XP bar — blue) */
  const manaBar = document.createElement('div');
  manaBar.id = 'mana-bar';
  const manaFill = document.createElement('div');
  manaFill.className = 'mana-fill';
  const manaText = document.createElement('div');
  manaText.className = 'mana-text';
  manaBar.appendChild(manaFill);
  manaBar.appendChild(manaText);
  uiEl.appendChild(manaBar);

  function renderMana() {
    const max = state.maxMana || 1;
    const pct = Math.max(0, state.mana) / max;
    manaFill.style.width = `${(pct * 100).toFixed(1)}%`;
    manaText.textContent = `Mana ${Math.round(state.mana)}/${max}`;
  }

  /* XP bar (below the mana bar — half the height of HP, green) */
  const xpBar = document.createElement('div');
  xpBar.id = 'xp-bar';
  const xpFill = document.createElement('div');
  xpFill.className = 'xp-fill';
  const xpText = document.createElement('div');
  xpText.className = 'xp-text';
  xpBar.appendChild(xpFill);
  xpBar.appendChild(xpText);
  uiEl.appendChild(xpBar);

  function renderXP() {
    const max = xpForLevel(state.playerLvl);
    const pct = Math.max(0, state.playerXp) / max;
    xpFill.style.width = `${(pct * 100).toFixed(1)}%`;
    xpText.textContent = `Lvl ${state.playerLvl} · ${state.playerXp}/${max} XP`;
  }

  /* Stamina bar (above HP bar) — shows stamina + exhausted state */
  const staminaBar = document.createElement('div');
  staminaBar.id = 'stamina-bar';
  const staminaFill = document.createElement('div');
  staminaFill.className = 'stamina-fill';
  const staminaText = document.createElement('div');
  staminaText.className = 'stamina-text';
  staminaBar.appendChild(staminaFill);
  staminaBar.appendChild(staminaText);
  uiEl.appendChild(staminaBar);

  /* Effects icons — row above the stamina bar (hover to see what you are affected by) */
  const effectsRow = document.createElement('div');
  effectsRow.id = 'effects-row';
  uiEl.appendChild(effectsRow);
  const effectTooltip = document.createElement('div');
  effectTooltip.id = 'effect-tooltip';
  uiEl.appendChild(effectTooltip);

  function renderStamina() {
    const pct = Math.max(0, state.stamina) / STAMINA_MAX;
    staminaFill.style.width = `${(pct * 100).toFixed(1)}%`;
    staminaBar.classList.toggle('exhausted', state.staminaExhausted);
    staminaText.textContent = state.staminaExhausted ? 'EXHAUSTED' : `Stamina ${Math.round(state.stamina)}/${STAMINA_MAX}`;
  }

  function renderEffects() {
    effectsRow.innerHTML = '';
    for (const eff of state.effects) {
      const span = document.createElement('span');
      span.className = 'effect-icon';
      span.textContent = eff.icon;
      span.title = `${eff.name}`;
      span.addEventListener('mouseenter', () => {
        effectTooltip.style.display = 'block';
        effectTooltip.textContent = `${eff.name} — ${eff.remaining.toFixed(1)}s`;
        // position tooltip above the icon
        const rect = span.getBoundingClientRect();
        const uiRect = uiEl.getBoundingClientRect();
        effectTooltip.style.left = `${rect.left - uiRect.left + rect.width / 2}px`;
        effectTooltip.style.bottom = `${(uiRect.bottom - rect.top) + 6}px`;
      });
      span.addEventListener('mouseleave', () => { effectTooltip.style.display = 'none'; });
      effectsRow.appendChild(span);
    }
  }

  /* Inventory panel */
  const panel = document.createElement('div');
  panel.id = 'inv-panel';
  panel.innerHTML = `
    <div class="inv-header"><h2>Inventory</h2><button class="inv-close">✕</button></div>
    <div class="inv-gold" id="inv-gold"><span class="inv-gold-icon">🪙</span><span class="inv-gold-amount">0</span></div>
    <div class="inv-tabs">
      <button class="inv-tab active" data-tab="items">Items</button>
      <button class="inv-tab" data-tab="skills">Skills</button>
    </div>
    <div class="inv-pages">
      <button class="inv-page-btn" data-page="prev">◀</button>
      <span class="inv-page-label"></span>
      <button class="inv-page-btn" data-page="next">▶</button>
    </div>
    <div class="inv-grid"></div>
    <div class="inv-pages-row"></div>`;
  uiEl.appendChild(panel);
  makeDraggable(panel);

  /* Tab buttons (Items / Skills) */
  const tabRow = panel.querySelector('.inv-tabs');
  tabRow.addEventListener('click', (e) => {
    const b = e.target.closest('.inv-tab');
    if (!b) return;
    invTab = b.dataset.tab;
    tabRow.querySelectorAll('.inv-tab').forEach(x => x.classList.toggle('active', x.dataset.tab === invTab));
    renderInventory();
  });

  /* Page buttons 1..5 */
  const pagesRow = panel.querySelector('.inv-pages-row');
  for (let p = 1; p <= controls.inventory.pages; p++) {
    const b = document.createElement('button');
    b.className = 'inv-page';
    b.dataset.page = String(p);
    b.textContent = String(p);
    b.addEventListener('click', () => { currentPage = p; renderInventory(); });
    pagesRow.appendChild(b);
  }

  panel.querySelector('.inv-pages .inv-page-label').textContent = '';
  panel.querySelector('.inv-close').addEventListener('click', () => setInventoryOpen(false));
  panel.querySelector('[data-page="prev"]').addEventListener('click', () => {
    currentPage = Math.max(1, currentPage - 1); renderInventory();
  });
  panel.querySelector('[data-page="next"]').addEventListener('click', () => {
    currentPage = Math.min(controls.inventory.pages, currentPage + 1); renderInventory();
  });

  /* Inv button (bottom right) */
  const invBtn = document.createElement('button');
  invBtn.id = controls.inventory.buttonId;
  invBtn.textContent = 'Inv';
  uiEl.appendChild(invBtn);
  invBtn.addEventListener('click', () => setInventoryOpen(!isOpen));


  /* Lvl button (bottom right, next to Inv) — toggles the Lvl system camera
     (elevated, looks at sun/moon, then the sky eyes) */
  const lvlBtn = document.createElement('button');
  lvlBtn.id = 'lvl-button';
  lvlBtn.textContent = 'Lvl';
  uiEl.appendChild(lvlBtn);
  // Wiring done by main.js (it owns the mode functions)

  /* Lvl mode overlay: two edge arrows (left/right) + a bottom-middle back button
     (hidden until enterLvlMode()) */
  const lvlLeft = document.createElement('button');
  lvlLeft.id = 'lvl-left-btn';
  lvlLeft.textContent = '\u2039';
  lvlLeft.setAttribute('aria-label', 'Previous focus');
  const lvlRight = document.createElement('button');
  lvlRight.id = 'lvl-right-btn';
  lvlRight.textContent = '\u203a';
  lvlRight.setAttribute('aria-label', 'Next focus');
  const lvlBack = document.createElement('button');
  lvlBack.id = 'lvl-back-btn';
  lvlBack.textContent = 'Back';
  for (const el of [lvlLeft, lvlRight, lvlBack]) {
    el.classList.add('lvl-mode-el');
    el.style.display = 'none';
    uiEl.appendChild(el);
  }
  // Wiring done by main.js (it owns the mode functions)

  /* Lvl mode stats overlay — ethereal "godly" readout shown after the lvl-mode
     camera rise finishes, anchored to the sun/moon. Each row shows the stat and a
     + button that spends one unallocated lvl point. */
  const lvlStatsEl = document.createElement('div');
  lvlStatsEl.id = 'lvl-stats';
  lvlStatsEl.classList.add('lvl-stats-el');
  lvlStatsEl.style.display = 'none';
  lvlStatsEl.innerHTML = `
    <div class="lvl-stats-head">✦ Vigil of the Celestial ✦</div>
    <div class="lvl-stats-points"><span class="lvl-stats-pts"></span></div>
    <div class="lvl-stats-rows"></div>`;
  const lvlStatsRowsWrap = lvlStatsEl.querySelector('.lvl-stats-rows');
  const lvlStatsRows = {};
  for (const meta of STAT_META) {
    const row = document.createElement('div');
    row.className = 'lvl-stats-row';
    row.dataset.stat = meta.key;
    row.innerHTML = `<span class="lvl-stats-label">${meta.label}</span><span class="lvl-stats-val"></span><button class="lvl-stats-plus" type="button" aria-label="Increase ${meta.label}">+</button>`;
    row.title = meta.desc;
    const plus = row.querySelector('.lvl-stats-plus');
    plus.addEventListener('click', () => {
      if (spendPlayerLvlPoint(meta.key)) renderLvlStats();
    });
    lvlStatsRowsWrap.appendChild(row);
    lvlStatsRows[meta.key] = row;
  }
  const lvlStatsPointsEl = lvlStatsEl.querySelector('.lvl-stats-pts');
  uiEl.appendChild(lvlStatsEl);

  function setLvlStatsVisible(visible) {
    lvlStatsEl.style.display = visible ? 'block' : 'none';
    lvlStatsEl.classList.toggle('show', visible);
  }

  function renderLvlStats() {
    if (!lvlStatsEl) return;
    lvlStatsPointsEl.textContent = `Lvl Points ${state.playerLvlPoints} · Lvl ${state.playerLvl}`;
    for (const meta of STAT_META) {
      const row = lvlStatsRows[meta.key];
      row.querySelector('.lvl-stats-val').textContent = String(state.playerStats[meta.key]);
      const plus = row.querySelector('.lvl-stats-plus');
      plus.disabled = state.playerLvlPoints <= 0;
    }
  }

  /* ---- hotbar rendering & events ---- */
  function getHotbarItem(slot) {
    const entry = hotbar[slot];
    if (!entry) return null;
    if (entry.skillIndex != null) {
      const sk = skills[entry.skillIndex];
      if (!sk) return null;
      return { id: sk.id, name: sk.name, icon: sk.icon, cls: 'skill', skill: true, color: sk.color, type: sk.type };
    }
    const slotInv = inv[entry.invIndex];
    return slotInv ? ITEMS[slotInv.id] : null;
  }

  function getHotbarStack(slot) {
    const entry = hotbar[slot];
    if (!entry) return null;
    if (entry.skillIndex != null) return { id: skills[entry.skillIndex]?.id, count: 1 };
    return inv[entry.invIndex] || null;
  }

  function renderHotbar() {
    const cells = hotbarEl.querySelectorAll('.hotbar-cell');
    cells.forEach((cell, i) => {
      const item = getHotbarItem(i);
      const stack = getHotbarStack(i);
      const glyphEl = cell.querySelector('.glyph');
      glyphEl.textContent = item ? item.icon : '';
      glyphEl.style.color = item && item.color ? item.color : '';
      let badge = cell.querySelector('.stack');
      if (stack && stack.count > 1) {
        if (!badge) { badge = document.createElement('span'); badge.className = 'stack'; cell.appendChild(badge); }
        badge.textContent = `x${stack.count}`;
      } else if (badge) badge.remove();

      // ---- per-slot cooldown overlay ----
      const cd = state.slotCooldown[i];
      let overlay = cell.querySelector('.cd-overlay');
      let timer = cell.querySelector('.cd-time');
      if (cd && cd.remaining > 0 && cd.total > 0) {
        const fraction = cd.remaining / cd.total;       // 1 -> 0
        const coverPct = (1 - fraction) * 100;          // bright region sweeps clockwise
        if (!overlay) {
          overlay = document.createElement('div');
          overlay.className = 'cd-overlay';
          cell.appendChild(overlay);
        }
        if (!timer) {
          timer = document.createElement('span');
          timer.className = 'cd-time';
          cell.appendChild(timer);
        }
        overlay.style.background = `conic-gradient(transparent 0% ${coverPct}%, rgba(4, 6, 12, 0.72) ${coverPct}% 100%)`;
        overlay.style.display = '';
        timer.textContent = `${cd.remaining.toFixed(1)}`;
        timer.style.display = '';
        cell.classList.add('cooling');
      } else {
        if (overlay) overlay.remove();
        if (timer) timer.remove();
        cell.classList.remove('cooling');
      }

      cell.classList.toggle('selected', i === hotbarSel);
      cell.classList.toggle('filled', !!item);
      cell.draggable = !!item;
      cell.dataset.slot = String(i);
    });
    const sel = getHotbarItem(hotbarSel);
    label.textContent = sel ? sel.name : '';
    label.classList.toggle('empty', !sel);
  }

  function selectSlot(i) {
    const next = ((i % controls.hotbar.size) + controls.hotbar.size) % controls.hotbar.size;
    if (next !== hotbarSel) interruptOnToolSwitch();
    hotbarSel = next;
    renderHotbar();
  }

  hotbarEl.addEventListener('wheel', (e) => {
    if (!controls.hotbar.scroll) return;
    const next = (hotbarSel + (e.deltaY > 0 ? 1 : -1) + controls.hotbar.size) % controls.hotbar.size;
    if (next !== hotbarSel) interruptOnToolSwitch();
    hotbarSel = next;
    renderHotbar();
  }, { passive: true });

  hotbarEl.addEventListener('click', (e) => {
    const cell = e.target.closest('.hotbar-cell');
    if (cell) selectSlot(parseInt(cell.dataset.slot, 10));
  });

  // hotbar cells are drag sources (to inventory)
  hotbarEl.addEventListener('dragstart', (e) => {
    const cell = e.target.closest('.hotbar-cell');
    if (!cell) return;
    const slot = parseInt(cell.dataset.slot, 10);
    const entry = hotbar[slot];
    if (!entry) return;
    e.dataTransfer.setData('application/x-hotbar', String(slot));
    e.dataTransfer.effectAllowed = 'move';
  });

  /* ---- inventory rendering ---- */
  const grid = panel.querySelector('.inv-grid');

  function renderInventory() {
    const goldAmount = panel.querySelector('#inv-gold .inv-gold-amount');
    const pagesEl = panel.querySelector('.inv-pages');
    pagesRow.style.display = invTab === 'items' ? '' : 'none';
    panel.querySelector('.inv-tabs').querySelectorAll('.inv-tab').forEach(x => x.classList.toggle('active', x.dataset.tab === invTab));
    if (invTab === 'skills') {
      const goldWrap = panel.querySelector('#inv-gold');
      const pagesEl = panel.querySelector('.inv-pages');
      if (goldWrap) goldWrap.style.display = 'none';
      if (pagesEl) pagesEl.style.display = 'none';
      // sync the skill collection with unlock state (grow-only; never removed)
      const fresh = unlockedSkills();
      for (let i = skills.length - 1; i >= 0; i--) {
        if (!isUnlocked(skills[i].id)) skills.splice(i, 1);
      }
      for (const sk of fresh) {
        if (!skills.some(x => x.id === sk.id)) skills.push(sk);
      }
      const gridLabel = panel.querySelector('.inv-page-label');
      if (gridLabel) gridLabel.textContent = `${skills.length} skill(s) unlocked`;
      grid.innerHTML = '';
      for (let i = 0; i < skills.length; i++) {
        const sk = skills[i];
        const cell = document.createElement('div');
        cell.className = 'inv-cell skill-cell filled';
        cell.dataset.index = String(i);
        cell.draggable = true;
        cell.innerHTML = `<span class="glyph" style="color:${sk.color}">${sk.icon}</span><span class="name">${sk.name}</span><span class="name-sub">${sk.type} · ${sk.eye}</span>`;
        grid.appendChild(cell);
      }
      return;
    }
    const goldWrap = panel.querySelector('#inv-gold');
    if (goldWrap) goldWrap.style.display = '';
    if (pagesEl) pagesEl.style.display = '';
    if (goldAmount) goldAmount.textContent = `${state.gold}`;
    const start = (currentPage - 1) * controls.inventory.slotsPerPage;
    grid.innerHTML = '';
    for (let i = 0; i < controls.inventory.slotsPerPage; i++) {
      const idx = start + i;
      const slot = inv[idx];
      const cell = document.createElement('div');
      cell.className = 'inv-cell' + (slot ? ' filled' : '');
      cell.dataset.index = String(idx);
      cell.draggable = !!slot;
      if (slot) {
        const item = ITEMS[slot.id];
        cell.innerHTML = `<span class="glyph">${item.icon}</span><span class="name">${item.name}</span>${slot.count > 1 ? `<span class="stack">x${slot.count}</span>` : ''}`;
      }
      grid.appendChild(cell);
    }
    panel.querySelector('.inv-page-label').textContent = `Page ${currentPage} of ${controls.inventory.pages}`;
    pagesRow.querySelectorAll('.inv-page').forEach(b => b.classList.toggle('active', parseInt(b.dataset.page, 10) === currentPage));
  }

  grid.addEventListener('dragstart', (e) => {
    const cell = e.target.closest('.inv-cell');
    if (!cell) return;
    const isSkill = invTab === 'skills' && cell.classList.contains('skill-cell');
    if (isSkill) {
      e.dataTransfer.setData('application/x-skills', cell.dataset.index);
    } else {
      e.dataTransfer.setData('application/x-inventory', cell.dataset.index);
    }
    e.dataTransfer.effectAllowed = 'move';
  });

  grid.addEventListener('dragover', (e) => {
    e.preventDefault();
  });
  grid.addEventListener('dragenter', (e) => {
    const cell = e.target.closest('.inv-cell');
    if (cell) cell.classList.add('drop-hover');
  });
  grid.addEventListener('dragleave', (e) => {
    const cell = e.target.closest('.inv-cell');
    if (cell) cell.classList.remove('drop-hover');
  });

  grid.addEventListener('drop', (e) => {
    const cell = e.target.closest('.inv-cell');
    if (!cell) return;
    e.preventDefault();
    cell.classList.remove('drop-hover');
    const targetIdx = parseInt(cell.dataset.index, 10);
    const fromInv = parseInt(e.dataTransfer.getData('application/x-inventory'), 10);
    const fromHotbar = parseInt(e.dataTransfer.getData('application/x-hotbar'), 10);
    const fromSkills = parseInt(e.dataTransfer.getData('application/x-skills'), 10);
    if (e.dataTransfer.getData('application/x-skills') !== '' && !Number.isNaN(fromSkills)) {
      if (invTab !== 'skills') return;
      // capture old index -> skill id before swap
      const oldIds = skills.map(sk => (sk && sk.id) || null);
      const from = skills[fromSkills];
      const existing = skills[targetIdx];
      skills[targetIdx] = from;
      skills[fromSkills] = existing || null;
      // remap hotbar skill entries to the fresh index of their skill id
      for (let s = 0; s < hotbar.length; s++) {
        const e2 = hotbar[s];
        if (e2 && e2.skillIndex != null) {
          const skillId = oldIds[e2.skillIndex];
          const newIdx = skillId ? skills.findIndex(x => x && x.id === skillId) : -1;
          hotbar[s] = newIdx >= 0 ? { skillIndex: newIdx } : null;
        }
      }
      renderHotbar();
      renderInventory();
      return;
    }
    if (e.dataTransfer.getData('application/x-inventory') !== '' && !Number.isNaN(fromInv)) {
      // swap / move inventory item
      const from = inv[fromInv];
      if (from !== null) {
        const existing = inv[targetIdx];
        inv[targetIdx] = from;
        for (let s = 0; s < hotbar.length; s++) {
          if (hotbar[s] && hotbar[s].invIndex === fromInv) hotbar[s] = { invIndex: targetIdx };
        }
        inv[fromInv] = existing;
      }
    } else if (e.dataTransfer.getData('application/x-hotbar') !== '' && !Number.isNaN(fromHotbar)) {
      // hotbar link → inventory cell: unlink, keep inventory item
      if (hotbar[fromHotbar]) {
        const entry = hotbar[fromHotbar];
        hotbar[fromHotbar] = null;
        if (entry.skillIndex != null && invTab === 'skills') {
          // hotbar skill → skill cell: unlink, keep skill
          if (skills[targetIdx] === null && skills[entry.skillIndex] !== null) {
            skills[targetIdx] = skills[entry.skillIndex];
            skills[entry.skillIndex] = null;
          }
        } else if (entry.invIndex != null && inv[targetIdx] === null && inv[entry.invIndex] !== null) {
          inv[targetIdx] = inv[entry.invIndex];
          inv[entry.invIndex] = null;
        }
      }
    }
    renderHotbar();
    renderInventory();
  });

  /* ---- hotbar drop targets ---- */
  hotbarEl.addEventListener('dragover', (e) => {
    e.preventDefault();
  });
  hotbarEl.addEventListener('dragenter', (e) => {
    const cell = e.target.closest('.hotbar-cell');
    if (cell) cell.classList.add('drop-hover');
  });
  hotbarEl.addEventListener('dragleave', (e) => {
    const cell = e.target.closest('.hotbar-cell');
    if (cell) cell.classList.remove('drop-hover');
  });
  hotbarEl.addEventListener('drop', (e) => {
    const cell = e.target.closest('.hotbar-cell');
    if (!cell) return;
    e.preventDefault();
    cell.classList.remove('drop-hover');
    const slot = parseInt(cell.dataset.slot, 10);
    const fromInv = e.dataTransfer.getData('application/x-inventory');
    const fromHotbar = e.dataTransfer.getData('application/x-hotbar');
    const fromSkills = e.dataTransfer.getData('application/x-skills');
    if (fromSkills !== '') {
      const idx = parseInt(fromSkills, 10);
      if (skills[idx] !== null) {
        hotbar[slot] = { skillIndex: idx };
        if (slot !== hotbarSel) interruptOnToolSwitch();
        hotbarSel = slot;
      }
    } else if (fromInv !== '') {
      const idx = parseInt(fromInv, 10);
      if (inv[idx] !== null) {
        hotbar[slot] = { invIndex: idx };
        if (slot !== hotbarSel) interruptOnToolSwitch();
        hotbarSel = slot;
      }
    } else if (fromHotbar !== '') {
      const src = parseInt(fromHotbar, 10);
      const entry = hotbar[src];
      if (entry) {
        const target = hotbar[slot];
        hotbar[slot] = entry;
        hotbar[src] = target || null;
        if (slot !== hotbarSel) interruptOnToolSwitch();
        hotbarSel = slot;
      }
    }
    renderHotbar();
    renderInventory();
  });

  /* ---- open/close inventory ---- */
  let isOpen = false;
  function setInventoryOpen(open) {
    isOpen = open;
    panel.classList.toggle('open', open);
    if (open) renderInventory();
  }

  /* ---- NPC panel (shop / questgiver) ---- */
  let npcCurrent = null;
  const npcPanel = document.createElement('div');
  npcPanel.id = 'npc-panel';
  npcPanel.innerHTML = `
    <div class="inv-header"><h2></h2><button class="inv-close">✕</button></div>
    <div class="npc-body"></div>`;
  uiEl.appendChild(npcPanel);
  makeDraggable(npcPanel);

  function isNPCOpen() { return npcPanel.classList.contains('open'); }

  function gameQuestDesc(q) {
    const desc = questDesc(q);
    const destId = q.targetNPC;
    if (destId) {
      const n = (ctx.npcs || []).find(x => x.id === destId);
      if (n) return desc.replace(String(destId), n.name);
    }
    return desc;
  }

  function renderNPCPanel() {
    const npc = npcCurrent;
    if (!npc) return;
    npcPanel.querySelector('h2').textContent = `${npc.name} — ${npc.role === 'shop' ? 'Shopkeeper' : 'Questgiver'} (Lvl ${npc.lvl})`;
    const body = npcPanel.querySelector('.npc-body');
    body.innerHTML = '';

    if (npc.role === 'shop') {
      body.innerHTML = `<div class="inv-gold"><span class="inv-gold-icon">🪙</span><span class="inv-gold-amount">${state.gold}</span></div>`;
      for (const slot of npc.inventory) {
        const item = ITEMS[slot.id];
        const row = document.createElement('div');
        row.className = 'npc-item';
        row.innerHTML = `
          <span class="glyph">${item.icon}</span>
          <span class="name">${item.name}</span>
          <span class="price">🪙 ${slot.price}</span>
          <span class="count">${slot.count}x</span>
          <button class="npc-buy" data-id="${slot.id}">Buy</button>`;
        row.querySelector('button').addEventListener('click', () => {
          if (slot.count <= 0) return;
          if (state.gold < slot.price) return;
          state.gold -= slot.price;
          slot.count -= 1;
          addItemToInventory(slot.id, 1);
          renderNPCPanel();
          refresh();
        });
        body.appendChild(row);
      }
    } else {
      body.innerHTML = `<div class="inv-gold"><span class="inv-gold-icon">🪙</span><span class="inv-gold-amount">${state.gold}</span></div>`;
      for (const questRaw of npc.quests) {
        const q = normalizeQuest(questRaw);
        if (!q) continue;
        const qid = q.id;
        const def = getQuestDef(qid);
        const accepted = state.acceptedQuests.includes(qid);
        const progress = questProgress(qid, state);
        const done = questComplete(q, progress);
        const row = document.createElement('div');
        row.className = 'npc-quest';
        const rewardItem = ITEMS[q.reward];
        if (!accepted) {
          row.innerHTML = `
            <span class="name">${q.name}</span>
            <span class="desc">${gameQuestDesc(q)}</span>
            <span class="progress">Reward: ${rewardItem.icon} ${rewardItem.name}</span>
            <button class="npc-accept">Accept</button>
            <button class="npc-decline">Decline</button>`;
          row.querySelector('.npc-accept').addEventListener('click', () => {
            state.acceptedQuests.push(qid);
            state.questProgress[qid] = 0;
            renderNPCPanel();
            refresh();
          });
          row.querySelector('.npc-decline').addEventListener('click', () => {
            npc.quests = npc.quests.filter(x => (normalizeQuest(x)?.id) !== qid);
            renderNPCPanel();
            refresh();
          });
        } else if (done) {
          row.innerHTML = `
            <span class="name">${q.name} — completed</span>
            <span class="progress">Reward: ${rewardItem.icon} ${rewardItem.name}</span>
            <button class="npc-claim">Claim</button>`;
          row.querySelector('.npc-claim').addEventListener('click', () => {
            // hand out reward from the questgiver's inventory
            const slot = npc.inventory.find(s => s.id === q.reward);
            if (!slot || slot.count <= 0) return;
            slot.count -= 1;
            if (q.reward === 'gold') {
              state.gold += 1;
            } else {
              addItemToInventory(q.reward, 1);
            }
            state.acceptedQuests = state.acceptedQuests.filter(id => id !== qid);
            delete state.questProgress[qid];
            npc.quests = npc.quests.filter(x => (normalizeQuest(x)?.id) !== qid);
            renderNPCPanel();
            refresh();
          });
        } else {
          row.innerHTML = `
            <span class="name">${q.name}</span>
            <span class="desc">${gameQuestDesc(q)}</span>
            <span class="progress">Progress: ${progress}/${q.count}</span>
            <span class="progress">Reward: ${rewardItem.icon} ${rewardItem.name}</span>`;
        }
        body.appendChild(row);
      }
      if (!npc.quests.length) {
        body.innerHTML = `<div class="inv-gold"><span class="inv-gold-icon">🪙</span><span class="inv-gold-amount">${state.gold}</span></div><div class="npc-gold">No quest(s) left here.</div>`;
      }
    }
  }

  function openNPCPanel(npc) {
    npcCurrent = npc;
    npcPanel.classList.add('open');
    npcPanel.querySelector('h2').textContent = `${npc.name} — ${npc.role === 'shop' ? 'Shopkeeper' : 'Questgiver'} (Lvl ${npc.lvl})`;
    renderNPCPanel();
  }

  function closeNPCPanel() {
    npcCurrent = null;
    state.panelOpenedFromGrabbed = false;
    npcPanel.classList.remove('open');
  }

  npcPanel.querySelector('.inv-close').addEventListener('click', () => closeNPCPanel());

  /* ---- chest panel (normal + loot chests) ---- */
  let chestCurrent = null;
  const chestPanel = document.createElement('div');
  chestPanel.id = 'chest-panel';
  chestPanel.innerHTML = `
    <div class="inv-header"><h2></h2><button class="inv-close">✕</button></div>
    <div class="chest-body"></div>`;
  uiEl.appendChild(chestPanel);
  makeDraggable(chestPanel);

  function isChestOpen() { return chestPanel.classList.contains('open'); }

  function chestIsEmpty(chest) {
    return chest.inventory.every(slot => slot.count <= 0);
  }

  function renderChestPanel() {
    const chest = chestCurrent;
    if (!chest) return;
    chestPanel.querySelector('h2').textContent = `${chest.name}` + (chest.type === 'loot' ? ' (loot)' : ' (storage)');
    const body = chestPanel.querySelector('.chest-body');
    body.innerHTML = '';

    // contents section
    const contentsHeader = document.createElement('div');
    contentsHeader.className = 'chest-section';
    contentsHeader.innerHTML = '<span class="glyph">📋</span><span>' + (chest.type === 'loot' ? 'Contents — take only' : 'Contents') + '</span>';
    body.appendChild(contentsHeader);

    if (chest.inventory.some(slot => slot.count > 0)) {
      const takeAllBtn = document.createElement('button');
      takeAllBtn.className = 'chest-take-all';
      takeAllBtn.textContent = 'Take All';
      takeAllBtn.addEventListener('click', () => {
        for (const slot of chest.inventory) {
          if (slot.count <= 0) continue;
          if (slot.id === 'gold') {
            state.gold += slot.count;
          } else {
            addItemToInventory(slot.id, slot.count);
          }
          slot.count = 0;
        }
        refresh();
        if (chest.type === 'loot') {
          closeChestPanel();
          if (chestRemove) chestRemove(chest);
        } else {
          renderChestPanel();
        }
      });
      body.appendChild(takeAllBtn);
    }
    for (const slot of chest.inventory) {
      if (slot.count <= 0) continue;
      const item = ITEMS[slot.id];
      const row = document.createElement('div');
      row.className = 'chest-item';
      row.innerHTML = `
        <span class="glyph">${item.icon}</span>
        <span class="name">${item.name}</span>
        <span class="count">${slot.count}x</span>
        <button class="chest-take" data-id="${slot.id}">Take</button>`;
      row.querySelector('button').addEventListener('click', () => {
        if (slot.count <= 0) return;
        slot.count -= 1;
        if (slot.id === 'gold') {
          state.gold += 1;
        } else {
          addItemToInventory(slot.id, 1);
        }
        refresh();
        if (chestIsEmpty(chest) && chest.type === 'loot') {
          closeChestPanel();
          if (chestRemove) chestRemove(chest);
        } else {
          renderChestPanel();
        }
      });
      body.appendChild(row);
    }
    if (chest.type === 'loot' && chest.inventory.every(slot => slot.count <= 0)) {
      body.innerHTML = '<div class="chest-gold">Empty — the chest has vanished.</div>';
      return;
    }

    if (chest.type === 'normal' && chest.inventory.every(slot => slot.count <= 0)) {
      const emptyNote = document.createElement('div');
      emptyNote.className = 'chest-gold';
      emptyNote.textContent = 'Empty.';
      body.appendChild(emptyNote);
    }

    // store section (normal chest only)
    if (chest.type === 'normal') {
      const storeHeader = document.createElement('div');
      storeHeader.className = 'chest-section';
      storeHeader.innerHTML = '<span class="glyph">📦</span><span>Stow from your inventory</span>';
      body.appendChild(storeHeader);

      if (state.gold > 0) {
        const row = document.createElement('div');
        row.className = 'chest-item';
        row.innerHTML = `
          <span class="glyph">🪙</span>
          <span class="name">Gold Pieces</span>
          <span class="count">${state.gold}x</span>
          <button class="chest-stow" data-id="gold">Stow</button>`;
        row.querySelector('button').addEventListener('click', () => {
          if (state.gold <= 0) return;
          const take = state.gold;
          state.gold = 0;
          let slot = chest.inventory.find(s => s.id === 'gold');
          if (!slot) {
            slot = { id: 'gold', count: 0 };
            chest.inventory.push(slot);
          }
          slot.count += take;
          refresh();
          renderChestPanel();
        });
        body.appendChild(row);
      }

      // unique item ids present in inventory (non-gold), with total counts
      const present = [];
      for (const slot of inv) {
        if (slot && slot.id !== 'gold' && !present.includes(slot.id)) present.push(slot.id);
      }
      if (!present.length) {
        const note = document.createElement('div');
        note.className = 'chest-gold';
        note.textContent = 'Nothing to store (inventory empty).';
        body.appendChild(note);
      }
      for (const itemId of present) {
        let count = 0;
        for (const slot of inv) { if (slot && slot.id === itemId) count += slot.count; }
        const item = ITEMS[itemId];
        const row = document.createElement('div');
        row.className = 'chest-item';
        row.innerHTML = `
          <span class="glyph">${item.icon}</span>
          <span class="name">${item.name}</span>
          <span class="count">${count}x</span>
          <button class="chest-stow" data-id="${itemId}">Stow</button>`;
        row.querySelector('button').addEventListener('click', () => {
          // add one item to the chest and remove one from the player inventory
          removeOneItemFromInventory(itemId);
          addToStacks(chest.inventory, itemId, 1);
          for (let s = 0; s < hotbar.length; s++) {
            if (hotbar[s] && hotbar[s].invIndex >= 0) {
              const idx = hotbar[s].invIndex;
              const slot = inv[idx];
              if (!slot) hotbar[s] = null;
            }
          }
          refresh();
          renderChestPanel();
        });
        body.appendChild(row);
      }
    }
  }

  function openChestPanel(chest) {
    chestCurrent = chest;
    chestPanel.classList.add('open');
    renderChestPanel();
  }

  function closeChestPanel() {
    chestCurrent = null;
    state.panelOpenedFromGrabbed = false;
    chestPanel.classList.remove('open');
  }

  chestPanel.querySelector('.inv-close').addEventListener('click', () => closeChestPanel());

    /* ---- smithy oven panel ---- */
    const smithyPanel = document.createElement('div');
    smithyPanel.id = 'smithy-panel';
    smithyPanel.innerHTML = `
      <div class="inv-header"><h2></h2><button class="inv-close">✕</button></div>
      <div class="smithy-progress"><div class="smithy-progress-fill"></div><div class="smithy-progress-text"></div></div>
      <div class="smithy-body"></div>`;
    uiEl.appendChild(smithyPanel);
  makeDraggable(smithyPanel);

    let smithyCurrent = null;   // smithy oven inst the panel is opened for

    const CHEM = { iron: 'Fe', silver: 'Ag', gold: 'Au', mythril: 'M', adamantite: 'Ad' };

    function ovenState(oven) {
      if (!oven.userData._smithy) oven.userData._smithy = { inventory: [], queue: [], current: null };
      return oven.userData._smithy;
    }

    function countOf(itemId) {
      let n = 0;
      for (const slot of inv) { if (slot && slot.id === itemId) n += slot.count; }
      return n;
    }

    const charcoalRecipes = [
      { id: 'wood-charcoal', label: 'Wood → Charcoal', time: 10,
        inputs: [{ id: 'fir_wood', qty: 0 }, { id: 'oak_wood', qty: 0 }],
        fuel: 'wood',
        woodQty: 1,
        output: { id: 'charcoal', qty: 1 } },
      { id: 'charcoal-burn', label: 'Charcoal burn', time: 10,
        inputs: [{ id: 'charcoal', qty: 1 }], woodQty: 4,
        fuel: 'charcoal',
        output: { id: 'charcoal', qty: 4 } },
      { id: 'coal-burn', label: 'Coal burn', time: 10,
        inputs: [{ id: 'coal_ore', qty: 1 }], woodQty: 8,
        fuel: 'coal_ore',
        output: { id: 'charcoal', qty: 8 } },
    ];

    const smeltRecipes = [
      { id: 'iron', ore: 'iron_ore', bar: 'iron_bar', chem: 'Fe', charcoalTime: 10, coalTime: 5, bothFuels: true },
      { id: 'silver', ore: 'silver_ore', bar: 'silver_bar', chem: 'Ag', charcoalTime: 20, coalTime: 10, bothFuels: true },
      { id: 'gold', ore: 'gold_ore', bar: 'gold_bar', chem: 'Au', charcoalTime: 30, coalTime: 15, bothFuels: true },
      { id: 'mythril', ore: 'mythril_ore', bar: 'mythril_bar', chem: 'M', charcoalTime: 40, coalTime: 20, bothFuels: true },
      { id: 'adamantite', ore: 'adamantite_ore', bar: 'adamantite_bar', chem: 'Ad', charcoalTime: 50, coalTime: 25, bothFuels: true },
    ];

    function woodCount() { return countOf('fir_wood') + countOf('oak_wood'); }

    function smithyInputsCheck(oven, recipe) {
      if (woodCount() < recipe.woodQty) return false;
      for (const inp of recipe.inputs) {
        if (inp.qty === 0) continue;
        if (countOf(inp.id) < inp.qty) return false;
      }
      return true;
    }

    function consumeWood(qty) {
      // prefer fir, then oak
      let need = qty;
      for (let i = 0; i < inv.length && need > 0; i++) {
        const slot = inv[i];
        if (slot && slot.id === 'fir_wood') {
          const n = Math.min(slot.count, need);
          slot.count -= n;
          if (slot.count <= 0) inv[i] = null;
          need -= n;
        }
      }
      for (let i = 0; i < inv.length && need > 0; i++) {
        const slot = inv[i];
        if (slot && slot.id === 'oak_wood') {
          const n = Math.min(slot.count, need);
          slot.count -= n;
          if (slot.count <= 0) inv[i] = null;
          need -= n;
        }
      }
      for (let s = 0; s < hotbar.length; s++) {
        if (hotbar[s] && !inv[hotbar[s].invIndex]) hotbar[s] = null;
      }
      return qty - need;
    }

    function queueCharcoalJob(oven, recipe) {
      const st = ovenState(oven);
      if (!smithyInputsCheck(oven, recipe)) return false;
      let consumed = 0;
      for (const inp of recipe.inputs) {
        if (inp.qty === 0) continue;
        consumed += removeQtyItemFromInventory(inp.id, inp.qty);
      }
      consumed += consumeWood(recipe.woodQty);
      const job = { kind: 'charcoal', label: recipe.label, remaining: recipe.time, duration: recipe.time, output: { id: recipe.output.id, qty: recipe.output.qty } };
      if (!st.current) startJob(oven, job);
      else st.queue.push(job);
      refresh();
      return true;
    }

    function queueSmeltJob(oven, recipe, fuel) {
      const st = ovenState(oven);
      if (countOf(recipe.ore) < 1) return false;
      if (countOf(fuel) < 1) return false;
      removeQtyItemFromInventory(recipe.ore, 1);
      removeQtyItemFromInventory(fuel, 1);
      const duration = fuel === 'coal_ore' ? recipe.coalTime : recipe.charcoalTime;
      const label = `Smelt ${ITEMS[recipe.bar].name} (${fuel === 'coal_ore' ? 'coal' : 'charcoal'})`;
      const job = { kind: 'smelt', label, remaining: duration, duration, output: { id: recipe.bar, qty: 1 } };
      if (!st.current) startJob(oven, job);
      else st.queue.push(job);
      refresh();
      return true;
    }

    function startJob(oven, job) {
      const st = ovenState(oven);
      st.current = job;
    }

    function tickSmithy(dt) {
      for (const oven of ctx.smithyOvens) {
        const st = oven.userData._smithy;
        if (!st) continue;
        if (st.current) {
          st.current.remaining -= dt;
          if (st.current.remaining <= 0) {
            const out = st.current.output;
            addToStacks(st.inventory, out.id, out.qty);
            st.current = null;
            if (st.queue.length > 0) {
              startJob(oven, st.queue.shift());
              refresh();
            } else {
              refresh();
            }
            if (oven === smithyCurrent) renderSmithyPanel();
          } else {
            if (oven === smithyCurrent) updateProgressBar(st.current);
          }
        }
      }
    }

    function updateProgressBar(job) {
      const bar = smithyPanel.querySelector('.smithy-progress');
      if (bar) {
        const fill = bar.querySelector('.smithy-progress-fill');
        const text = bar.querySelector('.smithy-progress-text');
        const pct = (1 - job.remaining / job.duration) * 100;
        fill.style.width = `${pct.toFixed(1)}%`;
        text.textContent = `${job.label} — ${job.remaining.toFixed(1)}s remaining`;
      }
    }

    function takeFromOven(oven, itemId, btnRow) {
      const st = ovenState(oven);
      const slot = st.inventory.find(s => s.id === itemId);
      if (!slot || slot.count <= 0) return false;
      slot.count -= 1;
      if (slot.count <= 0) {
        const i = st.inventory.indexOf(slot);
        st.inventory.splice(i, 1);
      }
      addItemToInventory(itemId, 1);
      refresh();
      renderSmithyPanel();
      return true;
    }

    function renderSmithyPanel() {
      const body = smithyPanel.querySelector('.smithy-body');
      const progress = smithyPanel.querySelector('.smithy-progress');
      const pfill = progress.querySelector('.smithy-progress-fill');
      const ptext = progress.querySelector('.smithy-progress-text');
      if (smithyCurrent) {
        smithyPanel.querySelector('h2').textContent = `Smithy Oven`;
      }
      const st = smithyCurrent ? ovenState(smithyCurrent) : null;
      progress.style.display = st && st.current ? 'block' : 'none';
      if (st && st.current) {
        const pct = (1 - st.current.remaining / st.current.duration) * 100;
        pfill.style.width = `${pct.toFixed(1)}%`;
        ptext.textContent = `${st.current.label} — ${st.current.remaining.toFixed(1)}s remaining`;
      }
      body.innerHTML = '';

      // inventory summary line (player inventory)
      const invLine = document.createElement('div');
      invLine.className = 'smithy-inv';
      invLine.textContent = `🪵 ${woodCount()} (fir ${countOf('fir_wood')} / oak ${countOf('oak_wood')}) · ⚫ ${countOf('charcoal')} · ⛏ Coal ${countOf('coal_ore')}`;
      body.appendChild(invLine);

      // ---- charcoal section ----
      const sect = document.createElement('div');
      sect.className = 'smithy-section';
      sect.innerHTML = '<span class="glyph">⚫</span><span>Charcoal (10s)</span>';
      body.appendChild(sect);
      for (const recipe of charcoalRecipes) {
        const inputsTxt = [];
        if (recipe.woodQty === 1) inputsTxt.push('1🪵');
        else if (recipe.woodQty === 4) inputsTxt.push('4🪵 + 1⚫');
        else inputsTxt.push('8🪵 + 1⛏ Coal');
        const row = document.createElement('div');
        row.className = 'smithy-item';
        row.innerHTML = `
          <span class="name">${recipe.label}</span>
          <span class="inputs">${inputsTxt.join(' + ')} → ${recipe.output.qty}⚫</span>
          <button class="smithy-start">Start</button>`;
        const btn = row.querySelector('button');
        btn.disabled = smithyCurrent ? !smithyInputsCheck(smithyCurrent, recipe) : true;
        btn.addEventListener('click', () => { queueCharcoalJob(smithyCurrent, recipe); renderSmithyPanel(); });
        body.appendChild(row);
      }

      // ---- smelt bars section ----
      const sectS = document.createElement('div');
      sectS.className = 'smithy-section';
      sectS.innerHTML = '<span class="glyph">⚒</span><span>Smelt bars</span>';
      body.appendChild(sectS);
      for (const recipe of smeltRecipes) {
        const bar = ITEMS[recipe.bar];
        const row = document.createElement('div');
        row.className = 'smithy-item smithy-smelt';
        const oreCount = countOf(recipe.ore);
        const coalTime = recipe.coalTime;
        const charTime = recipe.charcoalTime;
        row.innerHTML = `
          <span class="name">${bar.name}</span>
          <span class="chem">${oreCount}x ${recipe.chem}</span>
          <span class="plus">+</span>
          <button class="smithy-smelt-charcoal" data-fuel="charcoal">⚫ Charcoal (${charTime}s)</button>
          <span class="or">or</span>
          <button class="smithy-smelt-coal" data-fuel="coal_ore">⛏ Coal (${coalTime}s)</button>`;
        const charBtnEl = row.querySelector('.smithy-smelt-charcoal');
        const coalBtnEl = row.querySelector('.smithy-smelt-coal');
        charBtnEl.disabled = smithyCurrent ? (oreCount < 1 || countOf('charcoal') < 1) : true;
        charBtnEl.addEventListener('click', () => { queueSmeltJob(smithyCurrent, recipe, 'charcoal'); renderSmithyPanel(); });
        coalBtnEl.disabled = smithyCurrent ? (oreCount < 1 || countOf('coal_ore') < 1) : true;
        coalBtnEl.addEventListener('click', () => { queueSmeltJob(smithyCurrent, recipe, 'coal_ore'); renderSmithyPanel(); });
        body.appendChild(row);
      }

      // ---- oven queue (always shown, even when empty) ----
      const queueSection = document.createElement('div');
      queueSection.className = 'smithy-section';
      queueSection.innerHTML = `<span class="glyph">⏳</span><span>Queue</span><span class="smithy-note-inline">${st ? st.queue.length : 0} job(s)</span>`;
      body.appendChild(queueSection);
      if (st && st.queue.length > 0) {
        const stacked = new Map();
        for (const job of st.queue) {
          stacked.set(job.label, (stacked.get(job.label) || 0) + 1);
        }
        for (const [label, count] of stacked) {
          const queueRow = document.createElement('div');
          queueRow.className = 'smithy-note';
          queueRow.textContent = `${label} (x${count})`;
          body.appendChild(queueRow);
        }
      } else {
        const queueRow = document.createElement('div');
        queueRow.className = 'smithy-note empty';
        queueRow.textContent = 'Queue is empty';
        body.appendChild(queueRow);
      }
      if (st && st.current) {
        const note = document.createElement('div');
        note.className = 'smithy-note';
        note.textContent = 'Crafting in progress…';
        body.appendChild(note);
      }

      // ---- oven inventory ----
      if (st && st.inventory.length > 0) {
        const sectInv = document.createElement('div');
        sectInv.className = 'smithy-section';
        sectInv.innerHTML = '<span class="glyph">📦</span><span>Oven inventory</span>';
        body.appendChild(sectInv);
        const takeAllBtn = document.createElement('button');
        takeAllBtn.className = 'smithy-take-all';
        takeAllBtn.textContent = 'Take All';
        takeAllBtn.addEventListener('click', () => {
          for (const slot of st.inventory) {
            if (slot.count <= 0) continue;
            addItemToInventory(slot.id, slot.count);
            slot.count = 0;
          }
          st.inventory = st.inventory.filter(s => s.count > 0);
          refresh();
          renderSmithyPanel();
        });
        body.appendChild(takeAllBtn);
        for (const slot of st.inventory) {
          const it = ITEMS[slot.id];
          const row = document.createElement('div');
          row.className = 'smithy-item smithy-take';
          row.innerHTML = `
            <span class="name">${it.icon} ${it.name}</span>
            <span class="count">x${slot.count}</span>
            <button class="smithy-take-btn">Take</button>`;
          const btn = row.querySelector('button');
          btn.addEventListener('click', () => takeFromOven(smithyCurrent, slot.id));
          body.appendChild(row);
        }
      }
    }

    function openSmithyPanel(oven) {
      smithyCurrent = oven;
      smithyPanel.classList.add('open');
      renderSmithyPanel();
    }

    function closeSmithyPanel() {
      smithyCurrent = null;
      state.panelOpenedFromGrabbed = false;
      smithyPanel.classList.remove('open');
    }

    function isSmithyOpen() { return smithyPanel.classList.contains('open'); }

    smithyPanel.querySelector('.inv-close').addEventListener('click', () => closeSmithyPanel());



    /* ---- workbench crafting panel (pickaxes / axes / hammers) ---- */
    const craftingCats = [
      { id: 'pickaxe', label: 'Pickaxes', glyph: '⛏' },
      { id: 'axe', label: 'Axes', glyph: '🪓' },
      { id: 'hammer', label: 'Hammers', glyph: '🔨' },
    ];
    const woodRecipes = [
      { id: 'axe_wood_fir', cat: 'axe', woodId: 'fir_wood', wood: 25 },
      { id: 'axe_wood_oak', cat: 'axe', woodId: 'oak_wood', wood: 25 },
      { id: 'pickaxe_wood_oak', cat: 'pickaxe', woodId: 'oak_wood', wood: 25 },
    ];
    const oreVariants = [
      { variant: 'stone', material: 'raw_stone', label: 'Stone', time: 5 },
      { variant: 'iron', material: 'iron_ore', label: 'Iron', time: 8 },
      { variant: 'silver', material: 'silver_ore', label: 'Silver', time: 10 },
      { variant: 'gold', material: 'gold_ore', label: 'Gold', time: 12 },
      { variant: 'mythril', material: 'mythril_ore', label: 'Mythril', time: 15 },
      { variant: 'adamantite', material: 'adamantite_ore', label: 'Adamantite', time: 18 },
    ];

    const craftingRecipes = [];
    for (const wr of woodRecipes) {
      const cat = craftingCats.find(c => c.id === wr.cat);
      craftingRecipes.push({
        id: wr.id, cat: wr.cat, category: cat.label, glyph: cat.glyph,
        variant: wr.id.replace(`${wr.cat}_`,''), material: null, name: ITEMS[wr.id]?.name || wr.id,
        wood: wr.wood, woodId: wr.woodId, ore: 0, oreType: null, time: 5,
      });
    }
    for (const cat of craftingCats) {
      for (const ov of oreVariants) {
        craftingRecipes.push({
          id: `${cat.id}_${ov.variant}`, cat: cat.id, category: cat.label, glyph: cat.glyph,
          variant: ov.variant, material: ov.material, name: `${ov.label} ${cat.id[0].toUpperCase() + cat.id.slice(1)}`,
          wood: 10, woodId: null, ore: 15, oreType: ov.material, time: ov.time,
        });
      }
    }
    // correct names from ITEMS catalog
    for (const r of craftingRecipes) {
      const it = ITEMS[r.id];
      if (it) r.name = it.name;
    }

    const craftingPanel = document.createElement('div');
    craftingPanel.id = 'crafting-panel';
    craftingPanel.innerHTML = `
      <div class="inv-header"><h2></h2><button class="inv-close">✕</button></div>
      <div class="crafting-progress"><div class="crafting-progress-fill"></div><div class="crafting-progress-text"></div></div>
      <div class="crafting-inv"></div>
      <div class="crafting-body"></div>`;
    uiEl.appendChild(craftingPanel);
  makeDraggable(craftingPanel);

    let craftingCurrent = null;   // workbench inst the panel is opened for
    const expandedCats = new Set(['pickaxe']);

    function workbenchState(wb) {
      if (!wb.userData._crafting) wb.userData._crafting = { inventory: [], queue: [], current: null };
      return wb.userData._crafting;
    }

    function woodCountCraft() { return countOf('fir_wood') + countOf('oak_wood'); }

    function craftingCheck(recipe) {
      if (recipe.woodId) {
        if (countOf(recipe.woodId) < recipe.wood) return false;
      } else if (woodCountCraft() < recipe.wood) return false;
      if (recipe.oreType && countOf(recipe.oreType) < recipe.ore) return false;
      return true;
    }

    function craftingIngredients(recipe) {
      if (!recipe.oreType) {
        return `${recipe.wood}🪵 (${recipe.woodId === 'fir_wood' ? 'fir' : 'oak'})`;
      }
      return `${recipe.wood}🪵 + ${recipe.ore} ${ITEMS[recipe.oreType].icon} ${ITEMS[recipe.oreType].name}`;
    }

    function consumeCraftingWood(recipe) {
      let need = recipe.wood;
      const woodIds = recipe.woodId ? [recipe.woodId] : ['fir_wood', 'oak_wood'];
      for (const woodId of woodIds) {
        for (let i = 0; i < inv.length && need > 0; i++) {
          const slot = inv[i];
          if (slot && slot.id === woodId) {
            const n = Math.min(slot.count, need);
            slot.count -= n;
            if (slot.count <= 0) inv[i] = null;
            need -= n;
          }
        }
      }
      for (let s = 0; s < hotbar.length; s++) {
        if (hotbar[s] && !inv[hotbar[s].invIndex]) hotbar[s] = null;
      }
      return need;
    }

    function queueCraftingJob(workbench, recipe) {
      const st = workbenchState(workbench);
      if (!craftingCheck(recipe)) return false;
      const need = consumeCraftingWood(recipe);
      if (recipe.oreType) removeQtyItemFromInventory(recipe.oreType, recipe.ore);
      const item = ITEMS[recipe.id];
      const label = `${recipe.name}`;
      const job = { kind: 'craft', label, remaining: recipe.time, duration: recipe.time, output: { id: recipe.id, qty: 1 } };
      if (!st.current) st.current = job;
      else st.queue.push(job);
      refresh();
      return true;
    }

    function tickCrafting(dt) {
      for (const wb of ctx.workbenches) {
        const st = wb.userData._crafting;
        if (!st) continue;
        if (st.current) {
          st.current.remaining -= dt;
          if (st.current.remaining <= 0) {
            const out = st.current.output;
            addToStacks(st.inventory, out.id, out.qty);
            st.current = null;
            if (st.queue.length > 0) {
              st.current = st.queue.shift();
            }
            refresh();
            if (wb === craftingCurrent) renderCraftingPanel();
          } else {
            if (wb === craftingCurrent) updateCraftingProgressBar(st.current);
          }
        }
      }
    }

    function updateCraftingProgressBar(job) {
      const bar = craftingPanel.querySelector('.crafting-progress');
      if (bar) {
        const fill = bar.querySelector('.crafting-progress-fill');
        const text = bar.querySelector('.crafting-progress-text');
        const pct = (1 - job.remaining / job.duration) * 100;
        fill.style.width = `${pct.toFixed(1)}%`;
        text.textContent = `${job.label} — ${job.remaining.toFixed(1)}s remaining`;
      }
    }

    function takeFromWorkbench(workbench, itemId) {
      const st = workbenchState(workbench);
      const slot = st.inventory.find(s => s.id === itemId);
      if (!slot || slot.count <= 0) return false;
      slot.count -= 1;
      if (slot.count <= 0) {
        const i = st.inventory.indexOf(slot);
        st.inventory.splice(i, 1);
      }
      addItemToInventory(itemId, 1);
      refresh();
      renderCraftingPanel();
      return true;
    }

    function renderCraftingPanel() {
      const body = craftingPanel.querySelector('.crafting-body');
      const invLine = craftingPanel.querySelector('.crafting-inv');
      const progress = craftingPanel.querySelector('.crafting-progress');
      const pfill = progress.querySelector('.crafting-progress-fill');
      const ptext = progress.querySelector('.crafting-progress-text');
      if (craftingCurrent) craftingPanel.querySelector('h2').textContent = 'Crafting Table';
      const st = craftingCurrent ? workbenchState(craftingCurrent) : null;
      progress.style.display = st && st.current ? 'block' : 'none';
      if (st && st.current) {
        const pct = (1 - st.current.remaining / st.current.duration) * 100;
        pfill.style.width = `${pct.toFixed(1)}%`;
        ptext.textContent = `${st.current.label} — ${st.current.remaining.toFixed(1)}s remaining`;
      }
      invLine.textContent = `🪵 ${woodCountCraft()} (fir ${countOf('fir_wood')} / oak ${countOf('oak_wood')}) · 🪨 ${countOf('raw_stone')} · Fe ${countOf('iron_ore')} · Ag ${countOf('silver_ore')} · Au ${countOf('gold_ore')} · M ${countOf('mythril_ore')} · Ad ${countOf('adamantite_ore')}`;
      body.innerHTML = '';
      for (const cat of craftingCats) {
        const head = document.createElement('div');
        head.className = 'crafting-cat-head';
        head.innerHTML = `<span class="glyph">${cat.glyph}</span><span>${cat.label}</span><span class="crafting-count">${craftingRecipes.filter(r => r.cat === cat.id).length} tools</span><span class="crafting-toggle">${expandedCats.has(cat.id) ? '▾' : '▸'}</span>`;
        body.appendChild(head);
        head.addEventListener('click', () => {
          if (expandedCats.has(cat.id)) expandedCats.delete(cat.id);
          else expandedCats.add(cat.id);
          renderCraftingPanel();
        });
        if (!expandedCats.has(cat.id)) continue;
        const items = craftingRecipes.filter(r => r.cat === cat.id);
        for (const recipe of items) {
          const item = ITEMS[recipe.id];
          const row = document.createElement('div');
          row.className = 'crafting-item';
          const ok = craftingCurrent ? craftingCheck(recipe) : false;
          const timeStr = recipe.time;
          row.innerHTML = `
            <span class="glyph">${item.icon}</span>
            <span class="name">${item.name}</span>
            <span class="inputs">${craftingIngredients(recipe)}</span>
            <span class="owned">${countOf(recipe.id)}x</span>
            <span class="time">${timeStr}s</span>
            <button class="crafting-craft">Craft</button>`;
          const btn = row.querySelector('button');
          btn.disabled = !ok;
          btn.addEventListener('click', () => { queueCraftingJob(craftingCurrent, recipe); renderCraftingPanel(); });
          body.appendChild(row);
        }
      }

      // ---- crafting queue ----
      const queueSection = document.createElement('div');
      queueSection.className = 'crafting-cat-head';
      queueSection.innerHTML = `<span class="glyph">⏳</span><span>Queue</span><span class="crafting-count">${st ? st.queue.length : 0} job(s)</span>`;
      body.appendChild(queueSection);
      if (st && st.queue.length > 0) {
        const stacked = new Map();
        for (const job of st.queue) {
          stacked.set(job.label, (stacked.get(job.label) || 0) + 1);
        }
        for (const [label, count] of stacked) {
          const queueRow = document.createElement('div');
          queueRow.className = 'crafting-note';
          queueRow.textContent = `${label} (x${count})`;
          body.appendChild(queueRow);
        }
      } else {
        const queueRow = document.createElement('div');
        queueRow.className = 'crafting-note empty';
        queueRow.textContent = 'Queue is empty';
        body.appendChild(queueRow);
      }
      if (st && st.current) {
        const note = document.createElement('div');
        note.className = 'crafting-note';
        note.textContent = 'Crafting in progress…';
        body.appendChild(note);
      }

      // ---- workbench inventory ----
      if (st && st.inventory.length > 0) {
        const sectInv = document.createElement('div');
        sectInv.className = 'crafting-cat-head';
        sectInv.innerHTML = '<span class="glyph">📦</span><span>Workbench inventory</span>';
        body.appendChild(sectInv);
        const takeAllBtn = document.createElement('button');
        takeAllBtn.className = 'crafting-take-all';
        takeAllBtn.textContent = 'Take All';
        takeAllBtn.addEventListener('click', () => {
          for (const slot of st.inventory) {
            if (slot.count <= 0) continue;
            addItemToInventory(slot.id, slot.count);
            slot.count = 0;
          }
          st.inventory = st.inventory.filter(s => s.count > 0);
          refresh();
          renderCraftingPanel();
        });
        body.appendChild(takeAllBtn);
        for (const slot of st.inventory) {
          const it = ITEMS[slot.id];
          const row = document.createElement('div');
          row.className = 'crafting-item';
          row.innerHTML = `
            <span class="glyph">${it.icon}</span>
            <span class="name">${it.name}</span>
            <span class="owned">x${slot.count}</span>
            <button class="crafting-craft crafting-take-btn">Take</button>`;
          const btn = row.querySelector('button');
          btn.addEventListener('click', () => takeFromWorkbench(craftingCurrent, slot.id));
          body.appendChild(row);
        }
      }
    }

    function openCraftingPanel(workbench) {
      craftingCurrent = workbench;
      craftingPanel.classList.add('open');
      renderCraftingPanel();
    }

    function closeCraftingPanel() {
      craftingCurrent = null;
      state.panelOpenedFromGrabbed = false;
      craftingPanel.classList.remove('open');
    }

    function isCraftingOpen() { return craftingPanel.classList.contains('open'); }

    craftingPanel.querySelector('.inv-close').addEventListener('click', () => closeCraftingPanel());

    /* ---- time & weather panel (F9) ---- */
    const timeWeatherPanel = document.createElement('div');
    timeWeatherPanel.id = 'time-weather-panel';
    timeWeatherPanel.innerHTML = `
      <div class="inv-header"><h2>Time & Weather</h2><button class="inv-close">✕</button></div>
      <div class="tw-body"></div>`;
    uiEl.appendChild(timeWeatherPanel);
    makeDraggable(timeWeatherPanel);

    function daySeconds() {
      return state.ingameTime % INGAME_DAY_SECONDS;
    }

    function timeLabel() {
      const d = daySeconds();
      const hours = Math.floor(d / 3600);
      const minutes = Math.floor((d % 3600) / 60);
      const day = Math.floor(state.ingameTime / INGAME_DAY_SECONDS) + 1;
      return `Day ${day} — ${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
    }

    function setDaySeconds(seconds) {
      const day = Math.floor(state.ingameTime / INGAME_DAY_SECONDS);
      state.ingameTime = day * INGAME_DAY_SECONDS + seconds;
      refresh();
      renderTimeWeatherPanel();
    }

    function nudgeSeconds(delta) {
      const day = Math.floor(state.ingameTime / INGAME_DAY_SECONDS);
      let d = (state.ingameTime % INGAME_DAY_SECONDS) + delta;
      d = Math.max(0, Math.min(INGAME_DAY_SECONDS - 1, d));
      state.ingameTime = day * INGAME_DAY_SECONDS + d;
      refresh();
      renderTimeWeatherPanel();
    }

    function presetTime(hours) {
      setDaySeconds(hours * 3600);
    }

    function renderTimeWeatherPanel() {
      const body = timeWeatherPanel.querySelector('.tw-body');
      const d = daySeconds();
      const hours = d / 3600;
      const override = isWeatherOverride();
      const tier = getWeatherTier();
      const clockStr = timeLabel();
      body.innerHTML = `
        <div class="tw-clock">
          <span class="tw-day">${clockStr}</span>
        </div>
        <div class="tw-row">
          <label class="tw-slider-label">Time of day</label>
          <input type="range" class="tw-slider" min="0" max="${INGAME_DAY_HOURS}" step="0.05" value="${hours.toFixed(2)}">
          <span class="tw-slider-value">${String(Math.floor(hours)).padStart(2, '0')}:${String(Math.floor((hours % 1) * 60)).padStart(2, '0')}</span>
        </div>
        <div class="tw-buttons">
          <button class="tw-btn" data-nudge="-1800">−30m</button>
          <button class="tw-btn" data-nudge="1800">+30m</button>
          <button class="tw-btn" data-preset="1.5">🌅 Sunrise</button>
          <button class="tw-btn" data-preset="3.0">☀ Noon</button>
          <button class="tw-btn" data-preset="5.5">🌇 Sunset</button>
          <button class="tw-btn" data-preset="0.5">🌙 Night</button>
        </div>
        <div class="tw-heading">Weather</div>
        <div class="tw-buttons">
          <button class="tw-btn tw-auto ${!override ? 'tw-active' : ''}" data-override="auto">Auto</button>
          ${WEATHER_TIERS.map((label, i) => `<button class="tw-btn ${tier === i ? 'tw-active' : ''}" data-tier="${i}">${label}</button>`).join('')}
        </div>
        <div class="tw-note">${override ? 'Weather pinned — press Auto to return to time-driven weather' : `Auto — ${WEATHER_TIERS[tier]} (time-driven)`} · Press <b>F9</b> or <b>ESC</b> to close</div>`;
      body.querySelector('.tw-slider').addEventListener('input', (e) => {
        setDaySeconds(Number(e.target.value) * 3600);
      });
      body.querySelectorAll('[data-nudge]').forEach(b => b.addEventListener('click', () => nudgeSeconds(Number(b.dataset.nudge))));
      body.querySelectorAll('[data-preset]').forEach(b => b.addEventListener('click', () => presetTime(Number(b.dataset.preset))));
      body.querySelectorAll('[data-override]').forEach(b => b.addEventListener('click', () => {
        clearWeatherOverride();
        refresh(); renderTimeWeatherPanel();
      }));
      body.querySelectorAll('[data-tier]').forEach(b => b.addEventListener('click', () => {
        setWeatherOverride(Number(b.dataset.tier));
        refresh(); renderTimeWeatherPanel();
      }));
    }

    function tickTimeWeatherPanel() {
      if (!isTimeWeatherOpen()) return;
      const body = timeWeatherPanel.querySelector('.tw-body');
      if (!body) return;
      const d = daySeconds();
      const hours = d / 3600;
      const dayEl = body.querySelector('.tw-day');
      const sliderEl = body.querySelector('.tw-slider');
      const valEl = body.querySelector('.tw-slider-value');
      if (dayEl) dayEl.textContent = timeLabel();
      if (sliderEl && !sliderEl.matches(':focus')) sliderEl.value = String(hours.toFixed(2));
      if (valEl) valEl.textContent = `${String(Math.floor(hours)).padStart(2, '0')}:${String(Math.floor((hours % 1) * 60)).padStart(2, '0')}`;
      const override = isWeatherOverride();
      const tier = getWeatherTier();
      const autoBtn = body.querySelector('[data-override="auto"]');
      if (autoBtn) autoBtn.classList.toggle('tw-active', !override);
      body.querySelectorAll('[data-tier]').forEach(b => b.classList.toggle('tw-active', tier === Number(b.dataset.tier)));
      const note = body.querySelector('.tw-note');
      if (note) note.innerHTML = `${override ? 'Weather pinned — press Auto to return to time-driven weather' : `Auto — ${WEATHER_TIERS[tier]} (time-driven)`} · Press <b>F9</b> or <b>ESC</b> to close`;
    }

    function openTimeWeatherPanel() {
      timeWeatherPanel.classList.add('open');
      state.keys.clear();
      renderTimeWeatherPanel();
    }

    function closeTimeWeatherPanel() {
      timeWeatherPanel.classList.remove('open');
    }

    function isTimeWeatherOpen() { return timeWeatherPanel.classList.contains('open'); }

    timeWeatherPanel.querySelector('.inv-close').addEventListener('click', () => closeTimeWeatherPanel());

    /* ---- build panel: buildable list (hammer in hand, press F) ---- */
    const buildPanel = document.createElement('div');
    buildPanel.id = 'build-panel';
    buildPanel.innerHTML = `
      <div class="inv-header"><h2></h2><button class="inv-close">✕</button></div>
      <div class="build-note"></div>
      <div class="build-body"></div>`;
    uiEl.appendChild(buildPanel);
  makeDraggable(buildPanel);

    const buildExpanded = new Set(['crafting', 'tileset', 'models', 'entities', 'npcs', 'enemies']);

    const BUILD_CATEGORIES = [
      {
        id: 'models', glyph: '🧍', label: 'Models',
        items: [
          { id: 'model_male', name: 'Male Base Model', icon: '🧍', desc: 'fantasy_base_male.glb' },
          { id: 'model_female', name: 'Female Base Model', icon: '🧍', desc: 'fantasy_base_female.glb' },
        ],
      },
      {
        id: 'entities', glyph: '📦', label: 'Entities (Chests)',
        items: [
          { id: 'chest_normal', name: 'Chest', icon: '🧺', desc: 'chest.glb' },
          { id: 'chest_loot', name: 'Loot Chest', icon: '💰', desc: 'loot_chest.glb' },
        ],
      },
      {
        id: 'npcs', glyph: '👤', label: 'NPCs',
        items: [
          { id: 'npc_shop', name: 'Shopkeeper', icon: '🛒', desc: 'Shop keeper (male by default; gender selectable in editor)' },
          { id: 'npc_quest', name: 'Questgiver', icon: '❓', desc: 'Questgiver (male by default; gender selectable in editor)' },
        ],
      },
      {
        id: 'enemies', glyph: '🐀', label: 'Enemies',
        items: [
          { id: 'enemy_rat', name: 'Rat', icon: '🐀', desc: 'rat.glb' },
        ],
      },
      {
        id: 'crafting', glyph: '⚒', label: 'Crafting Table & Smithy Oven',
        items: [
          { id: 'workbench', name: 'Crafting Table', icon: '🛠', desc: 'A workbench for crafting tools & hammers' },
          { id: 'smithy_oven', name: 'Smithy Oven', icon: '🔥', desc: 'Smelt ore and forge bars' },
        ],
      },
      {
        id: 'tileset', glyph: '🏠', label: 'Wooden Building Tileset',
        items: [
          { id: 'tile_floor', name: 'Floor', icon: '🪵', desc: 'Tile_Floor_Wood' },
          { id: 'tile_wall', name: 'Solid Wall', icon: '🧱', desc: 'Tile_Wall_Wood' },
          { id: 'tile_window', name: 'Window Wall', icon: '🪟', desc: 'Tile_Wall_Window' },
          { id: 'tile_door', name: 'Door Wall', icon: '🚪', desc: 'Tile_Wall_Door' },
          { id: 'prop_door', name: 'Door Prop', icon: '🚪', desc: 'Prop_Door_Wood — only placeable inside a Door Wall' },
          { id: 'tile_roof_slope', name: 'Roof Slope', icon: '🏠', desc: 'Tile_Roof_Slope' },
          { id: 'tile_corner', name: 'Corner Post', icon: '📌', desc: 'Tile_Corner_Post' },
          { id: 'tile_stairs', name: 'Stairs', icon: '🪜', desc: 'Tile_Stairs_Wood' },
          { id: 'tile_gable', name: 'Roof Gable', icon: '🏠', desc: 'Tile_Roof_Gable' },
        ],
      },
    ];

    function renderBuildPanel() {
      const body = buildPanel.querySelector('.build-body');
      const note = buildPanel.querySelector('.build-note');
      buildPanel.querySelector('h2').textContent = 'Build';
      body.innerHTML = '';
      note.textContent = state.editorMode ? 'Map Editor — press F to close' : 'Hammer in hand — press F to close';
      for (const cat of BUILD_CATEGORIES) {
        const head = document.createElement('div');
        head.className = 'build-cat-head';
        const expanded = buildExpanded.has(cat.id);
        head.innerHTML = `<span class="glyph">${cat.glyph}</span><span>${cat.label}</span><span class="build-count">${cat.items.length}</span><span class="build-toggle">${expanded ? '▾' : '▸'}</span>`;
        body.appendChild(head);
        head.addEventListener('click', () => {
          if (expanded) buildExpanded.delete(cat.id);
          else buildExpanded.add(cat.id);
          renderBuildPanel();
        });
        if (!expanded) continue;
        for (const item of cat.items) {
          const row = document.createElement('div');
          row.className = 'build-item';
          row.innerHTML = `<span class="glyph">${item.icon}</span><span class="name">${item.name}</span><span class="desc">${item.desc}</span>`;
          row.addEventListener('click', () => {
            closeBuildPanel();
            enterPlacement(item.id);
          });
          body.appendChild(row);
        }
      }
    }

    function openBuildPanel() {
      buildPanel.classList.add('open');
      renderBuildPanel();
    }

    function closeBuildPanel() {
      buildPanel.classList.remove('open');
    }

    function isBuildOpen() { return buildPanel.classList.contains('open'); }

    buildPanel.querySelector('.inv-close').addEventListener('click', () => closeBuildPanel());

    /* ---- presets: saved per enemy/NPC type, persisted in localStorage ---- */
    const PRESETS_KEY = 'beledarian_presets_v1';
    function loadPresetStore() {
      try { return JSON.parse(localStorage.getItem(PRESETS_KEY) || '{}'); } catch { return {}; }
    }
    function savePresetStore(store) {
      try { localStorage.setItem(PRESETS_KEY, JSON.stringify(store)); } catch (e) { console.warn('[presets] save failed', e); }
    }
    function presetKeyForEnemy(enemy) {
      return `enemy:${(enemy.name || 'rat').toLowerCase()}`;
    }
    function presetKeyForNPC(npc) {
      return `npc:${npc.role === 'shop' ? 'shop' : 'quest'}`;
    }
    function readPresets(key) {
      const store = loadPresetStore();
      const arr = store[key];
      return Array.isArray(arr) ? arr : [];
    }
    function writePresets(key, arr) {
      const store = loadPresetStore();
      store[key] = arr;
      savePresetStore(store);
    }

    function serialiseEnemyPreset(enemy) {
      return {
        name: '', lvl: enemy.lvl || 1,
        inventory: (enemy.inventory || []).map(s => ({ id: s.id, count: s.count, chance: s.chance ?? 100 })),
      };
    }
    function serialiseNPCPreset(npc, name) {
      return {
        name, lvl: npc.lvl || 1,
        inventory: (npc.inventory || []).map(s => ({ id: s.id, count: s.count, price: s.price || 0 })),
        quests: (npc.quests || []).map(q => JSON.parse(JSON.stringify(normalizeQuest(q)))),
      };
    }

    function renderPresetSection(body, key, current, kind, refreshFn, applyFn) {
      const head = document.createElement('div');
      head.className = 'editor-section-head';
      head.innerHTML = '<span class="glyph">🧩</span><span>Presets (saved per type)</span>';
      body.appendChild(head);
      const presets = readPresets(key);
      if (!presets.length) {
        const empty = document.createElement('div');
        empty.className = 'editor-preset-empty';
        empty.textContent = 'No saved presets for this type yet.';
        body.appendChild(empty);
      }
      for (const p of presets) {
        const row = document.createElement('div');
        row.className = 'editor-preset-row';
        const counts = (p.inventory || []).length;
        const qCount = (p.quests || []).length;
        const parts = [`Lvl ${p.lvl || 1}`, `${counts} item${counts === 1 ? '' : 's'}`];
        if (qCount) parts.push(`${qCount} quest${qCount === 1 ? '' : 's'}`);
        row.innerHTML = `<span class="name">${p.name}</span><span class="cls">${parts.join(' · ')}</span><button class="editor-preset-apply">Apply</button><button class="editor-preset-delete">✕</button>`;
        row.querySelector('.editor-preset-apply').addEventListener('click', () => {
          applyFn(p);
          refreshFn();
          refresh();
        });
        row.querySelector('.editor-preset-delete').addEventListener('click', () => {
          writePresets(key, readPresets(key).filter(x => x.id !== p.id));
          refreshFn();
        });
        body.appendChild(row);
      }
      const saveRow = document.createElement('div');
      saveRow.className = 'editor-preset-save';
      saveRow.innerHTML = `<input type="text" class="editor-preset-name" placeholder="Preset name"><button class="editor-preset-save-btn">Save</button>`;
      const nameInput = saveRow.querySelector('.editor-preset-name');
      saveRow.querySelector('.editor-preset-save-btn').addEventListener('click', () => {
        const name = nameInput.value.trim();
        if (!name) return;
        const presets = readPresets(key);
        const base = kind === 'enemy' ? serialiseEnemyPreset(current) : serialiseNPCPreset(current, name);
        base.name = name;
        base.id = `p_${Date.now().toString(36)}_${presets.length + 1}`;
        presets.push(base);
        writePresets(key, presets);
        refreshFn();
      });
      body.appendChild(saveRow);
    }

    /* ---- map-editor NPC editor + player inventory (all game items) ---- */
    let npcEditorCurrent = null;
    let npcEditorPanel = document.createElement('div');
    npcEditorPanel.id = 'npc-editor-panel';
    npcEditorPanel.innerHTML = `
      <div class="inv-header"><h2></h2><button class="inv-close">✕</button></div>
      <div class="npc-editor-body"></div>`;
    uiEl.appendChild(npcEditorPanel);
    makeDraggable(npcEditorPanel);

    const ITEMS_LIST = Object.values(ITEMS);

    /* ---- NPC id helpers ----
       Each NPC has a unique identifier (npc.id) used for stuff like quest
       delivery destinations; names are display-only. ---- */
    function npcOptionsList(selectedId) {
      return (ctx.npcs || []).map(n =>
        `<option value="${n.id}" ${selectedId === n.id ? 'selected' : ''}>${n.name} (${n.id})</option>`
      ).join('');
    }
    function npcDisplayName(id) {
      const n = (ctx.npcs || []).find(x => x.id === id);
      return n ? n.name : (id || '');
    }

    function isNPCEditorOpen() { return npcEditorPanel.classList.contains('open'); }
    function closeNPCEditorPanel() {
      npcEditorCurrent = null;
      npcEditorPanel.classList.remove('open');
      state.keys.clear();
    }

    function refreshNPCEditor() {
      if (!npcEditorCurrent) return;
      renderNPCEditorPanel();
    }

    function renderNPCEditorPanel() {
      if (!npcEditorCurrent || !isNPCEditorOpen()) return;
      const npc = npcEditorCurrent;
      const body = npcEditorPanel.querySelector('.npc-editor-body');
      body.innerHTML = '';
      const isShop = npc.role === 'shop';
      npcEditorPanel.querySelector('h2').textContent =
        `${npc.name} · id: ${npc.id} — ${isShop ? 'Shopkeeper' : 'Questgiver'} (Lvl ${npc.lvl}) · Editor`;

      const levelRow = document.createElement('div');
      levelRow.className = 'editor-level-row';
      levelRow.innerHTML = `
        <span class="glyph">⭐</span><span class="name">Level</span>
        <input type="number" min="1" value="${npc.lvl || 1}" class="editor-level-input">`;
      body.appendChild(levelRow);
      levelRow.querySelector('.editor-level-input').addEventListener('input', () => {
        npc.lvl = Math.max(1, parseInt(levelRow.querySelector('.editor-level-input').value, 10) || 1);
        npc.lvlPoints = lvlPointsFor(npc.lvl);
        refreshNPCEditor();
        refresh();
      });

      const genderRow = document.createElement('div');
      genderRow.className = 'editor-level-row';
      genderRow.innerHTML = `
        <span class="glyph">⚧</span><span class="name">Gender</span>
        <select class="editor-gender-input">
          <option value="male" ${(npc.gender || 'male') === 'male' ? 'selected' : ''}>Male</option>
          <option value="female" ${npc.gender === 'female' ? 'selected' : ''}>Female</option>
        </select>`;
      body.appendChild(genderRow);
      genderRow.querySelector('.editor-gender-input').addEventListener('change', async () => {
        const v = genderRow.querySelector('.editor-gender-input').value;
        await setNPCGender(npc, v);
        refreshNPCEditor();
        refresh();
      });

      renderPresetSection(body, presetKeyForNPC(npc), npc, 'npc', refreshNPCEditor, (p) => {
        npc.lvl = Math.max(1, parseInt(p.lvl, 10) || 1);
        npc.lvlPoints = lvlPointsFor(npc.lvl);
        npc.inventory = (p.inventory || []).map(s => ({ id: s.id, count: Math.max(1, parseInt(s.count, 10) || 1), price: Math.max(0, parseInt(s.price, 10) || 0) }));
        npc.quests = (p.quests || []).map(q => normalizeQuest(q)).filter(Boolean);
        refreshNPCEditor();
      });

      if (isShop) {
        const head = document.createElement('div');
        head.className = 'editor-section-head';
        head.innerHTML = '<span class="glyph">🛒</span><span>Inventory</span>';
        body.appendChild(head);
        for (const slot of npc.inventory) {
          const item = ITEMS[slot.id];
          if (!item) continue;
          const row = document.createElement('div');
          row.className = 'editor-item-row';
          row.innerHTML = `
            <span class="glyph">${item.icon}</span>
            <span class="name">${item.name}</span>
            <input type="number" min="1" value="${slot.count}" class="editor-count-input" data-id="${slot.id}">
            <span class="price">🪙</span>
            <input type="number" min="0" value="${slot.price || 0}" class="editor-price-input" data-id="${slot.id}">
            <button class="editor-remove" data-id="${slot.id}">✕</button>`;
          row.querySelector('.editor-count-input').addEventListener('change', () => {
            slot.count = Math.max(1, parseInt(row.querySelector('.editor-count-input').value, 10) || 1);
            refreshNPCEditor();
            refresh();
          });
          row.querySelector('.editor-price-input').addEventListener('change', () => {
            slot.price = Math.max(0, parseInt(row.querySelector('.editor-price-input').value, 10) || 0);
            refreshNPCEditor();
            refresh();
          });
          row.querySelector('.editor-remove').addEventListener('click', () => {
            npc.inventory = npc.inventory.filter(s => s.id !== slot.id);
            refreshNPCEditor();
            renderEditorInventoryPanel();
            refresh();
          });
          body.appendChild(row);
        }
        const addHead = document.createElement('div');
        addHead.className = 'editor-section-head';
        addHead.innerHTML = '<span class="glyph">🧺</span><span>Add Item</span>';
        body.appendChild(addHead);
        for (const item of ITEMS_LIST) {
          const row = document.createElement('div');
          row.className = 'editor-item-row';
          row.innerHTML = `
            <span class="glyph">${item.icon}</span>
            <span class="name">${item.name}</span>
            <span class="cls">${item.cls}</span>
            <button class="editor-add" data-id="${item.id}">+ Add</button>`;
          row.querySelector('.editor-add').addEventListener('click', () => {
            const existing = npc.inventory.find(s => s.id === item.id);
            if (existing) {
              existing.count += 1;
            } else {
              npc.inventory.push({ id: item.id, count: 1, price: 5 });
            }
            refreshNPCEditor();
            renderEditorInventoryPanel();
            refresh();
          });
          body.appendChild(row);
        }
      } else {
        // questgiver
        const head = document.createElement('div');
        head.className = 'editor-section-head';
        head.innerHTML = '<span class="glyph">❓</span><span>Quests</span>';
        body.appendChild(head);
        for (const questRaw of npc.quests) {
          const q = normalizeQuest(questRaw);
          if (!q) continue;
          const row = document.createElement('div');
          row.className = 'editor-quest-row';
          const typeIcons = { gathering: '🧺', headhunter: '🗡️', delivery: '📜' };
          row.innerHTML = `
            <span class="glyph">${typeIcons[q.type] || '❓'}</span>
            <span class="name">${q.name}</span>
            <span class="type">${(QUEST_TYPES[q.type] || { label: q.type }).label}</span>
            <button class="editor-quest-remove" data-id="${q.id}">✕</button>`;
          const details = document.createElement('div');
          details.className = 'editor-quest-details';
          details.innerHTML = `
            <label>Name <input type="text" class="editor-quest-name" value="${q.name}"></label>
            <label>Count <input type="number" min="1" class="editor-quest-count" value="${q.count}"></label>
            <label>Reward <select class="editor-quest-reward">${ITEMS_LIST.map(i => `<option value="${i.id}">${i.name}</option>`).join('')}</select></label>
            <label>Reward count <input type="number" min="1" class="editor-quest-reward-count" value="${q.rewardCount || 1}"></label>
            <label>Target <input type="text" class="editor-quest-target" value="${q.target || q.targetItem || ''}" placeholder="rat / item"></label>
            <label>Destination <select class="editor-quest-target-npc">${npcOptionsList(q.targetNPC)}</select></label>`;
          details.querySelector('.editor-quest-reward').value = q.reward;
          const nameInput = details.querySelector('.editor-quest-name');
          nameInput.addEventListener('input', () => { q.name = nameInput.value; refreshNPCEditor(); });
          details.querySelector('.editor-quest-count').addEventListener('input', () => {
            q.count = Math.max(1, parseInt(details.querySelector('.editor-quest-count').value, 10) || 1);
            refreshNPCEditor();
          });
          details.querySelector('.editor-quest-reward').addEventListener('change', () => {
            q.reward = details.querySelector('.editor-quest-reward').value;
            refreshNPCEditor();
          });
          details.querySelector('.editor-quest-reward-count').addEventListener('input', () => {
            q.rewardCount = Math.max(1, parseInt(details.querySelector('.editor-quest-reward-count').value, 10) || 1);
            refreshNPCEditor();
          });
          const targetInput = details.querySelector('.editor-quest-target');
          targetInput.addEventListener('input', () => {
            const v = targetInput.value.trim();
            if (q.type === 'gathering') {
              q.item = v; q.targetItem = v; q.target = null;
            } else if (q.type === 'headhunter') {
              q.target = v; q.targetItem = null; q.item = null;
            } else if (q.type === 'delivery') {
              q.item = v; q.targetItem = v; q.target = null;
            }
            refreshNPCEditor();
          });
          const targetNpcInput = details.querySelector('.editor-quest-target-npc');
          targetNpcInput.addEventListener('change', () => { q.targetNPC = targetNpcInput.value; refreshNPCEditor(); });
          row.querySelector('.editor-quest-remove').addEventListener('click', () => {
            npc.quests = npc.quests.filter(x => (normalizeQuest(x)?.id) !== q.id);
            refreshNPCEditor();
            refresh();
          });
          row.appendChild(details);
          body.appendChild(row);
        }

        const addHead = document.createElement('div');
        addHead.className = 'editor-section-head';
        addHead.innerHTML = '<span class="glyph">＋</span><span>Add Quest</span>';
        body.appendChild(addHead);
        const addForm = document.createElement('div');
        addForm.className = 'editor-add-quest-form';
        addForm.innerHTML = `
          <label>Type
            <select class="editor-quest-type">
              <option value="gathering">Gathering</option>
              <option value="headhunter">Headhunter</option>
              <option value="delivery">Delivery</option>
            </select>
          </label>
          <label>Name <input type="text" class="editor-quest-name-input" placeholder="Quest name"></label>
          <label>Count <input type="number" min="1" class="editor-quest-count-input" value="3"></label>
          <label>Item / Target <input type="text" class="editor-quest-item-input" placeholder="oak_wood / rat / scroll"></label>
          <label>Destination <select class="editor-quest-target-npc-input">${npcOptionsList('')}</select></label>
          <label>Reward
            <select class="editor-quest-reward-input">${ITEMS_LIST.map(i => `<option value="${i.id}">${i.name}</option>`).join('')}</select>
          </label>
          <label>Reward count <input type="number" min="1" class="editor-quest-reward-count-input" value="1"></label>
          <button class="editor-quest-add">Add Quest</button>`;
        addForm.querySelector('.editor-quest-type').addEventListener('change', () => {
          const type = addForm.querySelector('.editor-quest-type').value;
          const itemPlaceholder = type === 'gathering' ? 'oak_wood / fir_wood / raw_stone'
            : type === 'headhunter' ? 'rat'
            : 'scroll';
          addForm.querySelector('.editor-quest-item-input').placeholder = itemPlaceholder;
          const destLabel = addForm.querySelector('.editor-quest-target-npc-input');
          destLabel.classList.toggle('hidden', type !== 'delivery');
        });
        addForm.querySelector('.editor-quest-add').addEventListener('click', () => {
          const type = addForm.querySelector('.editor-quest-type').value;
          const item = addForm.querySelector('.editor-quest-item-input').value.trim();
          const name = addForm.querySelector('.editor-quest-name-input').value.trim();
          const count = Math.max(1, parseInt(addForm.querySelector('.editor-quest-count-input').value, 10) || 1);
          const reward = addForm.querySelector('.editor-quest-reward-input').value;
          const rewardCount = Math.max(1, parseInt(addForm.querySelector('.editor-quest-reward-count-input').value, 10) || 1);
          const dest = addForm.querySelector('.editor-quest-target-npc-input').value;
          const destName = npcDisplayName(dest);
          const desc = `${(QUEST_TYPES[type] || { label: type }).label}: ${name || (type === 'gathering' ? `Collect ${count} × ${item}` : type === 'headhunter' ? `Kill ${count} × ${item}` : `Deliver ${item} to ${destName}`)}`;
          let q;
          if (type === 'gathering') {
            q = makeGatherQuest({ name: name || `Collect ${count} × ${item}`, item, count, reward, rewardCount });
          } else if (type === 'headhunter') {
            q = makeHeadhunterQuest({ name: name || `Kill ${count} × ${item}`, target: item, count, reward, rewardCount });
          } else {
            q = makeDeliveryQuest({ name: name || `Deliver ${item} to ${destName}`, item, targetNPC: dest, count: 1, reward, rewardCount });
          }
          q.desc = desc;
          npc.quests = [...npc.quests, q];
          addForm.querySelector('.editor-quest-name-input').value = '';
          addForm.querySelector('.editor-quest-item-input').value = '';
          refreshNPCEditor();
          refresh();
        });
        body.appendChild(addForm);
      }
    }

    function openNPCEditorPanel(npc) {
      npcEditorCurrent = npc;
      npcEditorPanel.classList.add('open');
      state.keys.clear();
      renderNPCEditorPanel();
    }

    function toggleNPCEditor(npc) {
      const open = !isNPCEditorOpen();
      if (open) { closeNPCEditorPanel(); openNPCEditorPanel(npc); }
      else closeNPCEditorPanel();
      return isNPCEditorOpen();
    }

    npcEditorPanel.querySelector('.inv-close').addEventListener('click', () => closeNPCEditorPanel());

    /* ---- enemy editor panel (map editor: edit an enemy's level and loot) ---- */
    let enemyEditorCurrent = null;
    let enemyEditorPanel = document.createElement('div');
    enemyEditorPanel.id = 'enemy-editor-panel';
    enemyEditorPanel.innerHTML = `
      <div class="inv-header"><h2></h2><button class="inv-close">✕</button></div>
      <div class="enemy-editor-body"></div>`;
    uiEl.appendChild(enemyEditorPanel);
    makeDraggable(enemyEditorPanel);

    function isEnemyEditorOpen() { return enemyEditorPanel.classList.contains('open'); }
    function closeEnemyEditorPanel() {
      enemyEditorCurrent = null;
      enemyEditorPanel.classList.remove('open');
      state.keys.clear();
    }

    function refreshEnemyEditor() {
      if (!enemyEditorCurrent) return;
      renderEnemyEditorPanel();
    }

    function renderEnemyEditorPanel() {
      if (!enemyEditorCurrent || !isEnemyEditorOpen()) return;
      const enemy = enemyEditorCurrent;
      const body = enemyEditorPanel.querySelector('.enemy-editor-body');
      body.innerHTML = '';
      enemyEditorPanel.querySelector('h2').textContent =
        `${enemy.name} · Lvl ${enemy.lvl || 1} · Editor`;

      const levelRow = document.createElement('div');
      levelRow.className = 'editor-level-row';
      levelRow.innerHTML = `
        <span class="glyph">⭐</span><span class="name">Level</span>
        <input type="number" min="1" value="${enemy.lvl || 1}" class="editor-level-input">`;
      body.appendChild(levelRow);
      levelRow.querySelector('.editor-level-input').addEventListener('input', () => {
        enemy.lvl = Math.max(1, parseInt(levelRow.querySelector('.editor-level-input').value, 10) || 1);
        enemy.lvlPoints = lvlPointsFor(enemy.lvl);
        refreshEnemyEditor();
        refresh();
      });

      renderPresetSection(body, presetKeyForEnemy(enemy), enemy, 'enemy', refreshEnemyEditor, (p) => {
        enemy.lvl = Math.max(1, parseInt(p.lvl, 10) || 1);
        enemy.lvlPoints = lvlPointsFor(enemy.lvl);
        enemy.inventory = (p.inventory || []).map(s => {
          const c = parseInt(s.chance, 10);
          return { id: s.id, count: Math.max(1, parseInt(s.count, 10) || 1), chance: Number.isFinite(c) ? Math.max(0, Math.min(100, c)) : 100 };
        });
        refreshEnemyEditor();
      });

      const lootHead = document.createElement('div');
      lootHead.className = 'editor-section-head';
      lootHead.innerHTML = '<span class="glyph">💰</span><span>Loot (drop chance & quantities)</span>';
      body.appendChild(lootHead);
      for (const slot of enemy.inventory) {
        const item = ITEMS[slot.id];
        if (!item) continue;
        const row = document.createElement('div');
        row.className = 'editor-item-row';
        row.innerHTML = `
          <span class="glyph">${item.icon}</span>
          <span class="name">${item.name}</span>
          <input type="number" min="1" value="${slot.count}" class="editor-count-input" data-id="${slot.id}" title="quantity">
          <input type="number" min="0" max="100" value="${slot.chance ?? 100}" class="editor-chance-input" data-id="${slot.id}" title="drop chance %">
          <span class="pct">%</span>
          <button class="editor-remove" data-id="${slot.id}">✕</button>`;
        row.querySelector('.editor-count-input').addEventListener('change', () => {
          slot.count = Math.max(1, parseInt(row.querySelector('.editor-count-input').value, 10) || 1);
          refreshEnemyEditor();
          refresh();
        });
        row.querySelector('.editor-chance-input').addEventListener('change', () => {
          slot.chance = Math.max(0, Math.min(100, parseInt(row.querySelector('.editor-chance-input').value, 10) || 0));
          refreshEnemyEditor();
          refresh();
        });
        row.querySelector('.editor-remove').addEventListener('click', () => {
          enemy.inventory = enemy.inventory.filter(s => s.id !== slot.id);
          refreshEnemyEditor();
          renderEditorInventoryPanel();
          refresh();
        });
        body.appendChild(row);
      }

      const addHead = document.createElement('div');
      addHead.className = 'editor-section-head';
      addHead.innerHTML = '<span class="glyph">🧺</span><span>Add Loot</span>';
      body.appendChild(addHead);
      for (const item of ITEMS_LIST) {
        const row = document.createElement('div');
        row.className = 'editor-item-row';
        row.innerHTML = `
          <span class="glyph">${item.icon}</span>
          <span class="name">${item.name}</span>
          <span class="cls">${item.cls}</span>
          <button class="editor-add" data-id="${item.id}">+ Add</button>`;
        row.querySelector('.editor-add').addEventListener('click', () => {
          const existing = enemy.inventory.find(s => s.id === item.id);
          if (existing) {
            existing.count += 1;
          } else {
            enemy.inventory.push({ id: item.id, count: 1, chance: 100 });
          }
          refreshEnemyEditor();
          renderEditorInventoryPanel();
          refresh();
        });
        body.appendChild(row);
      }
    }

    function openEnemyEditorPanel(enemy) {
      enemyEditorCurrent = enemy;
      enemyEditorPanel.classList.add('open');
      state.keys.clear();
      renderEnemyEditorPanel();
    }

    function toggleEnemyEditor(enemy) {
      const open = !isEnemyEditorOpen();
      if (open) { closeEnemyEditorPanel(); openEnemyEditorPanel(enemy); }
      else closeEnemyEditorPanel();
      return isEnemyEditorOpen();
    }

    enemyEditorPanel.querySelector('.inv-close').addEventListener('click', () => closeEnemyEditorPanel());

    /* ---- chest editor panel (map editor: edit a chest's contents) ---- */
    let chestEditorCurrent = null;
    const chestEditorPanel = document.createElement('div');
    chestEditorPanel.id = 'chest-editor-panel';
    chestEditorPanel.innerHTML = `
      <div class="inv-header"><h2></h2><button class="inv-close">✕</button></div>
      <div class="chest-editor-body"></div>`;
    uiEl.appendChild(chestEditorPanel);
    makeDraggable(chestEditorPanel);

    function isChestEditorOpen() { return chestEditorPanel.classList.contains('open'); }
    function closeChestEditorPanel() {
      chestEditorCurrent = null;
      chestEditorPanel.classList.remove('open');
      state.keys.clear();
    }

    function refreshChestEditor() {
      if (!chestEditorCurrent) return;
      renderChestEditorPanel();
    }

    function renderChestEditorPanel() {
      if (!chestEditorCurrent || !isChestEditorOpen()) return;
      const chest = chestEditorCurrent;
      const body = chestEditorPanel.querySelector('.chest-editor-body');
      body.innerHTML = '';
      chestEditorPanel.querySelector('h2').textContent =
        `${chest.name} · ${chest.type === 'loot' ? 'Loot Chest' : 'Normal Chest'} · Editor`;

      const head = document.createElement('div');
      head.className = 'editor-section-head';
      head.innerHTML = '<span class="glyph">📋</span><span>Contents</span>';
      body.appendChild(head);
      for (const slot of chest.inventory) {
        const item = ITEMS[slot.id];
        if (!item) continue;
        const row = document.createElement('div');
        row.className = 'editor-item-row';
        row.innerHTML = `
          <span class="glyph">${item.icon}</span>
          <span class="name">${item.name}</span>
          <input type="number" min="0" value="${slot.count}" class="editor-count-input" data-id="${slot.id}">
          <button class="editor-remove" data-id="${slot.id}">✕</button>`;
        row.querySelector('.editor-count-input').addEventListener('change', () => {
          slot.count = Math.max(0, parseInt(row.querySelector('.editor-count-input').value, 10) || 0);
          refreshChestEditor();
          refresh();
        });
        row.querySelector('.editor-remove').addEventListener('click', () => {
          chest.inventory = chest.inventory.filter(s => s.id !== slot.id);
          refreshChestEditor();
          renderEditorInventoryPanel();
          refresh();
        });
        body.appendChild(row);
      }

      const addHead = document.createElement('div');
      addHead.className = 'editor-section-head';
      addHead.innerHTML = '<span class="glyph">🧺</span><span>Add Item</span>';
      body.appendChild(addHead);
      for (const item of ITEMS_LIST) {
        const row = document.createElement('div');
        row.className = 'editor-item-row';
        row.innerHTML = `
          <span class="glyph">${item.icon}</span>
          <span class="name">${item.name}</span>
          <span class="cls">${item.cls}</span>
          <button class="editor-add" data-id="${item.id}">+ Add</button>`;
        row.querySelector('.editor-add').addEventListener('click', () => {
          const existing = chest.inventory.find(s => s.id === item.id);
          if (existing) existing.count += 1;
          else chest.inventory.push({ id: item.id, count: 1 });
          refreshChestEditor();
          renderEditorInventoryPanel();
          refresh();
        });
        body.appendChild(row);
      }
    }

    function openChestEditorPanel(chest) {
      chestEditorCurrent = chest;
      chestEditorPanel.classList.add('open');
      state.keys.clear();
      renderChestEditorPanel();
    }

    function toggleChestEditor(chest) {
      const open = !isChestEditorOpen();
      if (open) { closeChestEditorPanel(); openChestEditorPanel(chest); }
      else closeChestEditorPanel();
      return isChestEditorOpen();
    }

    chestEditorPanel.querySelector('.inv-close').addEventListener('click', () => closeChestEditorPanel());

    /* ---- player inventory (all game items) editor panel ---- */
    const inventoryPanel = document.createElement('div');
    inventoryPanel.id = 'editor-inventory-panel';
    inventoryPanel.innerHTML = `
      <div class="inv-header"><h2>Player Inventory</h2><button class="inv-close">✕</button></div>
      <div class="editor-inventory-body"></div>`;
    uiEl.appendChild(inventoryPanel);
    makeDraggable(inventoryPanel);

    function isEditorInventoryOpen() { return inventoryPanel.classList.contains('open'); }

    function closeEditorInventoryPanel() {
      inventoryPanel.classList.remove('open');
      state.keys.clear();
    }

    function renderEditorInventoryPanel() {
      if (!isEditorInventoryOpen()) return;
      const body = inventoryPanel.querySelector('.editor-inventory-body');
      body.innerHTML = '';
      const npc = npcEditorCurrent;
      const chest = chestEditorCurrent;
      const target = npc ? npc : chest;
      const targetKind = npc ? 'npc' : chest ? 'chest' : null;
      const ready = npc && npc.role === 'shop' ? 'shopkeeper' : chest ? 'chest' : null;
      for (const item of ITEMS_LIST) {
        const row = document.createElement('div');
        row.className = 'editor-item-row';
        row.innerHTML = `
          <span class="glyph">${item.icon}</span>
          <span class="name">${item.name}</span>
          <span class="cls">${item.cls}</span>
          <button class="editor-add" data-id="${item.id}" ${ready ? '' : 'disabled'}>${ready ? 'Add to ' + (ready === 'shopkeeper' ? 'NPC' : 'Chest') : 'Select a shopkeeper or chest'}</button>`;
        row.querySelector('.editor-add').addEventListener('click', () => {
          if (!ready) return;
          const existing = target.inventory.find(s => s.id === item.id);
          if (existing) existing.count += 1;
          else target.inventory.push(ready === 'shopkeeper' ? { id: item.id, count: 1, price: 5 } : { id: item.id, count: 1 });
          if (npc) refreshNPCEditor();
          else refreshChestEditor();
          renderEditorInventoryPanel();
          refresh();
        });
        body.appendChild(row);
      }
      const note = document.createElement('div');
      note.className = 'editor-inventory-note';
      note.innerHTML = ready === 'shopkeeper'
        ? `Selected shopkeeper: ${npc.name} · id: ${npc.id} — Add buttons ready.`
        : ready === 'chest'
        ? `Selected chest: ${chest.name} — Add buttons ready.`
        : 'Click an NPC or chest to select it, then add items. All game items listed.';
      body.appendChild(note);
    }

    function openEditorInventoryPanel() {
      inventoryPanel.classList.add('open');
      state.keys.clear();
      renderEditorInventoryPanel();
    }

    function toggleEditorInventory() {
      const open = !isEditorInventoryOpen();
      if (open) openEditorInventoryPanel();
      else closeEditorInventoryPanel();
      return isEditorInventoryOpen();
    }

    inventoryPanel.querySelector('.inv-close').addEventListener('click', () => closeEditorInventoryPanel());

    /* ---- open/close helpers ---- */
  function setInventoryOpenForNPC(open) {
    setInventoryOpen(open);
  }

  /* ---- Flame Wall targeting hint ---- */
  const flameWallHintEl = document.createElement('div');
  flameWallHintEl.id = 'flame-wall-hint';
  flameWallHintEl.style.display = 'none';
  uiEl.appendChild(flameWallHintEl);

  function setFlameWallHint(text) {
    if (!text) { flameWallHintEl.style.display = 'none'; return; }
    flameWallHintEl.textContent = text;
    flameWallHintEl.style.display = '';
  }

  function updateFlameWallHint() {
    const t = state?.flameWallTargeting;
    if (!t) { flameWallHintEl.style.display = 'none'; return; }
    flameWallHintEl.textContent = t.points.length === 0 ? 'Flame Wall — click ground to set the first point' : 'Flame Wall — click ground to set the second point (Esc to cancel)';
    flameWallHintEl.style.display = '';
  }

  /* ---- mouse grab/unhide ---- */
  let grabbed = false;
  function setGrabbed(grab) {
    grabbed = grab;
    uiEl.classList.toggle('grabbed', grab);
    if (canvas) {
      if (grab) canvas.requestPointerLock?.();
      else document.exitPointerLock?.();
    }
  }

  function isGrabbed() { return grabbed; }
  function isInventoryOpen() { return isOpen; }

  /* keyboard handling (hotbar number keys) */
  function handleKey(k) {
    const idx = controls.hotbar.keys.indexOf(k);
    if (idx >= 0) selectSlot(idx);
  }

  refreshFn = () => { renderHotbar(); renderInventory(); renderNPCPanel(); renderNPCEditorPanel(); renderEnemyEditorPanel(); renderChestEditorPanel(); renderEditorInventoryPanel(); renderSmithyPanel(); renderCraftingPanel(); renderBuildPanel(); renderTimeWeatherPanel(); renderHP(); renderStamina(); renderEffects(); renderXP(); renderMana(); updateFlameWallHint(); };

  renderHotbar();
  renderInventory();
  renderHP();
  renderMana();
  renderStamina();
  renderEffects();
  renderXP();

  /* ---- Lvl mode visibility: hide hotbar/HP/mana/stamina (+ lvl text);
     keep only the XP bar ---- */
  function setLvlHidden(hidden) {
    const ids = ['hotbar', 'hotbar-label', 'hp-bar', 'mana-bar', 'stamina-bar', 'lvl'];
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) el.style.display = hidden ? 'none' : '';
    }
  }

  return {
    setLvlHidden,
    setLvlStatsVisible,
    renderLvlStats,
    lvlStatsEl,
    getCurrentNPC() { return npcCurrent; },
    uiEl,
    hotbarEl,
    panel,
    invBtn,
    label,
    renderHotbar,
    renderInventory,
    renderHP,
    renderMana,
    renderStamina,
    renderEffects,
    renderXP,
    selectSlot,
    setInventoryOpen,
    isInventoryOpen,
    setGrabbed,
    setFlameWallHint,
    updateFlameWallHint,
    isGrabbed,
    handleKey,
    toggleInventory() { setInventoryOpen(!isOpen); return isOpen; },
    // NPC panel
    openNPCPanel,
    closeNPCPanel,
    isNPCOpen,
    renderNPCPanel,
    // Chest panel
    openChestPanel,
    closeChestPanel,
    isChestOpen,
    isChestEmpty: chestIsEmpty,
    getCurrentChest() { return chestCurrent; },
    renderChestPanel,
    // Smithy panel
    openSmithyPanel,
    closeSmithyPanel,
    isSmithyOpen,
    getCurrentSmithy() { return smithyCurrent; },
    renderSmithyPanel,
    tickSmithy,
    // Workbench crafting panel
    openCraftingPanel,
    closeCraftingPanel,
    isCraftingOpen,
    getCurrentWorkbench() { return craftingCurrent; },
    renderCraftingPanel,
    tickCrafting,
    // Build panel (F with hammer in hand)
    openBuildPanel,
    closeBuildPanel,
    isBuildOpen,
    toggleBuildPanel() { const open = !isBuildOpen(); if (open) openBuildPanel(); else closeBuildPanel(); return open; },
    renderBuildPanel,
    // Time & weather panel (F9)
    openTimeWeatherPanel,
    closeTimeWeatherPanel,
    isTimeWeatherOpen,
    toggleTimeWeatherPanel() { const open = !isTimeWeatherOpen(); if (open) openTimeWeatherPanel(); else closeTimeWeatherPanel(); return isTimeWeatherOpen(); },
    renderTimeWeatherPanel,
    tickTimeWeatherPanel,
    // Map-editor panels
    openNPCEditorPanel,
    closeNPCEditorPanel,
    isNPCEditorOpen,
    toggleNPCEditor,
    renderNPCEditorPanel,
    getCurrentNPCEditor() { return npcEditorCurrent; },
    openEnemyEditorPanel,
    closeEnemyEditorPanel,
    isEnemyEditorOpen,
    toggleEnemyEditor,
    renderEnemyEditorPanel,
    getCurrentEnemyEditor() { return enemyEditorCurrent; },
    openChestEditorPanel,
    closeChestEditorPanel,
    isChestEditorOpen,
    toggleChestEditor,
    renderChestEditorPanel,
    getCurrentChestEditor() { return chestEditorCurrent; },
    openEditorInventoryPanel,
    closeEditorInventoryPanel,
    isEditorInventoryOpen,
    toggleEditorInventory,
    renderEditorInventoryPanel,
  };
}
