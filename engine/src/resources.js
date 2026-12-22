/* ====================================================================
   Resources — trees and rock/ores: interactable entities.

   Trees (fir/oak): cut down with an axe in hand; the bigger (more
   grown) a tree is, the more wood you get.
   Rocks and ore rocks: mined with a pickaxe that is good enough;
   yields raw stone / ore scaled by the rock's size.

   Tool tiers: fir-wood(0), oak-wood(1), stone(2), iron(3), silver(4),
   gold(5), mythril(6), adamantite(7).
   Pickaxe tiers are fir-removed: oak-wood(0), stone(1), iron(2), silver(3), gold(4), mythril(5), adamantite(6).
   ==================================================================== */
import { ctx } from './state.js';
import { addItemToInventory } from './ui.js';

/* ---- tool tier ranks (lower = worse tool) ---- */
export const AXE_TIERS = ['axe_wood_fir', 'axe_wood_oak', 'axe_stone', 'axe_iron', 'axe_silver', 'axe_gold', 'axe_mythril', 'axe_adamantite'];
export const PICK_TIERS = ['pickaxe_wood_oak', 'pickaxe_stone', 'pickaxe_iron', 'pickaxe_silver', 'pickaxe_gold', 'pickaxe_mythril', 'pickaxe_adamantite'];

/* ---- trees ---- */
export const TREE_REQUIRE = {
  fir: { axe: 0, wood: 'fir_wood' },      // any axe
  oak: { axe: 1, wood: 'oak_wood' },      // oak-wood axe or better
};

/* ---- rocks and ore rocks ---- */
export const ROCK_REQUIRE = { rank: 0, item: 'raw_stone' };   // oak-wood pickaxe (fir is too weak)
export const ORE_REQUIRE = {
  coal:       { rank: 1, item: 'coal_ore' },
  iron:       { rank: 2, item: 'iron_ore' },
  silver:     { rank: 3, item: 'silver_ore' },
  gold:       { rank: 4, item: 'gold_ore' },
  mythril:    { rank: 5, item: 'mythril_ore' },
  adamantite: { rank: 6, item: 'adamantite_ore' },
};

export function axeRank(id) {
  const i = AXE_TIERS.indexOf(id);
  return i >= 0 ? i : -1;
}

export function pickRank(id) {
  const i = PICK_TIERS.indexOf(id);
  return i >= 0 ? i : -1;
}

/* ---- target collection ---- */
export function collectTargets(ctx) {
  const targets = [];
  for (const tree of ctx.firTrees?.children || []) {
    if (tree.userData.dead) continue;
    targets.push({ inst: tree, kind: 'tree', type: 'fir', x: tree.position.x, z: tree.position.z });
  }
  for (const tree of ctx.oakTrees?.children || []) {
    if (tree.userData.dead) continue;
    targets.push({ inst: tree, kind: 'tree', type: 'oak', x: tree.position.x, z: tree.position.z });
  }
  for (const rock of ctx.rocks?.children || []) {
    if (rock.userData.dead) continue;
    targets.push({ inst: rock, kind: 'rock', type: 'raw', x: rock.position.x, z: rock.position.z });
  }
  for (const name of Object.keys(ctx.oreRocks || {})) {
    const group = ctx.oreRocks[name];
    for (const rock of group?.children || []) {
      if (rock.userData.dead) continue;
      targets.push({ inst: rock, kind: 'ore', type: name, x: rock.position.x, z: rock.position.z });
    }
  }
  for (const rock of ctx.ironRocks?.children || []) {
    if (rock.userData.dead) continue;
    targets.push({ inst: rock, kind: 'ore', type: 'iron', x: rock.position.x, z: rock.position.z });
  }
  return targets;
}

/* ---- what the target needs and what it yields ---- */
export function treeRequirement(type) {
  return TREE_REQUIRE[type];
}
export function oreRequirement(type) {
  return ORE_REQUIRE[type];
}
export function rockRequirement(type) {
  return ROCK_REQUIRE;
}

export function requirementOf(target) {
  if (target.kind === 'tree') {
    const r = treeRequirement(target.type);
    return { kind: 'tree', rank: r.axe, tool: 'axe', wood: r.wood };
  }
  if (target.kind === 'rock') {
    return { kind: 'rock', rank: rockRequirement(target.type).rank, tool: 'pick', item: 'raw_stone' };
  }
  const r = oreRequirement(target.type);
  return { kind: 'ore', rank: r.rank, tool: 'pick', item: r.item };
}

/* ---- interaction check: is the held tool good enough? ---- */
export function checkInteract(target, selectedToolId) {
  if (!selectedToolId) return { ok: false, msg: 'Hold a tool in hand (select it in the hotbar).' };
  const rank = target.kind === 'tree' ? axeRank(selectedToolId) : pickRank(selectedToolId);
  if (rank < 0) {
    return { ok: false, msg: target.kind === 'tree' ? 'Need an axe in hand.' : 'Need a pickaxe in hand.' };
  }
  const req = requirementOf(target);
  if (rank < req.rank) {
    const needed = target.kind === 'tree' ? AXE_TIERS[req.rank] : PICK_TIERS[req.rank];
    const toolName = needed.replace('_', ' ');
    return { ok: false, msg: `Needs a ${toolName} or better.` };
  }
  return { ok: true, req };
}

