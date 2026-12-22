/* ====================================================================
   Texture brush rendering.
   A stroke only decides WHERE a texture shows: it is drawn into a small
   mask. The pixels themselves come from the same world-space material
   the placed geometry uses, so paint and geometry always match.
   A surface is a flat w x h rectangle (box face or ground), split into
   chunks that are only allocated where something was painted.
   ==================================================================== */
import * as THREE from 'three';

const CHUNK_SIZE = 8;       // world units per mask chunk
const MASK_PX_PER_UNIT = 64; // resolution of the stroke outline only

export function createTexturePainter(makeMaterial) {
  const surfaces = new Set();

  // group: positioned/oriented so that the rectangle lies in its local XY plane
  function createSurface(group, w, h) {
    const surface = { group, w, h, chunks: new Map() };
    surfaces.add(surface);
    return surface;
  }

  function clearSurface(surface) {
    for (const layers of surface.chunks.values()) {
      for (const layer of layers.values()) {
        surface.group.remove(layer.mesh);
        layer.mesh.geometry.dispose();
        layer.mesh.material.dispose();
        layer.mask.dispose();
      }
    }
    surface.chunks.clear();
  }

  function removeSurface(surface) {
    clearSurface(surface);
    surfaces.delete(surface);
  }

  function createLayer(surface, i, j, textureName) {
    const x = i * CHUNK_SIZE, y = j * CHUNK_SIZE;
    const w = Math.min(CHUNK_SIZE, surface.w - x);
    const h = Math.min(CHUNK_SIZE, surface.h - y);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(w * MASK_PX_PER_UNIT));
    canvas.height = Math.max(1, Math.ceil(h * MASK_PX_PER_UNIT));
    const g = canvas.getContext('2d');
    g.fillStyle = '#000';
    g.fillRect(0, 0, canvas.width, canvas.height);
    const mask = new THREE.CanvasTexture(canvas);
    mask.flipY = false;
    mask.generateMipmaps = false;
    mask.minFilter = THREE.LinearFilter;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), makeMaterial(textureName, mask));
    mesh.position.set(x + w / 2 - surface.w / 2, y + h / 2 - surface.h / 2, 0);
    mesh.receiveShadow = true;
    surface.group.add(mesh);
    return { canvas, mask, mesh, x, y, w, h };
  }

  function drawPath(layer, points, width, color) {
    const g = layer.canvas.getContext('2d');
    const sx = layer.canvas.width / layer.w, sy = layer.canvas.height / layer.h;
    const px = p => (p.x - layer.x) * sx;
    const py = p => (p.y - layer.y) * sy;
    g.fillStyle = g.strokeStyle = color;
    g.lineCap = g.lineJoin = 'round';
    g.lineWidth = width * MASK_PX_PER_UNIT;
    g.beginPath();
    if (points.length === 1) {
      g.arc(px(points[0]), py(points[0]), g.lineWidth / 2, 0, Math.PI * 2);
      g.fill();
    } else {
      g.moveTo(px(points[0]), py(points[0]));
      for (let i = 1; i < points.length; i++) g.lineTo(px(points[i]), py(points[i]));
      g.stroke();
    }
    layer.mask.needsUpdate = true;
  }

  // points: [{u, v}] in 0..1 over the surface
  function paint(surface, points, width, textureName) {
    if (!points.length) return;
    const pts = points.map(p => ({ x: p.u * surface.w, y: p.v * surface.h }));
    const r = width / 2;
    const maxI = Math.max(0, Math.ceil(surface.w / CHUNK_SIZE) - 1);
    const maxJ = Math.max(0, Math.ceil(surface.h / CHUNK_SIZE) - 1);
    const cell = (value, max) => Math.min(max, Math.max(0, Math.floor(value / CHUNK_SIZE)));
    const touched = new Set();
    for (let k = 0; k < pts.length; k++) {
      const a = pts[Math.max(0, k - 1)], b = pts[k];
      for (let i = cell(Math.min(a.x, b.x) - r, maxI); i <= cell(Math.max(a.x, b.x) + r, maxI); i++) {
        for (let j = cell(Math.min(a.y, b.y) - r, maxJ); j <= cell(Math.max(a.y, b.y) + r, maxJ); j++) touched.add(`${i},${j}`);
      }
    }
    for (const key of touched) {
      let layers = surface.chunks.get(key);
      if (!layers) surface.chunks.set(key, layers = new Map());
      if (!layers.has(textureName)) {
        const [i, j] = key.split(',').map(Number);
        layers.set(textureName, createLayer(surface, i, j, textureName));
      }
      // newest paint wins: add to this texture's mask, cut it out of the others
      for (const [name, layer] of layers) drawPath(layer, pts, width, name === textureName ? '#fff' : '#000');
    }
  }

  // call once a texture image has arrived
  function refreshTexture(textureName) {
    for (const surface of surfaces) {
      for (const layers of surface.chunks.values()) {
        const layer = layers.get(textureName);
        if (!layer) continue;
        layer.mesh.material.dispose();
        layer.mesh.material = makeMaterial(textureName, layer.mask);
      }
    }
  }

  return { createSurface, clearSurface, removeSurface, paint, refreshTexture };
}
