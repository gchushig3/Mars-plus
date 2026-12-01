// AI-assisted (Claude). Reviewed by the MARS+ team.
// NASA/JPL Mars Trek WMTS tiles (geographic tiling: level z has 2^(z+1) x 2^z tiles of 256 px).
// CORS verified on 14-Nov-2026, so the same tiles work from GitHub Pages / Netlify.

import { terrainTile } from '../globe/terrain-tiles.js';
import { CTX_SOURCE, CTX_TILES, DEGREE_M } from '../globe/ctx-detail.js';

// The CTX cache uses 512px tiles, with two tiles around the equator at its level 0.
// EPSG4326 in Leaflet uses 256px tiles, so its zoom 1 corresponds to cache level 0.
export function globalCtxLayer(L, pane) {
  return L.tileLayer(CTX_TILES + '/{z}/{y}/{x}', { pane, tileSize: 512, zoomOffset: -1,
    minZoom: 4, maxNativeZoom: 13, maxZoom: 20, bounds: [[-88, -180], [88, 180]],
    attribution: '<a href="' + CTX_SOURCE + '" target="_blank" rel="noopener">CTX · NASA/JPL/MSSS/Caltech · Esri</a>' });
}

export function globalTerrainLayer(L, pane, kind) {
  const pending = new WeakMap();
  const layer = L.gridLayer({ pane, tileSize: 512, minZoom: 4, maxNativeZoom: 8, maxZoom: 20,
    bounds: [[-88, -180], [88, 180]], attribution: '<a href="https://astro.arcgis.com/arcgis/rest/services/OnMars/MDEM200M/ImageServer" target="_blank" rel="noopener">MOLA/HRSC · USGS/NASA/ESA · Esri</a>' });
  layer.createTile = (coords, done) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    const controller = new AbortController();
    pending.set(canvas, controller);
    terrainTile(coords.z - 1, coords.x, coords.y, kind, AbortSignal.any([controller.signal, AbortSignal.timeout(18000)]))
      .then(({ bitmap }) => {
        if (!controller.signal.aborted) { canvas.getContext('2d').drawImage(bitmap, 0, 0); done(null, canvas); }
        bitmap.close();
      }).catch(error => { if (!controller.signal.aborted) done(error, canvas); });
    return canvas;
  };
  layer.on('tileunload', ({ tile }) => pending.get(tile)?.abort());
  return layer;
}

// Use the loaded centre tile, since reaching a zoom level alone says nothing about availability.
export function trackCenterTile(layer, size, maxZoom, onChange) {
  const visible = new Map();
  function key(x, y, z) {
    const cols = 2 ** (z + 1) * 256 / size;
    return [((x % cols) + cols) % cols, y, z].join('/');
  }
  const eventKey = ({ coords: { x, y, z } }) => key(x, y, z);
  layer.on('tileload', (e) => {
    visible.set(eventKey(e), e.tile);
    onChange?.();
  });
  layer.on('tileunload', (e) => {
    if (visible.get(eventKey(e)) === e.tile) visible.delete(eventKey(e));
  });
  return (map) => {
    if (!map.hasLayer(layer)) return null;
    const z = Math.min(maxZoom, Math.round(map.getZoom()));
    const p = map.project(map.getCenter(), z);
    const element = visible.get(key(Math.floor(p.x / size), Math.floor(p.y / size), z));
    return element ? DEGREE_M * 180 / (256 * 2 ** z) : null;
  };
}

export const TREK_ATTRIBUTION = 'Imagery: NASA/JPL-Caltech/University of Arizona via <a href="https://trek.nasa.gov/mars/" target="_blank" rel="noopener">Mars Trek</a>';

export function trekTileUrl(layerId) {
  return `https://trek.nasa.gov/tiles/Mars/EQ/${layerId}/1.0.0/default/default028mm/{z}/{y}/{x}.png`;
}

export const TREK_MAX_NATIVE_ZOOM = { hirise: 17, ctx: 13, themisNight: 9 };
