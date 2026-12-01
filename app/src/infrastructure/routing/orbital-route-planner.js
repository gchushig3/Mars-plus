import { readAtlasSamples } from '../data/atlas-samples.js';
import { verifySiteAsset } from '../data/static-site-repository.js';
import { inBounds, marsDistance, referenceArc, summarizeTerrain, terrainWindow, topographicPath, wrapMarsLongitude } from '../../domain/routing/mars-route.js';

const BLEND = Object.freeze({
  id: 'blend', width: 106694, height: 53347, west: -180, north: 90,
  dx: 360 / 106694, dy: 180 / 53347, wrap: true, overviewM: [200, 200],
  dataOffset: 854272, rowBytes: 213388, nodata: -32768, fileBytes: 11384463908,
  source: 'https://astrogeology.usgs.gov/search/map/Mars/Topography/HRSC_MOLA_Blend/Mars_HRSC_MOLA_BlendShade_Global_200mp_v2',
  url: 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Mars/HRSC_MOLA_Blend/Mars_HRSC_MOLA_BlendDEM_Global_200mp_v2.tif',
});

const mod = (x, n) => (x % n + n) % n;
const inspectable = (grid, r, c) => r >= 0 && r < grid.height && (grid.wrap || (c >= 0 && c < grid.width));
const MAX_BLEND_DISTANCE_M = 8000;

/** Apply the same distance budget in every direction before checking the raster work budget. */
export function blendWindowFor(a, b) {
  if (marsDistance(a, b) > MAX_BLEND_DISTANCE_M) return null;
  return terrainWindow(BLEND, a, b, 18000);
}

async function gunzip(bytes) {
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

export async function readBlendStrip(grid, row, column, count, fetchRange = fetch, signal = AbortSignal.timeout(6000)) {
  const start = grid.dataOffset + row * grid.rowBytes + column * 2;
  return readBlendRange(grid, start, count, fetchRange, signal);
}

async function readBlendRange(grid, start, count, fetchRange, signal) {
  const bytes = count * 2;
  const end = start + bytes - 1;
  const response = await fetchRange(grid.url, {
    headers: { Range: 'bytes=' + start + '-' + end },
    signal,
  });
  if (response.status !== 206) {
    await response.body?.cancel();
    throw new Error('USGS raster did not return a partial response');
  }
  // Some cross-origin servers do not expose Content-Range to browsers.
  const range = response.headers.get('Content-Range');
  if (range && (!range.startsWith('bytes ' + start + '-' + end + '/') ||
      (grid.fileBytes && range !== 'bytes ' + start + '-' + end + '/' + grid.fileBytes))) {
    await response.body?.cancel();
    throw new Error('USGS raster returned a different byte range or product size');
  }
  const block = await response.arrayBuffer();
  if (block.byteLength !== bytes) throw new Error('USGS raster strip has an unexpected byte length');
  return new Int16Array(block);
}

async function blendWindow(grid, win) {
  const work = [];
  const z = new Float32Array(win.rows * win.cols).fill(NaN);
  // Taller windows coalesce up to four rows per fetch. This trades a bounded
  // amount of transfer for fewer network round trips on north–south routes.
  const rowStep = win.rows > 24 ? 4 : 1;
  for (let j = Math.max(0, -win.r0); j < win.rows; j += rowStep) {
    const row = win.r0 + j;
    if (row >= grid.height) break;
    const rows = Math.min(rowStep, win.rows - j, grid.height - row);
    if (rows > 1 && mod(win.c0, grid.width) + win.cols > grid.width) {
      work.push({ row, rows, col: 0, count: grid.width, offset: j * win.cols, wrap: true });
      continue;
    }
    for (let c = 0; c < win.cols;) {
      const col = mod(win.c0 + c, grid.width);
      const count = Math.min(win.cols - c, grid.width - col);
      work.push({ row, rows, col, count, offset: j * win.cols + c });
      c += count;
    }
  }
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(14000)]);
  let cursor = 0;
  try {
    await Promise.all(Array.from({ length: Math.min(8, work.length) }, async () => {
      for (; cursor < work.length;) {
        signal.throwIfAborted();
        const { row, rows, col, count, offset, wrap } = work[cursor++];
        const stride = grid.rowBytes / 2;
        const block = await readBlendStrip(grid, row, col, count + (rows - 1) * stride, fetch, signal);
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < (wrap ? win.cols : count); c++) {
            const value = block[r * stride + (wrap ? mod(win.c0 + c, grid.width) : c)];
            if (value !== grid.nodata) z[offset + r * win.cols + c] = value;
          }
        }
      }
    }));
  } finally {
    controller.abort();
  }
  return z;
}

