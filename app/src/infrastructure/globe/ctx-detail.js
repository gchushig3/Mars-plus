// CTX V01 geographic tile cache used by Caltech's published scene.
import { terrainTile } from './terrain-tiles.js';

export const CTX_TILES = 'https://astro.arcgis.com/arcgis/rest/services/OnMars/CTX1/MapServer/tile';
export const CTX_SOURCE = 'https://murray-lab.caltech.edu/CTX/';
export const DEGREE_M = Math.PI * 3396190 / 180;
const size = 512;
const wrap = (n, m) => ((n % m) + m) % m;

export function detailWindow(camera, width, height, screenM, span = 5, layer = 'viking') {
  if (!(screenM > 0) || screenM > 2800 || Math.abs(camera.lat) >= 88) return null;
  const cos = Math.max(0.035, Math.cos(camera.lat * Math.PI / 180));
  // Bound longitude span and transfer at high latitudes and on ultrawide displays.
  const targetM = screenM * Math.max(1, width / (size * 3 * cos), height / (size * 3));
  const level = Math.max(0, Math.min(layer === 'viking' ? 12 : 7, Math.round(Math.log2(DEGREE_M * 180 / (size * targetM)))));
  const rows = 2 ** level, cols = 2 * rows;
  const x = Math.floor(wrap(camera.lon + 180, 360) / 360 * cols);
  const y = Math.min(rows - 1, Math.floor((90 - camera.lat) / 180 * rows));
  if (layer !== 'viking' && level === 7) span = Math.min(3, span);
  const mid = Math.floor(span / 2);
  const west = x - mid, top = Math.max(0, y - mid), heightTiles = Math.min(rows - top, span);
  return { layer, level, rows, cols, west, top, widthTiles: Math.min(span, cols), heightTiles,
    pitch: DEGREE_M * 180 / (size * rows), key: [layer, level, west, top].join('/') };
}

export function createSurfaceDetail(drawTexture, invalidate) {
  const cache = new Map();
  let current, timer, controller, ready = new Set(), finished = false, retryAfter = 0;
  const tileKey = (level, x, y) => level + '/' + y + '/' + x;
  async function fill(win, signal) {
    const jobs = [];
    for (let j = 0; j < win.heightTiles; j++) for (let i = 0; i < win.widthTiles; i++) {
      const x = wrap(win.west + i, win.cols), y = win.top + j;
      jobs.push({ i, j, x, y, key: win.layer + '/' + tileKey(win.level, x, y) });
    }
    const mid = Math.floor(win.widthTiles / 2);
    jobs.sort((a, b) => Math.hypot(a.i - mid, a.j - mid) - Math.hypot(b.i - mid, b.j - mid));
    let cursor = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (cursor < jobs.length && !signal.aborted) {
        const { i, j, x, y, key } = jobs[cursor++];
        try {
          let tile = cache.get(key);
          if (!tile) {
            const fetchSignal = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
            if (win.layer === 'viking') {
              const r = await fetch(CTX_TILES + '/' + tileKey(win.level, x, y), { signal: fetchSignal });
              if (!r.ok) continue;
              tile = { bitmap: await createImageBitmap(await r.blob()) };
            } else tile = await terrainTile(win.level, x, y, win.layer, fetchSignal);
            const { bitmap } = tile;
            if (signal.aborted || bitmap.width !== size || bitmap.height !== size) { bitmap.close(); continue; }
            cache.set(key, tile);
            if (cache.size > 50) {
              const oldest = cache.keys().next().value;
              cache.get(oldest).bitmap.close();
              cache.delete(oldest);
            }
          }
          if (signal.aborted) return;
          drawTexture(tile.bitmap, win, i, j);
          ready.add(key);
          invalidate();
        } catch { /* Leave gaps transparent so the bundled mosaic remains visible. */ }
      }
    }));
    if (signal.aborted) return;
    finished = true;
    if (ready.size !== jobs.length) retryAfter = Date.now() + 30000;
    invalidate();
  }
  function update(win) {
    if (current?.key === win?.key && !(retryAfter && Date.now() >= retryAfter)) return;
    clearTimeout(timer);
    controller?.abort();
    current = win;
    ready = new Set();
    finished = false;
    retryAfter = 0;
    drawTexture(null, win);
    if (!win) return;
    controller = new AbortController();
    const { signal } = controller;
    timer = setTimeout(() => fill(win, signal), 180);
  }
  function sample(point) {
    if (!current) return {};
    const { cols, rows, level, pitch } = current;
    const x = Math.floor(wrap(point.lon + 180, 360) / 360 * cols);
    const y = Math.floor((90 - point.lat) / 180 * rows);
    const key = current.layer + '/' + tileKey(level, x, y);
    if (ready.has(key)) {
      if (current.layer === 'viking') return { ctxPitch: pitch };
      const px = Math.floor(wrap(point.lon + 180, 360) / 360 * cols * size) % size;
      const py = Math.floor((90 - point.lat) / 180 * rows * size) % size;
      const z = cache.get(key)?.altitude?.[py * size + px];
      if (z != null && z !== -32768) return { demPitch: Math.max(200, pitch), elevationKm: z / 1000 };
    }
    return { tileState: finished ? 'fallback' : 'loading' };
  }
  return { update, sample };
}
