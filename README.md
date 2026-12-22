# Fantasy RPG — 3D Engine

A robust, dependency-light third-person fantasy RPG engine built on three.js (HTML/WebGL client),
a standard-library Python server, and a shell launch script. Player physics and controls are the
focus; the default map contains trees, rocks, chests, NPCs and enemies. Blender models
(auto-generated) are supported via glTF 2.0.

## Architecture

```
engine/
  index.html        page + HUD (dark theme, keyboard legend, FPS counter, loading overlay, menus)
  new_models.py     Blender 5.3 builder for the two base characters (male/female)
  server.py         standard-library HTTP static server (GET/POST/DELETE for maps)
  launch.sh         starts the server and opens the browser
  favicon.ico
  textures/         bark/stone/dirt/wood/cloth canvas textures + index.json
  src/
    main.js        the engine (scene, renderer, map editor, brush mode, geometry preview, init wiring, delta-time loop)
    state.js       shared constants, mutable state, and engine context (ctx)
    world.js       placeholder procedural hero, flat terrain, GLB loading (player/NPC models)
    sky.js         sun/moon bodies, gradient sky dome, volumetric light shafts, shooting stars, lightning flash
    shaders/       day/night sky domes, sky gradient, clouds, rain, lightning, shafts, eye-flash, lighting, library
    weather.js     time-driven weather: 6 tiers (clear → lightning storm), clouds, rain, lightning bolts
    particles.js   emission-based particle system (THREE.Points + shader)
    grass.js       instanced grass blade clumps (custom shader, per-clump sway + tint, hitbox bend)
    texture_paint.js texture brush rendering: stroke masks over the geometry's own world-space material
    firs.js / oaks.js   tree loader + day-based growth + respawn queue
    rocks.js / ore_rocks.js  plain rock + ore-rock clusters, hitboxes, respawn queue
    workbenches.js / smithy_ovens.js  workbench/oven placement + hitboxes + labels
    doors.js       prop-door hinges: closed = 3D box, open = walkable
    entities.js    enemy/NPC definitions, AI (wander/chase/attack/flee), loot drops, quest progress
    quests.js      quest definitions (gathering, headhunter, delivery), progress/complete logic
    player.js      physics, reset, death/respawn
    camera.js      smooth orbit camera follow + geometry preview viewports
    controls.js    all input/camera/hotbar/inventory/reset settings (single source)
    ui.js          hotbar (10 slots) + inventory (5 pages x 20 slots), NPC/chest/smithy panels,
                   time & weather menu, editor panels (NPC/enemy/quest), presets
    equipment.js   held-item activation: weapon/tool defs, damage/range/cooldown, bare punch
    hitbox3d.js    3D hitbox helper: world-space box + torso-cylinder from model bounding boxes
    hitboxes.js    F8 debug overlay (wireframe cuboids per instance type + player)
    debug.js        window.__GAME_DEBUG__ hook: live state + debug actions (see below)
    collisions.js  3D hitbox resolution (trees/ores/workbenches/ovens/buildings/chests/NPCs/enemies)
    labels.js      NPC/enemy level+HP bar overlays + icons (shop gold coin, quest ?/!)
    map_loader.js  loads engine/maps/*.json (auto-discovers via index.json, fallback dev_map)
    mining.js      E-key mining sessions (trees/rocks/ores), durations, respawn queues
    resources.js   interactable targets: trees (axe) + rocks/ores (pickaxe), yield amounts, tier ranks
    stats.js       shared stat block (strength/agility/intelligence/endurance) + gather speed
    placement.js   build-menu hammer placement (buildings snap to grid; models/chests/NPCs free)
    placement_old.js legacy placement (superseded by placement.js)
    GLTFLoader.js  glTF 2.0 loader (reads Blender exports)
    three.module.js vendored three.js 0.160 (offline, no CDN)
    utils/BufferGeometryUtils.js
  models/           see Models below
  maps/             dev_map.json, test.json, test_map.json, test2.json, index.json
tools/
  _build_lib.py    shared Blender helpers (clear_scene, mat, jitter_mesh, add_box/cyl/sphere, export_glb)
  make_rat.py      Blender 5.3 builder for the rat
  make_raw_material.py  Blender 5.3 builder for raw material chunks
  make_tool.py      Blender 5.3 builder for pickaxe/axe/hammer variants
README.md           this document
```

