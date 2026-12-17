/* ====================================================================
   Controls — all input/camera/UI settings live in this file.
   Import `controls` in main.js; never hardcode keys or numbers elsewhere.
   ==================================================================== */

export const controls = {
  /* Movement */
  movement: {
    forwardKeys: ['w', 'arrowup'],
    backKeys: ['s', 'arrowdown'],
    leftKeys: ['a', 'arrowleft'],
    rightKeys: ['d', 'arrowright'],
    runKey: 'shift',
    jumpKey: ' ',
    walkSpeed: 4.6,
    runSpeed: 8.2,
    jumpVelocity: 7.5,
    gravity: 22,
    playerHeight: 1.9,
  },

  /* Camera */
  camera: {
    orbitSpeed: 0.0045,         // yaw per px of mouse drag
    pitchSpeed: 0.003,          // pitch per px of drag
    pitchMin: -0.45,            // camera below horizon — look up into the sky
    pitchMax: 1.05,             // ~60 degrees looking down at the player
    zoomMin: 3.0,
    zoomMax: 9.0,
    wheelZoomSpeed: 0.012,
    followDamp: 10,             // orbit/position smoothing rate (1/s)
    zoomDamp: 6,                // zoom ease rate (1/s)
    lookDamp: 12,               // look-target smoothing rate (1/s)
    baseDistance: 5.0,
    height: 1.6,
    fovDefault: 55,
    fovToggle: 90,
    toggleKey: 'v',
  },

  /* Hotbar — 10 slots (1..9,0) */
  hotbar: {
    size: 10,
    keys: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    scroll: true,               // mouse wheel over the bar cycles selection
  },

  /* Inventory — 5 pages x 20 items */
  inventory: {
    pages: 5,
    slotsPerPage: 20,
    toggleKey: 'i',
    buttonId: 'inv-button',      // bottom-right "Inv" button
    pageKeys: ['page1', 'page2', 'page3', 'page4', 'page5'],
  },

  /* Mouse grab / unhide (Tab) */
  mouseGrab: {
    key: 'tab',
    pointerLock: true,
    sensitivity: 0.0025,         // radians per movement pixel
    fallbackDragSensitivity: 0.005,
  },

  /* Stamina — 50 max, recharges 10%/s (5/s); dodge costs 20 */
  stamina: {
    max: 50,
    regenRate: 5,                // 10% of max per second
    dodgeCost: 20,
    dodgeDistance: 7,            // meters dashed (≈ 28 u/s dash speed)
    dodgeDuration: 0.25,         // seconds of dash (invincibility lasts this long)
    dodgeMinSprintTime: 0.1,     // must sprint this long before dodge is allowed
    sprintRate: 1,               // stamina drained per second while sprinting
  },

  /* Equipment — held-item activation (attack / use) */
  equipment: {
    mouseButton: 0,         // left mouse button
    capturedOnly: true,     // LMB works only while the mouse is captured (Tab)
  },

  /* Interact with NPC or chest (E) */
  interactKey: 'e',
  interactRange: 3.5,

  /* Other */
  resetKey: 'r',

  /* Debug — show hitboxes */
  debugKey: 'f8',

  /* Build panel — hammer in hand, press F */
  buildKey: 'f',

  /* Time & weather menu — press F9 */
  timeWeatherKey: 'f9',

  /* Map editor — fly mode (Space up, Ctrl down, Shift faster, WASD move) */
  editor: {
    upKey: ' ',                       // Space — rise
    downKey: 'control',               // Ctrl — descend
    speedKey: 'shift',                // Shift — go faster
    fastMultiplier: 2.0,              // Shift: double horizontal speed
    moveSpeed: 14.0,                  // faster WASD movement
    flySpeed: 7.0,                    // vertical rise/descend speed (u/s)
    hoverDamp: 8,                     // damping rate (1/s) toward hover
    minY: 0.5,
    maxY: 60,                         // flight altitude ceiling
  },
};

/* Helpers ---------------------------------------------------------------- */

export function hasAny(keys, list) {
  for (const k of list) { if (keys.has(k)) return true; }
  return false;
}

export function keyForSlot(slot) {
  return controls.hotbar.keys[slot];
}
