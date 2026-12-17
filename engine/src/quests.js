/* ====================================================================
   Quests — definitions, progress and completion logic.
   Three kinds: gathering, headhunter, delivery.
   A quest is a serialisable object stored on the questgiver NPC's
   quests array; the editor can add/edit/remove them.
   Easily expandable: the registry exposes QUEST_TYPES, each type's
   summary/description/completeness helpers, plus per-type make-helpers.
   ==================================================================== */

export const QUEST_TYPES = {
  gathering: {
    label: 'Gathering',
    icon: '🧺',
    desc: 'Collect N items from the world',
  },
  headhunter: {
    label: 'Headhunter',
    icon: '🗡️',
    desc: 'Kill N targets',
  },
  delivery: {
    label: 'Delivery',
    icon: '📜',
    desc: 'Get an item and deliver it to another NPC',
  },
};

let questSeq = 0;
function newQuestId() {
  questSeq += 1;
  return `q_${Date.now().toString(36)}_${questSeq}`;
}

/* ---- legacy quest ids (rat-cull / treasure-haul) ---- */
const LEGACY_DEFS = {
  'rat-cull': {
    type: 'headhunter', name: 'Rat Cull',
    desc: 'Kill 3 rats to calm the village.',
    target: 'rat', count: 3, reward: 'bone', rewardCount: 1,
  },
  'treasure-haul': {
    type: 'headhunter', name: 'Treasure Haul',
    desc: 'Hunt down a rat and loot its goods.',
    target: 'rat', count: 1, reward: 'gold', rewardCount: 1,
  },
};

/* ---- normalise a quest entry (string id or object) ---- */
export function normalizeQuest(q) {
  if (typeof q === 'string') {
    const legacy = LEGACY_DEFS[q];
    if (!legacy) return null;
    return {
      id: q,
      type: legacy.type,
      name: legacy.name,
      desc: legacy.desc,
      target: legacy.target,
      targetItem: legacy.item || null,
      count: legacy.count,
      item: legacy.item || null,
      targetNPC: null,
      reward: legacy.reward,
      rewardCount: legacy.rewardCount || 1,
    };
  }
  if (!q || typeof q !== 'object') return null;
  return {
    id: q.id || newQuestId(),
    type: q.type || 'gathering',
    name: q.name || 'Quest',
    desc: q.desc || null,
    target: q.target || null,
    targetItem: q.item || q.targetItem || null,
    count: Math.max(1, Math.round(q.count || 1)),
    item: q.item || q.targetItem || null,
    targetNPC: q.targetNPC || null,
    reward: q.reward || 'gold',
    rewardCount: Math.max(1, Math.round(q.rewardCount || 1)),
  };
}

/* ---- progress / completion ---- */
export function questProgress(id, state) {
  return (state.questProgress[id] || 0);
}

export function questComplete(quest, progress) {
  const q = normalizeQuest(quest);
  if (!q) return false;
  const p = progress ?? 0;
  if (q.type === 'gathering') return p >= q.count;
  if (q.type === 'headhunter') return p >= q.count;
  if (q.type === 'delivery') return p >= 2; // 1 = holding, 2 = delivered
  return false;
}

export function questDesc(quest) {
  const q = normalizeQuest(quest);
  if (!q) return '';
  const t = QUEST_TYPES[q.type] || { label: 'Quest' };
  const parts = [`${t.label}: ${q.name}`];
  if (q.type === 'gathering') {
    parts.push(`Collect ${q.count} × ${q.targetItem}.`);
  } else if (q.type === 'headhunter') {
    parts.push(`Kill ${q.count} × ${q.target || 'rat'}.`);
  } else if (q.type === 'delivery') {
    parts.push(`Get the ${q.item || 'scroll'} from the questgiver and deliver it to ${q.targetNPC || 'another NPC'}.`);
  }
  if (q.reward) parts.push(`Reward: ${q.reward} ×${q.rewardCount || 1}`);
  return parts.join(' ');
}

export function questLabel(quest) {
  const q = normalizeQuest(quest);
  return q ? q.name : 'Quest';
}

/* ---- per-type make-helpers ---- */
export function makeGatherQuest({ name, item, count, reward, rewardCount }) {
  return {
    id: newQuestId(),
    type: 'gathering',
    name: name || `Collect ${count} × ${item}`,
    desc: `Collect ${count} × ${item}.`,
    item: item,
    targetItem: item,
    count: Math.max(1, Math.round(count || 1)),
    target: null,
    targetNPC: null,
    reward: reward || 'gold',
    rewardCount: Math.max(1, Math.round(rewardCount || 1)),
  };
}

export function makeHeadhunterQuest({ name, target, count, reward, rewardCount }) {
  return {
    id: newQuestId(),
    type: 'headhunter',
    name: name || `Kill ${count} × ${target}`,
    desc: `Kill ${count} × ${target}.`,
    target: target || 'rat',
    targetItem: null,
    item: null,
    targetNPC: null,
    count: Math.max(1, Math.round(count || 1)),
    reward: reward || 'gold',
    rewardCount: Math.max(1, Math.round(rewardCount || 1)),
  };
}

export function makeDeliveryQuest({ name, item, targetNPC, count, reward, rewardCount }) {
  return {
    id: newQuestId(),
    type: 'delivery',
    name: name || `Deliver ${item || 'scroll'} to ${targetNPC}`,
    desc: `Get the ${item || 'scroll'} from the questgiver and deliver it to ${targetNPC}.`,
    item: item || 'scroll',
    targetItem: item || 'scroll',
    target: null,
    targetNPC: targetNPC || '',
    count: 1,
    reward: reward || 'gold',
    rewardCount: Math.max(1, Math.round(rewardCount || 1)),
  };
}

/* ---- serialize / deserialize quest arrays ---- */
export function serializeQuests(quests) {
  return (quests || []).map(q => normalizeQuest(q)).filter(Boolean);
}

export function deserializeQuests(quests) {
  return (quests || []).map(q => normalizeQuest(q)).filter(Boolean);
}

/* ---- backward-compat: legacy string ids used by in-game maps ---- */
export function getQuestDef(id) {
  const q = normalizeQuest(id);
  if (!q) return null;
  return {
    id: q.id,
    name: q.name,
    desc: q.desc,
    objective: {
      type: q.type === 'headhunter' ? 'kills' : 'collect',
      target: q.target || q.targetItem || null,
      count: q.count,
    },
    reward: q.reward,
    rewardCount: q.rewardCount || 1,
    type: q.type,
    item: q.item,
    targetNPC: q.targetNPC,
  };
}

export const QUEST_DEFS = (['rat-cull', 'treasure-haul']).map(id => getQuestDef(id));
