// Flat geographic companion for global exploration when WebGL is unavailable or 2D is preferred.
import { globalCtxLayer, globalTerrainLayer, trackCenterTile } from './mars-trek-layers.js';

export function createDustFlatMap(container) {
  const L = window.L;
  const bounds = [[-90, -180], [90, 180]];
  const map = L.map(container, {
    crs: L.CRS.EPSG4326, minZoom: -1, maxZoom: 16, zoomSnap: 0.5,
    zoomControl: false, attributionControl: false, worldCopyJump: true,
  });
  const fit = () => { map.invalidateSize(); map.fitBounds(bounds, { animate: false }); };
  fit();
  const canvas = document.createElement('canvas');
  const images = [-360, 0, 360].map((offset) =>
    L.imageOverlay('assets/globe/viking-mdim21-2048.jpg', [[-90, -180 + offset], [90, 180 + offset]], { interactive: false }).addTo(map));
  const surveyMarks = L.layerGroup().addTo(map);
  map.createPane('chosen').style.zIndex = 450;
  const chosen = L.layerGroup().addTo(map);
  map.createPane('globalCtx').style.zIndex = 410;
  const detail = globalCtxLayer(L, 'globalCtx');
  const centerPitch = trackCenterTile(detail, 512, 13, () => map.fire('detailchange'));
  const terrain = Object.fromEntries(['mola', 'slope'].map(key => {
    const layer = globalTerrainLayer(L, 'globalCtx', key === 'mola' ? 'relief' : key);
    return [key, { layer, read: trackCenterTile(layer, 512, 8, () => map.fire('detailchange')) }];
  }));
  const setImage = (url) => images.forEach((image) => image.setUrl(url));
  return {
    setImage,
    setDetailLayer(key) {
      for (const [k, layer] of [['viking', detail], ['mola', terrain.mola.layer], ['slope', terrain.slope.layer]]) {
        if (key === k) layer.addTo(map); else layer.remove();
      }
    },
    metrics() {
      const pitch = terrain.mola.read(map) ?? terrain.slope.read(map);
      return { zoom: map.getZoom(), screenM: 59274.7 * 180 / (256 * 2 ** map.getZoom()),
        ctxPitch: centerPitch(map), demPitch: pitch && Math.max(pitch, 200) };
    },
    setPixels(rgba, width, height) {
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
      setImage(canvas.toDataURL('image/png'));
    },
    setSites(sites, onChoose) {
      surveyMarks.clearLayers();
      for (const { center, name, key } of sites) {
        const icon = L.divIcon({ className: 'g-flat-site-symbol', iconSize: [20, 20], iconAnchor: [10, 10] });
        L.marker([center.lat, center.lon], { icon, title: name, alt: name, bubblingMouseEvents: false })
          .on('click', () => onChoose(key)).bindTooltip(name, { direction: 'top' }).addTo(surveyMarks);
      }
    },
    showSelection(point) {
      chosen.clearLayers();
      if (point) L.circleMarker([point.lat, point.lon], { pane: 'chosen', radius: 9, color: '#fff1ca', weight: 2,
        fillOpacity: 0, interactive: false }).addTo(chosen);
    },
    zoom(multiplier) { map.setZoom(map.getZoom() + (multiplier < 1 ? 1 : -1), { animate: false }); },
    focus(point) { map.setView([point.lat, point.lon], 3, { animate: false }); },
    center() { const { lat, lng } = map.getCenter(); return { lat, lon: lng }; },
    onSelect(fn) { map.on('click', ({ latlng }) => fn({ lat: latlng.lat, lon: latlng.lng })); },
    onMove(fn) { map.on('moveend detailchange', fn); },
    reset: fit,
    invalidate() { map.invalidateSize(); },
  };
}
