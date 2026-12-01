export const DEM_TILES = 'https://astro.arcgis.com/arcgis/rest/services/OnMars/MDEM200M/ImageServer/tile';
let worker, sequence = 0;
const jobs = new Map();

function decoder() {
  if (worker) return worker;
  worker = new Worker(new URL('./terrain-tile-worker.js', import.meta.url));
  worker.onmessage = ({ data }) => {
    const job = jobs.get(data.id);
    jobs.delete(data.id);
    if (!job) { data.bitmap?.close(); return; }
    if (data.error) job.reject(new Error(data.error));
    else job.resolve(data);
  };
  worker.onerror = () => {
    for (const job of jobs.values()) job.reject(new Error('Terrain decoder unavailable'));
    jobs.clear();
    worker.terminate();
    worker = null;
  };
  return worker;
}

export async function terrainTile(level, x, row, layer, signal) {
  const r = await fetch(DEM_TILES + '/' + level + '/' + row + '/' + x, { signal });
  if (!r.ok) throw Error('Terrain tile unavailable');
  const bytes = await r.arrayBuffer();
  signal.throwIfAborted();
  const active = decoder(), id = ++sequence;
  return new Promise((resolve, reject) => {
    const abort = () => { jobs.delete(id); reject(signal.reason); };
    signal.addEventListener('abort', abort, { once: true });
    const finish = callback => result => { signal.removeEventListener('abort', abort); callback(result); };
    jobs.set(id, { resolve: finish(resolve), reject: finish(reject) });
    active.postMessage({ id, level, row, layer, bytes }, [bytes]);
  });
}
