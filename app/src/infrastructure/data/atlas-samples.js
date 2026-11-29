import { verifySiteAsset } from './static-site-repository.js';

/** Read the registered overview grid. Elevation values refer to the source DTM's vertical reference. */
export async function readAtlasSamples(entry, base = 'data/atlas/') {
  const { samples } = entry;
  const response = await fetch(base + samples.file);
  if (!response.ok) throw new Error('Atlas samples: HTTP ' + response.status);
  const gzip = await response.arrayBuffer();
  await verifySiteAsset(samples, gzip);
  const data = await new Response(new Blob([gzip]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const n = samples.width * samples.height;
  if (data.byteLength !== 4 * n) throw new Error('Invalid atlas grid size');
  return new DataView(data);
}

export function atlasValueAt(entry, data, { lon, lat }) {
  const [[south, west], [north, east]] = entry.bounds;
  const { width, height, elevationBaseM } = entry.samples;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat <= south || lat > north || lon < west || lon >= east) return null;
  const row = Math.min(height - 1, Math.floor((north - lat) / (north - south) * height));
  const col = Math.min(width - 1, Math.floor((lon - west) / (east - west) * width));
  const i = row * width + col, n = width * height;
  const z = data.getUint16(i * 2, true);
  if (z === 65535) return null;
  const slope = data.getUint8(n * 2 + i);
  const index = data.getUint8(n * 3 + i);
  return { elevationM: elevationBaseM + z / 10, slopeDeg: slope === 255 ? null : slope / 2,
    unit: entry.geologyUnits.find((u) => u.index === index) ?? null };
}