**Data flow:** `index.html` imports `three.module.js` and `main.js` via an import map.
`main.js` wires the modules: it creates the scene/renderer and the player group, loads the
map (`map_loader.js`), builds terrain (`world.js`), lights the scene, loads trees/rocks/ores/
workbenches/smithy ovens/doors/chests/NPCs/enemies (`firs.js`, `oaks.js`, `rocks.js`,
`ore_rocks.js`, `workbenches.js`, `smithy_ovens.js`, `doors.js`, `entities.js`), grass (`grass.js`),
players (`player.js`), camera (`camera.js`), controls (`controls.js`) and UI (`ui.js`), then runs the
delta-time loop. `server.py` serves all files over `http://127.0.0.1:8090/`.
`launch.sh` starts the server and opens the browser.

## How to run

```bash
# start everything (server + browser)
engine/launch.sh                 # opens http://127.0.0.1:8090/ in the browser

# or server only
engine/server.py                 # serves the engine on port 8090 (--port to change)

# regenerate the two base human models (male/female) after changing the builder
engine/new_models.py             # Blender: blender-launcher -b -P engine/new_models.py

# rebuild raw material chunks and tools
tools/make_raw_material.py       # Blender: blender-launcher -b -P tools/make_raw_material.py
tools/make_tool.py               # Blender: blender-launcher -b -P tools/make_tool.py
tools/make_rat.py                # Blender: blender-launcher -b -P tools/make_rat.py
```

## Controls

All input and camera settings live in `engine/src/controls.js` (movement, camera, hotbar,
inventory, mouse grab, reset).

| Key | Action |
|-----|--------|
| W/A/S/D (arrow keys also) | move forward / left / back / right |
| Shift | run (8.2 u/s; walk 4.6 u/s) |
| Space | jump (7.5 u/s vertical impulse) — while sprinting dashes (7 m, ≈28 u/s, invincible 0.25 s) |
| Mouse drag | orbit camera (yaw + pitch, clamped [0.08, 1.05] rad) |
| Wheel | zoom camera (3.0 – 9.0 u, smoothed) |
| R | reset to spawn — while placing with the hammer, rotate the ghost by 90° |
| V | toggle FOV 55° ↔ 90° |
| F8 | toggle hitbox debug overlay (shows all 3D hitbox cuboids) |
| F9 | toggle the time & weather menu (scrub ingame time; pin weather tier) |
| TAB | grab/unhide the mouse (pointer lock; free camera look) |
| I | toggle the inventory panel |
| LMB | use / attack the held item (only while mouse is captured — TAB) |
| Slot # (1-9,0) | switch to that slot's held item; the currently held slot activates it (attack / use) |
| E | interact with a nearby NPC / chest / workbench / smithy, or cut/mine trees and rock/ores (nearest within 3.5 u) |
| Mouse drag | orbit camera |
| Wheel | zoom camera / select hotbar slot over the bar |

## Debug hook (`window.__GAME_DEBUG__`)

`engine/src/debug.js` installs a debug API on `window.__GAME_DEBUG__` at boot (after `init()`).
It exposes live state and actions for console/dev use, alongside the raw `window.__engine` state and
`window.__ui` handle:

- `info()` — frame, FPS, ingame time/day/engine hour, level/XP, gold, HP, stamina, mana, stats, lvl points,
  weather label/override, mode flags (geo/brush/editor/lvl), hitbox toggle
