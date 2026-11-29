// AI-assisted (Claude). Reviewed by the MARS+ team.
// Terrain grid decoded from terrain-2m.bin (band layout described in terrain-2m.json).
// Pure domain code: no DOM, no fetch.

/**
 * @typedef {{name:string,type:'uint8'|'uint16',offset:number,scale:number,add:number,unit:string}} Band
 * @typedef {{rows:number,cols:number,resM:number,originXM:number,originYM:number,marsRadiusM:number,nodata:number,
 *            bounds:{west:number,south:number,east:number,north:number},bands:Band[]}} TerrainMeta
 */

const DEG = 180 / Math.PI;
const BAND_NAMES = ['z', 'slope', 'rough', 'duneLarge', 'duneSmall', 'rock'];

export class TerrainGrid {
  /** @param {TerrainMeta} meta @param {ArrayBuffer} buffer */
  constructor(meta, buffer) {
    const n = meta.rows * meta.cols;
    if (!Number.isSafeInteger(meta.rows) || meta.rows < 1 ||
        !Number.isSafeInteger(meta.cols) || meta.cols < 1 ||
        !Number.isSafeInteger(n) || buffer.byteLength !== n * 7 ||
        !Number.isFinite(meta.resM) || meta.resM <= 0 ||
        !Number.isFinite(meta.marsRadiusM) || meta.marsRadiusM <= 0 ||
        !Number.isFinite(meta.originXM) || !Number.isFinite(meta.originYM) ||
        !Number.isInteger(meta.nodata) || meta.nodata < 0 || meta.nodata > 65535 ||
        !Array.isArray(meta.bands) || meta.bands.length !== BAND_NAMES.length) {
      throw new Error('Invalid terrain grid layout or byte length');
    }
    for (const [i, name] of BAND_NAMES.entries()) {
      const b = meta.bands.find((item) => item?.name === name);
      if (!b || b.type !== (i === 0 ? 'uint16' : 'uint8') || b.offset !== (i > 0 ? (i + 1) * n : 0) ||
          !Number.isFinite(b.add) || !Number.isFinite(b.scale) || b.scale <= 0) {
        throw new Error(`Invalid terrain band: ${name}`);
      }
    }
    this.rows = meta.rows;
    this.cols = meta.cols;
    this.res = meta.resM;
    this.x0 = meta.originXM;
    this.y0 = meta.originYM;
    this.radius = meta.marsRadiusM;
    this.bounds = meta.bounds;
    this.size = this.rows * this.cols;
    this.cosLat = Math.cos((this.y0 - (this.rows * this.res) / 2) / this.radius);

    const bytes = new Uint8Array(buffer);
    const band = (name) => {
      const b = meta.bands.find((x) => x.name === name);
      if (!b) throw new Error(`terrain band missing: ${name}`);
      return b;
    };

    const zb = band('z');
    this.z = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const raw = bytes[zb.offset + 2 * i] | (bytes[zb.offset + 2 * i + 1] << 8);
      this.z[i] = raw === meta.nodata ? NaN : zb.add + raw * zb.scale;
    }
    const decode8 = (name) => {
      const b = band(name);
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = b.add + bytes[b.offset + i] * b.scale;
      return out;
    };
    this.slope = decode8('slope');
    this.rough = decode8('rough');
    this.duneLarge = decode8('duneLarge');
    this.duneSmall = decode8('duneSmall');
    this.rock = decode8('rock');
  }

  lonOfCol(c) { return ((this.x0 + (c + 0.5) * this.res) / this.radius) * DEG; }
  latOfRow(r) { return ((this.y0 - (r + 0.5) * this.res) / this.radius) * DEG; }
  colOfLon(lon) { return Math.floor(((lon / DEG) * this.radius - this.x0) / this.res); }
  rowOfLat(lat) { return Math.floor((this.y0 - (lat / DEG) * this.radius) / this.res); }

  /** Split a chord at raster boundaries, with its cell and fractional range on each side. */
  traceSegment(from, to) {
    if (![...from.slice(0, 2), ...to.slice(0, 2)].every(Number.isFinite)) return [];
    const cellXY = ([lon, lat]) => [((lon / DEG) * this.radius - this.x0) / this.res, (this.y0 - (lat / DEG) * this.radius) / this.res];
    // Web export rounds cell centres to seven decimal places (~6 mm on Mars).
    // Recover the centres when they are within that rounding tolerance.
    const centre = (value) => {
      const middle = Math.floor(value) + 0.5;
      return Math.abs(value - middle) * this.res <= 0.006 ? middle : value;
    };
    const first = cellXY(from).map(centre), last = cellXY(to).map(centre);
    const cuts = [0, 1];
    for (const [axis, size] of [this.cols, this.rows].entries()) {
      const low = Math.min(first[axis], last[axis]), high = Math.max(first[axis], last[axis]);
      for (let n = Math.max(1, Math.floor(low) + 1); n < Math.min(high, size); n++) {
        cuts.push((n - first[axis]) / (last[axis] - first[axis]));
      }
    }
    cuts.sort((x, y) => x - y);
    const spans = [];
    const cellAt = (f) => {
      const [c, r] = first.map((v, i) => Math.floor(v + f * (last[i] - v)));
      return r < 1 || c < 1 || r >= this.rows - 1 || c >= this.cols - 1 ? -1 : r * this.cols + c;
    };
    for (let i = 0; i + 1 < cuts.length; i++) {
      const start = cuts[i], end = cuts[i + 1];
      if (end - start < 1e-9) continue;
      spans.push({ start, end, cell: cellAt((start + end) / 2) });
    }
    return spans;
  }

  /** Cell index for a lon/lat, or -1 if it falls outside the usable grid (1-cell border excluded). */
  cellOf(lon, lat) {
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return -1;
    const r = this.rowOfLat(lat), c = this.colOfLon(lon);
    if (r < 1 || c < 1 || r >= this.rows - 1 || c >= this.cols - 1) return -1;
    return r * this.cols + c;
  }

  /** @returns {[number, number, number]} [lon, lat, z] of a cell centre */
  coordOf(cell) {
    const r = Math.floor(cell / this.cols), c = cell % this.cols;
    return [this.lonOfCol(c), this.latOfRow(r), this.z[cell]];
  }
}