export function createOrbitalPlanner(regions, params, base = 'data/world/', atlasBase = 'data/atlas/') {
  let metaRequest;
  const tileData = new Map();
  const atlases = new Map();
  const loadMeta = () => metaRequest ??= fetch(base + 'mola.json')
    .then((r) => { if (!r.ok) throw new Error('MOLA catalog unavailable'); return r.json(); })
    .catch((error) => { metaRequest = null; throw error; });
  const loadTile = (key, entry, size) => {
    if (!tileData.has(key)) {
      const load = (async () => {
        const response = await fetch(base + entry.file);
        if (!response.ok) throw new Error('MOLA tile unavailable');
        const data = await response.arrayBuffer();
        await verifySiteAsset(entry, data);
        const decoded = await gunzip(data);
        if (decoded.byteLength !== size ** 2 * 2) throw new Error('MOLA tile size differs from catalog');
        return new Int16Array(decoded);
      })();
      tileData.set(key, load);
      load.catch(() => tileData.delete(key));
    }
    return tileData.get(key);
  };
  async function molaModel() {
    const meta = await loadMeta();
    const { ppd, cols, rows, tile } = meta;
    return { id: 'mola', west: -180, north: 90, width: cols, height: rows, dx: 1 / ppd, dy: 1 / ppd,
      wrap: true, overviewM: [Math.round(59275 / ppd), Math.round(59275 / ppd)], source: meta.source,
      async readSamples(cells) {
        const groups = new Map();
        const values = new Float32Array(cells.length).fill(NaN);
        for (const [i, [r, x]] of cells.entries()) {
          if (r < 0 || r >= rows) continue;
          const c = mod(x, cols);
          const key = Math.floor(r / tile) + '-' + Math.floor(c / tile);
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push([i, (r % tile) * tile + (c % tile)]);
        }
        await Promise.all([...groups].map(async ([key, indexes]) => {
          const data = await loadTile(key, meta.tiles[key], tile);
          for (const [i, at] of indexes) if (data[at] !== meta.nodata) values[i] = data[at];
        }));
        return values;
      } };
  }

  async function solve(grid, win, a, b) {
    if (!win) return null;
    const cells = Array.from({ length: win.rows * win.cols }, (_, i) => [win.r0 + Math.floor(i / win.cols), win.c0 + i % win.cols]);
    const elevations = await grid.readSamples(cells);
    return topographicPath(grid, win, elevations, a, b, params);
  }

  function withSource(result, grid, reasons) {
    return { ...result, sourceId: grid.id, source: grid.source, overviewM: grid.overviewM, reasons };
  }

  const matchRegion = (p, q = p) => Object.entries(regions).find(([, e]) => inBounds(p, e.bounds) && inBounds(q, e.bounds));

  return {
    async surveyPoint(p) {
      const grid = await molaModel();
      const r = Math.min(grid.height - 1, Math.max(0, Math.floor((90 - p.lat) / grid.dy)));
      const c = Math.floor((wrapMarsLongitude(p.lon) + 180) / grid.dx);
      const [height, east, west, north, south] = await grid.readSamples([[r,c], [r,c+1], [r,c-1], [r-1,c], [r+1,c]]);
      const spacing = 3396190 * Math.PI / 180 * grid.dy;
      const lat = 90 - (r + .5) * grid.dy;
      const slope = Math.atan(Math.hypot((east - west) / (2 * spacing * Math.cos(lat * Math.PI / 180)),
        (north - south) / (2 * spacing))) * 180 / Math.PI;
      return { elevationM: Number.isFinite(height) ? height : null,
        slopeDeg: Math.abs(lat) <= 88 && [height, slope].every(Number.isFinite) ? slope : null };
    },
    async plan(a, b) {
      const reasons = [];
      const scene = matchRegion(a, b);
      if (scene) {
        const [id, entry] = scene;
        const [[south, west], [north, east]] = entry.bounds;
        const { width, height, elevationBaseM } = entry.samples;
        const grid = { id, west, north, width, height, dx: (east - west) / width, dy: (north - south) / height,
          overviewM: entry.overviewM, source: entry.catalog, wrap: false };
        const win = terrainWindow(grid, a, b);
        if (win) {
          try {
            if (!atlases.has(id)) atlases.set(id, readAtlasSamples(entry, atlasBase).catch((error) => { atlases.delete(id); throw error; }));
            const values = await atlases.get(id);
            grid.readSamples = (cells) => Float32Array.from(cells, ([r, c]) => {
              if (!inspectable(grid, r, c)) return NaN;
              const raw = values.getUint16((r * width + c) * 2, true);
              return raw === 65535 ? NaN : elevationBaseM + raw / 10;
            });
            const result = await solve(grid, win, a, b);
            if (result) return withSource(result, grid, reasons);
            reasons.push('sceneGap');
          } catch { reasons.push('sceneUnavailable'); }
        } else reasons.push('sceneExtent');
      }
      const narrow = blendWindowFor(a, b);
      if (narrow) {
        try {
          const z = await blendWindow(BLEND, narrow);
          const result = topographicPath(BLEND, narrow, z, a, b, params);
          if (result) return withSource(result, BLEND, reasons);
          reasons.push('blendGap');
        } catch { reasons.push('blendUnavailable'); }
      } else reasons.push(marsDistance(a, b) > MAX_BLEND_DISTANCE_M ? 'blendDistance' : 'blendExtent');
      const grid = await molaModel();
      const window = marsDistance(a, b) < 1000000 ? terrainWindow(grid, a, b) : null;
      const result = await solve(grid, window, a, b);
      if (result) return withSource(result, grid, reasons);
      reasons.push(window ? 'molaGap' : 'referenceExtent');
      const coords = referenceArc(a, b);
      const samples = await grid.readSamples(coords.map(([lon, lat]) =>
        [Math.max(0, Math.min(grid.height - 1, Math.floor((90 - lat) / grid.dy))),
          Math.floor((wrapMarsLongitude(lon) + 180) / grid.dx)]));
      return withSource({ ...summarizeTerrain(coords.map(([lon, lat], i) => [lon, lat, samples[i]])),
        method: 'reference' }, grid, reasons);
    },
  };
}