- `pos()` — player position
- `teleport(x, y, z)` — move the player (defaults to spawn, `PLAYER_HEIGHT`)
- `setGold(n)` / `addGold(n)` — tweak gold
- `setHp(n)` / `heal()` — adjust HP
- `setStamina(n)` / `setMana(n)` — adjust stamina/mana
- `grantXp(killedLvl)` — grant XP via `grantPlayerXP` (default: current level)
- `resetPlayer()` — call `reset()` (spawn + full HP)
- `enemy()` — current enemy snapshot (`hp`, `maxHp`, `state`, `pos`)
- `healEnemy()` / `killEnemy()` — heal / kill the current enemy (removal runs in the update loop)
- `npcs()` / `chests()` / `workbenches()` / `smithyOvens()` / `buildings()` / `editorEnemies()` — entity snapshots
- `treeCounts()` — firs/oaks/rocks/iron/ore-rock counts
- `toggleHitboxes()` — toggle the F8 wireframe overlay
- `setWeather(tier)` / `clearWeatherOverride()` — pin/clear the weather tier (string or index)
- `setTimeOfDay(hours)` — set `state.ingameTime` to a specific day-hour

Example:

```js
window.__GAME_DEBUG__.info()
window.__GAME_DEBUG__.teleport(0, 1.9, 10)
window.__GAME_DEBUG__.setGold(500)
window.__GAME_DEBUG__.killEnemy()
window.__GAME_DEBUG__.setWeather('lightning storm')
```

## Hitboxes

Hitboxes are 3D cuboids that conform to each model's actual bounding box.
Every world instance stores `userData.box` (see `engine/src/hitbox3d.js`):

- **World box** — `{ yaw, cx, cz, hx, hz, bottom, top }` in world space.
  Footprint centre is rotated by the instance's yaw; half-extents are the
  model's local `Box3` half-sizes scaled by the instance scale; bottom/top
  are world vertical range.
- **Player** — torso-cylinder hitbox (feet footprint is `PLAYER_RADIUS`, torso is a cylinder);
  `PLAYER_HEIGHT` vertical range.
- **Trees (fir/oak)** — trunk-only 3D boxes (canopy does not block the player);
  box re-computed per frame as the tree grows.
- **Rocks/ores/workbenches/ovens/buildings** — full-model 3D boxes.
- **Doors** — the `prop_door` panel is a full 3D box; it is disabled when open or swinging.
- **Placed models / chests / NPCs / enemies** — full-model 3D boxes; male/female base
  characters are approximated by a torso cylinder.
- **Placeed wood floors** — normal per-tile 3D boxes. Floors remain walkable (no lateral
  push-out); the player stands on the top of the specific tile under their footprint.
- **Collision resolution** (`engine/src/collisions.js`) pushes the player out of a
  box only when vertical ranges overlap and the player's footprint enters it.
- The F8 debug overlay draws each instance's box as a wireframe cuboid, plus
  the player's box (cyan).
- Camera obstacle avoidance (`engine/src/camera.js`) pulls the camera back along
  the ray just before it enters an overlapping 3D box.

## Physics and controls

Capsule-style movement on a flat world (`MAP_SIZE=900`, `GROUND_Y=0`):

- Gravity `22 u/s^2`; vertical velocity from a jump impulse, grounded when `y <= 1.9` (`PLAYER_HEIGHT`).
- Horizontal velocity from the normalized move direction × speed (4.6 walk / 8.2 run).
- Player is kept inside the map boundary (clamp to ±(MAP_SIZE/2 − 2)).
- Facing: `playerGroup.rotation.y` damps toward the movement direction
  (`yaw = atan2(dir.x, dir.z)`) at rate 10/s, with a subtle walk bob while moving.
- Facing convention: `facing = (sin camYaw, 0, cos camYaw)`; right vector = `cross(facing, up) = (−cos, 0, sin)`.
- Camera: professional 3rd-person orbit behind the player — smoothed orbit (yaw/pitch), smoothed zoom (3.0–9.0 u), pitch clamped [0.08, 1.05] rad, ground- and obstacle-aware
  (trees, rocks, ores, workbenches, smithy ovens), exact entry-time avoidance along the target→camera ray, smoothed look-target, FOV toggle at 55/90°.

## Hotbar and inventory UI

The player starts with an **empty** inventory (no starting items) and **0 gold**.

