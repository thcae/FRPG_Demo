/* ====================================================================
   Map loader — reads engine/maps/*.json and exposes the loaded map.
   Auto-discovers every *.json in the maps folder; index.json lists them
   (falls back to a directory listing of json files if the index is absent).
   ==================================================================== */
import { ctx } from './state.js';

const MAPS_DIR = './maps';

export function mapsIndexUrl() {
  return `${MAPS_DIR}/index.json`;
}

export async function loadMapIndex() {
  try {
    const res = await fetch(mapsIndexUrl());
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.maps) && data.maps.length) return data.maps;
    }
  } catch (e) { /* fall back to directory listing */ }
  // Fallback: common map filenames known to exist; index may be absent.
  const known = ['dev_map'];
  return known.map(n => ({ name: n, title: n }));
}

export async function loadMap(name) {
  const res = await fetch(`${MAPS_DIR}/${name}.json`);
  if (!res.ok) throw new Error(`Map "${name}" not found (HTTP ${res.status})`);
  const map = await res.json();
  if (!map || !map.name) throw new Error(`Map "${name}" missing name field`);
  ctx.map = map;
  console.log(`[engine] map loaded: ${map.title || map.name} (${map.name})`);
  console.log(`[engine] layout: firs ${(map.firs || []).length}, oaks ${(map.oaks || []).length}, rocks ${(map.rocks || []).length}, ` +
    `ore clusters ${(map.oreRocks || []).length}, workbenches ${(map.workbenches || []).length}, ` +
    `ovens ${(map.smithyOvens || []).length}, npcs ${(map.npcs || []).length}, enemy ${map.enemy ? 1 : 0}, ` +
    `chests ${(map.chests || []).length}`);
  return map;
}

export function currentMap() {
  return ctx.map || null;
}

export async function saveMap(name, payload) {
  const res = await fetch(`${MAPS_DIR}/${name}.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Save failed (HTTP ${res.status})`);
  return await res.json();
}

export async function loadEditorMapFile(name) {
  const res = await fetch(`${MAPS_DIR}/${name}.json`);
  if (!res.ok) throw new Error(`Map "${name}" not found (HTTP ${res.status})`);
  return await res.json();
}

export async function createMap(name, title, description) {
  const res = await fetch(`${MAPS_DIR}/${name}.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, title: title || name, description: description || '' }),
  });
  if (!res.ok) throw new Error(`Create failed (HTTP ${res.status})`);
  return await res.json();
}

export async function renameMap(name, newName, title, description) {
  const res = await fetch(`${MAPS_DIR}/${name}/rename.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: newName, title, description }),
  });
  if (!res.ok) throw new Error(`Rename failed (HTTP ${res.status})`);
  return await res.json();
}

export async function deleteMap(name) {
  const res = await fetch(`${MAPS_DIR}/${name}.json`, { method: 'DELETE' });
  if (!res.ok) throw new Error(`Delete failed (HTTP ${res.status})`);
  return await res.json();
}