/* ---- tree yield: bigger/grown trees give more wood ---- */
export function treeYield(type, inst) {
  const growth = inst.userData.growth ?? 1;
  const targetScale = inst.userData.targetScale ?? 1;
  // grew from ~0.15 to 1.0 of targetScale; yield scales with growth AND scale
  const qty = Math.max(1, Math.round((2 + growth * 6) * targetScale));
  return { item: treeRequirement(type).wood, qty };
}

/* ---- rock yield: bigger rocks give more ore / raw stone ---- */
export function rockYield(type, inst) {
  const scale = inst.userData.targetScale ?? inst.scale.x ?? 1;
  const qty = Math.max(1, Math.round(1 + scale * 2));
  const item = type === 'raw' ? 'raw_stone' : oreRequirement(type).item;
  return { item, qty };
}

/* ---- toast notification: stack of toasts; new ones push older ones down and they fade slowly ---- */
export function notify(msg, ok = true) {
  let stack = document.getElementById('toast');
  if (!stack) {
    stack = document.createElement('div');
    stack.id = 'toast';
    document.body.appendChild(stack);
  }
  const item = document.createElement('div');
  item.className = 'toast-item';
  item.innerHTML = msg;
  item.style.borderColor = ok ? 'rgba(243,217,140,.6)' : 'rgba(220,90,80,.65)';
  item.style.color = ok ? '#f3d98c' : '#ffb3a8';
  stack.insertBefore(item, stack.firstChild);
  // cap the stack: keep the newest few, drop the oldest at the bottom
  const MAX_TOASTS = 5;
  while (stack.children.length > MAX_TOASTS) stack.removeChild(stack.lastElementChild);
  // each toast is independent: it stays visible briefly, then fades slowly and collapses
  requestAnimationFrame(() => item.classList.add('show'));
  const hold = setTimeout(() => item.classList.add('fade'), 3600);
  const gone = setTimeout(() => item.remove(), 3600 + 2700);
  item._holdT = hold; item._goneT = gone;
}

/* ---- interact: cut/mine the target ---- */
export function interact(target, selectedToolId) {
  const check = checkInteract(target, selectedToolId);
  if (!check.ok) {
    notify(`<span class="toast-kind">⛔</span> ${check.msg}`, false);
    return { ok: false, reason: check.msg };
  }
  const inst = target.inst;
  if (target.kind === 'tree') {
    const drop = treeYield(target.type, inst);
    addItemToInventory(drop.item, drop.qty);
    inst.userData.dead = true;
    const group = ctx.firTrees?.children?.includes(inst) ? ctx.firTrees : (ctx.oakTrees?.children?.includes(inst) ? ctx.oakTrees : null);
    if (group) group.remove(inst);
    notify(`🪵 Cut the ${target.type} tree — got ${drop.qty} ${drop.item.replace('_', ' ')}`, true);
    return { ok: true, item: drop.item, qty: drop.qty };
  }
  const drop = rockYield(target.type, inst);
  addItemToInventory(drop.item, drop.qty);
  inst.userData.dead = true;
  // find the group this rock came from
  if (target.kind === 'rock') {
    if (ctx.rocks) ctx.rocks.remove(inst);
  } else if (target.type === 'iron') {
    if (ctx.ironRocks) ctx.ironRocks.remove(inst);
  } else {
    const group = ctx.oreRocks?.[target.type];
    if (group) group.remove(inst);
  }
  notify(`⛏️ Mined the ${target.kind === 'rock' ? 'rock' : target.type} — got ${drop.qty} ${drop.item.replace('_', ' ')}`, true);
  return { ok: true, item: drop.item, qty: drop.qty };
}

/* ---- prompt label for a target ---- */
export function targetLabel(target, selectedToolId) {
  const check = checkInteract(target, selectedToolId);
  const key = 'E';
  if (target.kind === 'tree') {
    const typeName = target.type === 'fir' ? 'fir' : 'oak';
    if (check.ok) return `<span class="key">${key}</span> to cut the ${typeName} tree <small>(🪵 Wood)</small>`;
    return `<span class="key">${key}</span> to cut the ${typeName} tree <small>— ${check.msg}</small>`;
  }
  if (target.kind === 'rock') {
    if (check.ok) return `<span class="key">${key}</span> to mine the rock <small>(🪨 Raw)</small>`;
    return `<span class="key">${key}</span> to mine the rock <small>— ${check.msg}</small>`;
  }
  if (check.ok) return `<span class="key">${key}</span> to mine ${target.type} rock <small>(⛏ Ore)</small>`;
  return `<span class="key">${key}</span> to mine ${target.type} rock <small>— ${check.msg}</small>`;
}