Classic clean HUD, bottom-center hotbar with 10 selectable slots (`1`-`9` and `0`, wheel-over-bar to cycle). `Inv` button bottom-right (or `I`) opens a 5-page × 20-item inventory panel. The hotbar also shows a stack badge (`x{count}`) for stacked items. Drag an item from the inventory into a hotbar slot and the hotbar **links** to that inventory slot — the hotbar shows the inventory item and the item remains in the inventory. Drag a hotbar slot back to the inventory to unlink; drag between inventory cells to swap/move. Pressing Tab toggles a mouse-grab mode (pointer lock, hidden cursor, free camera look); Tab again or opening the inventory ungrabs. Selecting a hotbar slot (or scrolling over the bar) shows the linked item's name.

**Stacking:** resource items (wood, stone, ores, coal, charcoal, all bar types) and consumables/misc items (rat bones, healing stones, scrolls) stack up to **50 per slot** in the player inventory, NPC inventory, chest inventory, and the smithy oven inventory. Weapons, tools, and other gear stay individual slots. Cell badges show `x{count}` for stacks with count > 1.

## Map and map editor

The map editor (enter via the **Map** button) spawns an empty map in fly mode
(SPACE up / CTRL+SHIFT down, W A S D move) and lets you place buildings, geometry,
models, chests, trees, rocks, enemies and NPCs, then save the map to `engine/maps/*.json`.
Each NPC is assigned a unique **id** (`npc_shop_N` / `npc_quest_N`) by `makeNPC` when its `def.id` is missing; the id is serialized with the NPC in the map JSON and shown in the NPC editor header.

The editor also has a **Geometry** mode (📐) with three orthographic preview viewports
(front/side/top), snap-to-grid handles, scale (1×/2×), triplanar textures, and per-view tint;
and a **Brush** mode (🖌️) that paints instanced grass clumps onto map geometry (size/density/scale/variant; committed as `map.brush`).

Clicking an NPC opens an editor panel (shop / questgiver) where inventory slots, quests and the NPC gender can be edited (male by default, female via the Gender selector; the model is swapped in the scene and the map JSON stores `gender`).
Clicking an enemy (rat) opens an **enemy editor panel**: the enemy's level can be set (with the matching level points) and its loot can be edited — each slot shows the item, its quantity and a drop chance (0–100%), with a remove button; an Add section lists every game item so you can add loot (chance defaults to 100%). The enemy's level/loot are serialized into the map JSON (`enemies[]`) and honored at spawn/death time.
Quest destinations are chosen from a dropdown listing real NPC **ids** (value = id, label = name + id)
rather than free text — `targetNPC` stores the id.
While an editor panel (or the editor inventory panel) is open, the game ignores game key input entirely; ESC closes the modal/panel first, and the editor only closes after that. ESC exits the map editor.

The enemy and NPC editor panels also have a **Presets** section: the current level, inventory and quests (for NPCs) can be saved as a named preset, stored per entity type (`enemy:<name>` and `npc:<role>`) in `localStorage` (`beledarian_presets_v1`). Presets persist across map loads — they live in the browser's `localStorage`, not in the map JSON.

## Time system

- **`state.ingameTime`** accumulates ingame seconds: real seconds × **4** (`TIME_SCALE`).
- **Sun rise/set** (ported from the `inspiration/ocean_demo` sky system): `engine/src/sky.js` owns the
  sun, moon, sun disc, glow, gradient sky domes (day + night), ambient light and fog color, volumetric
  sun/moon shafts, shooting stars, and the night-sky lightning pulse flash.
  The engine day is **6 hours**, with sunrise at `01:30` and sunset at `04:30` (3h daylight, max ~65° elevation).
  The game starts right before sunrise (`ingameTime = 1.4h · 3600`, 01:24).
