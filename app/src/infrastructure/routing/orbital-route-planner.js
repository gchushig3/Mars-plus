import { readAtlasSamples } from '../data/atlas-samples.js';
import { verifySiteAsset } from '../data/static-site-repository.js';
import { inBounds, referenceArc, summarizeTerrain, terrainWindow, topographicPath, wrapMarsLongitude } from '../../domain/routing/mars-route.js';

const BLEND = Object.freeze({
  id: 'blend', width: 106694, height: 53347, west: -180, north: 90,
  dx: 360 / 106694, dy: 180 / 53347, wrap: true, overviewM: [200, 200],
  dataOffset: 854272, rowBytes: 213388, nodata: -32768,
  source: 'https://astrogeology.usgs.gov/search/map/Mars/Topography/HRSC_MOLA_Blend/Mars_HRSC_MOLA_BlendShade_Global_200mp_v2',
  url: 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Mars/HRSC_MOLA_Blend/Mars_HRSC_MOLA_BlendDEM_Global_200mp_v2.tif',
});

const mod = (x, n) => (x % n + n) % n;
const inspectable = (grid, r, c) => r >= 0 && r < grid.height && (grid.wrap || (c >= 0 && c < grid.width));

async function gunzip(bytes) {
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

export async function readBlendStrip(grid, row, column, count, fetchRange = fetch, signal = AbortSignal.timeout(6000)) {
  const start = grid.dataOffset + row * grid.rowBytes + column * 2;
  const bytes = count * 2;
  const response = await fetchRange(grid.url, {
    headers: { Range: 'bytes=' + start + '-' + (start + bytes - 1) },
    signal,
  });
  if (response.status !== 206) throw new Error('USGS raster did not return a partial response');
  const block = await response.arrayBuffer();
  if (block.byteLength !== bytes) throw new Error('USGS raster strip has an unexpected byte length');
  return new Int16Array(block);
}

async function blendWindow(grid, win) {
  const work = [];
  const z = new Float32Array(win.rows * win.cols).fill(NaN);
  for (let j = 0; j < win.rows; j++) {
    const row = win.r0 + j;
    if (row < 0 || row >= grid.height) continue;
    for (let c = 0; c < win.cols;) {
      const col = mod(win.c0 + c, grid.width);
      const count = Math.min(win.cols - c, grid.width - col);
      work.push({ row, col, count, offset: j * win.cols + c });
      c += count;
    }
  }
  const signal = AbortSignal.timeout(7000);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(10, work.length) }, async () => {
    for (; cursor < work.length;) {
      const { row, col, count, offset } = work[cursor++];
      const block = await readBlendStrip(grid, row, col, count, fetch, signal);
      block.forEach((value, i) => { if (value !== grid.nodata) z[offset + i] = value; });
    }
  }));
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

  function withSource(result, grid) {
    return { ...result, sourceId: grid.id, source: grid.source, overviewM: grid.overviewM };
  }

  const matchRegion = (p, q = p) => Object.entries(regions).find(([, e]) => inBounds(p, e.bounds) && inBounds(q, e.bounds));

  return {
    async plan(a, b) {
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
            if (result) return withSource(result, grid);
          } catch { /* Continue with coarser terrain if regional samples are unavailable. */ }
        }
      }
      const narrow = terrainWindow(BLEND, a, b, 18000);
      // One short HTTP range per row. Bound remote calls, and retain the bundled global data if they fail.
      if (narrow && narrow.rows <= 45) {
        try {
          const z = await blendWindow(BLEND, narrow);
          const result = topographicPath(BLEND, narrow, z, a, b, params);
          if (result) return withSource(result, BLEND);
        } catch { /* Continue with the packaged MOLA raster. */ }
      }
      const grid = await molaModel();
      if (Math.max(Math.abs(a.lat - b.lat), Math.abs(wrapMarsLongitude(a.lon - b.lon))) < 18) {
        const result = await solve(grid, terrainWindow(grid, a, b), a, b);
        if (result) return withSource(result, grid);
      }
      const coords = referenceArc(a, b);
      const samples = await grid.readSamples(coords.map(([lon, lat]) =>
        [Math.max(0, Math.min(grid.height - 1, Math.floor((90 - lat) / grid.dy))),
          Math.floor((wrapMarsLongitude(lon) + 180) / grid.dx)]));
      return withSource({ ...summarizeTerrain(coords.map(([lon, lat], i) => [lon, lat, samples[i]])),
        method: 'reference' }, grid);
    },
  };
}