- **Moon**: blue-tinted moon in the night sky, opposite the sun along the same path (rises `04:30`, sets `01:30`, max ~65° elevation). It renders as a canvas-textured sprite plus a low-intensity blue directional light and blue-tinted ambient/fog. Phases cycle every 4 ingame days — Day 1 partial, **Day 2 first full moon**, then 0.7, 0.45, repeating.
- One ingame day = **6 hours** (`INGAME_DAY_HOURS = 6`, `INGAME_DAY_SECONDS = 21600`), so a full ingame day lasts **5400 real seconds (90 real minutes)**.
- Tree growth is measured in ingame time: one ingame hour (3600 ingame seconds = 900 real seconds) to reach full size.
- A small **digital clock** at the top-left (`#clock`, next to the HUD) shows `Day N · HH:MM · <weather>` — an ingame day runs `00:00` to `06:00`.
- Cut trees, mined rocks and ore rocks **respawn after one full ingame day (21600 ingame seconds) has passed**: `ctx.treeRespawns` queues delayed respawns that `updateFirs` / `updateOakTrees` / `updateRocks` / `updateOreRocks` process each frame (trees regrow from small seed size, rocks/ores reappear).
- The clock updates once per frame; nothing is stored to disk.

## Mana

The player carries a mana pool tracked in `state.mana` / `state.maxMana`.

- **Max mana** = `10 × intelligence` (int level 1 → 10 mana, int 2 → 20, int 3 → 30, ...).
- **Regeneration**: 0.1% of max mana per second (`MANA_REGEN_RATE = 0.001`), also refilled on reset/respawn.
- **HUD**: a blue mana bar sits under the HP bar (below HP, above XP), showing `Mana {current}/{max}`.
- **Level-ups** recompute max mana from the intelligence stat and clip current mana into range.

## Stats

All entities — the player, NPCs and enemies — share a common stat block defined in
`engine/src/stats.js`. At level 1 every entity starts with **1** of each:
`strength`, `agility`, `intelligence`, `endurance`. The default list is a single file
(`DEFAULT_STATS`) so adding more stats later means adding an entry there (and in `createStats()`),
which is then shared by player, NPCs and enemies automatically.

- **Gather speed**: axe/pickaxe gather duration scales with strength (each strength point adds 25% faster gathering) — `gatherSpeedFactor(stats)` in `engine/src/stats.js`, used by `durationFor`/`startMining` in `engine/src/mining.js`.
- **Player**: `state.playerStats` holds the current stats and `state.playerLvlPoints` the unspent level points. On every level-up (`grantPlayerXP`) the player gains **1 level point** — not yet spendable (stat allocation comes later).
- **NPCs / enemies**: created in `engine/src/entities.js` (`makeNPC` / `makeEnemy`) with `stats: createStats()` and `lvlPoints: lvl - 1` for their map level (e.g. lvl 10 → 1 of each stat plus 9 unspent points).
- Helper functions: `createStats()` (fresh defaults), `lvlPointsFor(lvl)` (level-point count for a leveled entity), `addLvlPoint(entity)` (award 1 point — kept for when stat spending is implemented).

## Resources — trees and rock/ores

Trees (fir and oak) and rocks/ores are interactable entities. Press **E** within 3.5 u to cut a tree (axe in hand) or mine a rock/ore (pickaxe in hand).

- **Trees** grow over time (growth 0→1) and yield wood scaled by growth: `1 + round((2 + growth*6) * targetScale)` fir/oak wood. Fir trees need any axe; oak trees need an oak-wood axe or better.
- **Plain rocks** yield raw stone (stone pickaxe); **ore rocks** (iron/silver/gold/mythril/adamantite/coal) yield raw ore scaled by rock size (matching pickaxe tier).
- The held tool must be good enough; otherwise the E prompt shows what it needs. Success/failure is shown as a toast notification.
- Cut/mined instances are removed from the world; the nearest target in range is chosen (same as NPC/chest/workbench/smithy interaction).
- **Respawn:** cut trees and mined rocks/ores reappear in place after **1 full ingame day** has passed (trees re-grow from small seed size, rocks/ores reappear), tracked via `ctx.treeRespawns`.

## Chests

Two types of chests sit on the map: normal chests (storage) and loot chests (take-only).
Press **E** within 3.5 u to open the nearest one (or an NPC). The chest panel shows the contents:

- **Normal chest**: take items in and out — every item/gold has a **Take** button; a **Stow** section
  lists stored player-inventory items (plus gold) so they can be put back into the chest.
  Resources stack up to 50 per slot; the stow button adds one item at a time.
- **Loot chest**: items can only be taken (never stored). Once it is empty, the chest vanishes from the world.

Chest panels close automatically if the player walks out of range.

## NPCs, shop, and quests

NPCs wander the map; shopkeepers and questgivers use the male base model by default and can be
switched to the female model in the map-editor NPC editor (Gender row). Two roles:

- **Shopkeeper** — a gold-based shop. Press **E** within 3.5 u to toggle the NPC panel;
  buy items with gold from the NPC's inventory (tools and consumables).
- **Questgiver** — presents quests with accept/decline buttons. Quest types: `gathering`,
  `headhunter`, and `delivery` (plus legacy `rat-cull` / `treasure-haul`).
  Accepted quests track progress in `state.questProgress` (incremented by killing the enemy, tied to the accepted quest's objective). When progress reaches the goal, the panel shows a Claim button that hands the reward from the questgiver's inventory (bone items, gold, scrolls, etc.).

## Enemies and combat

- **Attack / use**: press **LMB** (mouse 1) while the mouse is captured (TAB) or press the number of the slot holding the item — the first press switches the held item, the second press activates it (weapon attack, heal, etc.). Weapon damage scales with strength, cooldown scales with agility. With nothing in hand, a bare punch is launched (strength-scaled damage, agility-scaled cooldown). Rat hp is 30.
- **Enemy drop**: on death, the enemy's inventory is dropped — gold pieces go to `state.gold` and items go to the player inventory. Each loot slot is rolled against its drop chance (stored as `chance` in the map JSON, 100% = always); slots that fail the roll are skipped. Quest progress increments for any accepted quest targeting this enemy.
- **Respawn**: the rat auto-respawns after ~6 s (and on R reset).
- **Flee**: enemies below 35% HP run away from the player at 1.8× speed. Rat has it enabled; later enemy definitions can set `flee: false` to disable.

## Player inventory / gold

- Inventory starts **empty** (no starting items). 100 slots, hotbar-linked, resources stacked to 50/slot.
- Gold is tracked in `state.gold` (HUD counter, not a normal inventory item).
- Items drop from enemy death; quest rewards are hand-out gifts from questgivers.

## Smithy oven (queue and inventory)

Press **E** near the smithy oven to open the panel. Charcoal and smelt recipes are queued with an unlimited queue (no 8-job cap); identical jobs stack in the queue display as e.g. `smelt iron bar (coal) (x5)`, and the queue section is always shown (even when empty). The oven inventory stores stacked outputs (max 50/slot); each stack has a **Take** button that removes one item from the oven and adds it to the player inventory.

## Rendering and optimization budget

- `WebGLRenderer` with `antialias`, `pixelRatio ≤ 2`, PCF soft shadows,
  hemisphere + directional (2048 px shadow map covering ±120 u).
- Delta-time loop, clamped to 50 ms (`dt`), no per-frame allocations.
- 24×24 repeated canvas textures, with triplanar map textures for geometry.
- One `PlaneGeometry` — cheap geometry; the GLB models are a handful of meshes.
- FPS counter updated at 2 Hz (only when `fpsTime` passes 0.5 s) to limit DOM writes.
- HUD and loading overlay are static DOM; canvas appended once.

Current verified budget: ~180–240 FPS in-browser (canvas 1000×700, pixelRatio 1).

## Particle system

`engine/src/particles.js` — one draw call per emitter (`THREE.Points` + custom shader), CPU-integrated physics, ring-buffer pooled particles. Designed to power
weather (rain/snow), spell effects (magic/sparks) and hit effects (sparks/smoke/hit bursts) — the same engine for everything.

API:
- `addEmitter(spec)` — spec: `{ id, position, follow?, rate, lifetime, size,
  colorStart, colorEnd, alpha, gravity, drag, spread, speed, direction,
  sizeGrowth, blending, maxParticles, duration, texture? }`
- `removeEmitter(id)`, `clearParticles()`, `makeEmitterSpec(preset, position, overrides)`
- `updateParticles(dt)` — called from `main.js` in the delta-time loop

Named presets: `rain`, `snow`, `sparks`, `smoke`, `magic`, `hit` (one-shot burst that auto-cleans itself after its duration).

Emitters are tracked via `ctx.particles`; they are cleared on map change and render alongside the scene each frame.

## Weather system

`engine/src/weather.js` — time-driven weather built on the particle engine and the engine time system (`state.ingameTime`). Six tiers, worsening by cloud density/height and rain density: **clear → slightly cloudy → cloudy → little rain → lot of rain → lightning storm** (`WEATHER_TIERS`). A weather slot advances every 15 ingame minutes (900 ingame seconds); the tier follows a random walk biased toward clear. Clouds are particle emitters (`weather-clouds`) hovering ~62 u above the player (drifting horizontally, alpha 0.42–0.80), pinned to the player's position each frame. Rain is spawned only from the cloud layer, layered (falling streaks + micro-splashes + falling mist + wet haze), with gravity 80–104 and a 3-second fade. In the lightning storm tier, a periodic jagged bolt strikes from the cloud layer to the ground with a bright flash and a lingering ground impact. The weather label is shown in the HUD clock line (`Day N · HH:MM · <weather>`). Weather emitters are cleared on map change and re-created on the next frame.

## Grass

`engine/src/grass.js` — instanced grass blade clumps (custom shader, per-clump sway + instanceColor tint), built from the map's `brush`. Brush mode in the editor paints clumps onto map geometry; clumps are committed to the map JSON (`map.brush`). Grass bends around the player and NPCs (torso-cylinder hitbox carve-out), and tints with the slot's variant (`auto`, `grass`).

## Blender model pipeline

`tools/make_tool.py` (runs inside Blender 5.3 `blender-launcher -b -P`):
- Builds a low-poly tool (pickaxe / axe / hammer) in a material variant — wood_fir, wood_oak (the existing fir and oak wood types), stone (rock), and iron / silver / gold / mythril / adamantite (ore types) — each with a stout wood handle and metallic/wood head, geometry per tool.
- Exports glTF 2.0 to `engine/models/<tool>_<variant>.glb` (24 variants). Env vars: `TOOL`, `VARIANT`, `TOOL_GLB`.
- One of each variant is stored in the first normal chest (`(8, -10)`) on the map.

`engine/new_models.py` (runs inside Blender 5.3 `blender-launcher -b -P`):
- Clears the scene and builds two fantasy base characters side-by-side in the viewport —
  `Fantasy_Base_Male` and `Fantasy_Base_Female` — with a procedural low-poly construction
  (lofted octagonal limbs, tapered icosphere head, stylized wedge feet, mitten hands).
- Exports each as its own GLB (`engine/models/fantasy_base_male.glb` and
  `engine/models/fantasy_base_female.glb`) via `bpy.ops.export_scene.gltf(export_format='GLB')`.
- The mesh geometry is rotated 180° about the up axis before export so the front maps to glTF -Z, matching the engine's load-and-flip convention (models face +Z after load).
- Both characters are built at real-world scale: the male is ~1.75 m tall and the female is ~1.66 m, with the origin at (0, 0, 0) directly between their feet — drop-in ready for Godot, Unity, or Unreal Engine.
- Modular Material Slots: each GLB includes three separate PBR material slots (Skin, Linen, and Hair) so you can dynamically swap skin tones, hair colors, or hide the underwear meshes when equipping armor pieces in your RPG.
- Env vars: `is_female` toggles proportions and palette; output is always
  `engine/models/fantasy_base_male.glb` / `engine/models/fantasy_base_female.glb`.

`tools/make_raw_material.py` (runs inside Blender 5.3 `blender-launcher -b -P`):
- Builds a low-poly raw material chunk — fir_wood / oak_wood (stubby log with a pale end cap),
  stone (irregular jittered rock body + shard), and iron / silver / gold / mythril / adamantite
  ores (rock body + embedded metallic ore-chunk icosahedra).
- Exports glTF 2.0 to `engine/models/<type>.glb`. Env vars: `TYPE`, `RAW_GLB`.
- Plain `diffuse_color` materials (Blender 5.3-compatible).

`tools/make_rat.py` (runs inside Blender 5.3 `blender-launcher -b -P`):
- Builds a detailed low-poly rat → `engine/models/rat.glb`. Env vars: `RAT_GLB`.

Raw material items are registered in the item catalog (`engine/src/ui.js`, class `material`):
`fir_wood` (🪵), `oak_wood` (🪵), `raw_stone` (🪨), `iron_ore`, `silver_ore`, `gold_ore`,
`mythril_ore`, `adamantite_ore`, `coal_ore` (⛏).

## Server (`server.py`)

Standard library only — no dependencies. `ThreadingHTTPServer` on `127.0.0.1:8090`.
Serves:

- `GET /`            → `index.html`
- `GET /src/...`     → JS/CSS with correct Content-Type (`model/gltf-binary` for `.glb`)
- `GET /models/...`  → `.glb` / `.gltf`
- `GET /maps/...`    → `.json` files
- `POST /maps/<name>.json` → writes/updates a map JSON + its `index.json` entry
- `POST /maps/<name>.json?rename=...` → renames a map entry
- `DELETE /maps/<name>.json` → deletes a map + its index entry

Path normalization strips `..` and anything outside `engine/` (returns 404), names validated
`[a-z0-9_-]{1,64}`, body ≤ 2 MiB, `Cache-Control: no-store`.

## Launch (`launch.sh`)

1. Kills any stale server on the port;
2. Starts `server.py` in the background (PID printed);
3. Opens `http://127.0.0.1:8090/` via `xdg-open` (fallback `firefox`, `google-chrome`);
4. Exits — the server keeps running in the background (PID printed).
   Stop it with `kill $(lsof -ti :8090)`.

Usage: `engine/launch.sh [port]` (default 8090).

## Verification status

- GLBs exported from Blender 5.3 (male ~18 KB, female ~19 KB) — loaded in the in-app browser
  (console log `[engine] GLTF loaded: ./models/fantasy_base_male.glb`) — player, shop NPC and
  quest NPC models rendering with the +Z facing convention.
- Server: `GET /` / `/src/main.js` / `/src/state.js` / `/src/world.js` / `/src/player.js` /
  `/src/camera.js` / `/src/entities.js` / `/src/controls.js` / `/src/ui.js` / `/src/three.module.js` /
  `/src/GLTFLoader.js` / `/models/player.glb` → 200; `/../etc/passwd` → 404.
- Controls (in-browser): W+Shift moves player forward to +z; D to −x (screen right);
  A back to +x; yaw follows the movement direction; jump verified grounded.
- Resources (in-browser): 40 targets collected (5 firs, 5 oaks, 5 rocks, 35 ore rocks);
  cutting firs (~8 wood) and mining iron/coal/raw rocks/raw stones verified; weak-tool rejection with correct messages;
  instances are removed from their groups and yield rewards to the inventory.
- Rendering: canvas mounted, HUD visible, FPS counter live (~180 FPS).

## Known limitations / next steps

- Enemy AI: enemies chase the player within detection range but stop at attack range (never
  clip into the player) and launch attacks every `1/(dex * weapon attack speed modifier)` seconds
  (base attack speed is 1 => one attack per second). Attack damage reduces the player HP (shown in
  the HUD); death respawns the player at the spawn. Rat is the first enemy.
- Flee behavior (per-enemy toggle): enemies below 35% HP run away from the player at
  1.8× speed. Rat has it enabled; later enemy definitions can set `flee: false`.
- NPCs default to the male base model with a gender selector (male/female) in the map-editor NPC panel; shop/quest interaction via E-panel is implemented.
- No animations/state machines yet (walking bob is cosmetic only).
- Stats are wired into attack damage (strength) and cooldown (agility); HP/speed allocation is still pending.
- No audio/music.
- Enemy combat is implemented (equipment/punch attack, flee, death drop, respawn).
- `launch.sh` opens the browser and exits — the server keeps running in the background; run `kill $(lsof -ti :8090)` to stop it.
