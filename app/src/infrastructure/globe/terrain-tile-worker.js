// Read the 513×513 shared vertices of a 512×512 geographic elevation tile off the UI thread.
importScripts('../../../assets/vendor/lerc/LercDecode.js');

const elevationStops = [[-8200,51,64,92],[-4000,82,122,142],[0,172,194,161],[4000,215,187,130],
  [8000,184,117,80],[12000,161,81,65],[17000,218,155,121],[21200,255,240,220]];
const slopeColors = [[121,213,161],[239,200,100],[242,150,84],[177,73,65]];
function makeRamp(stops) {
 const ramp = new Uint8ClampedArray(30001 * 3);
 for (let j = 0; j <= 30000; j++) {
  const value = j - 8500;
  let k = 1;
  while (k < stops.length - 1 && stops[k][0] < value) k++;
  const a = stops[k - 1], b = stops[k];
  const f = Math.max(0, Math.min(1, (value - a[0]) / (b[0] - a[0])));
  for (let c = 0; c < 3; c++) ramp[3*j+c] = a[c+1] + f * (b[c+1] - a[c+1]);
 }
 return ramp;
}
const reliefRamp = makeRamp([[-8000,29,49,76],[-1400,39,120,131],[1000,107,148,129],
  [6400,175,138,88],[13900,214,162,108],[22000,255,233,204]]);
const globeRamp = makeRamp(elevationStops);

self.onmessage = ({ data: { id, bytes, level, row, layer } }) => {
  try {
    const { width, height, pixels, mask } = self.Lerc.decode(bytes);
    if (width !== 513 || height !== 513) throw Error('Unexpected terrain grid');
    const ramp = layer === 'relief' ? reliefRamp : globeRamp;
    const values = pixels[0], cells = 512;
    const rgba = new Uint8ClampedArray(cells * cells * 4);
    const altitude = new Int16Array(cells * cells).fill(-32768);
    const degrees = 180 / (2 ** level * cells);
    const dy = 3396190 * Math.PI / 180 * degrees;
    for (let y = 0; y < cells; y++) {
      const lat = 90 - (row * cells + y + .5) * degrees;
      const dx = dy * Math.cos(lat * Math.PI / 180);
      for (let x = 0; x < cells; x++) {
        const n = y * width + x, i = y * cells + x;
        if (mask && !(mask[n] && mask[n+1] && mask[n+width] && mask[n+width+1])) continue;
        const a = values[n], b = values[n+1], c = values[n+width], d = values[n+width+1];
        const z = Math.round((a + b + c + d) / 4);
        if (!Number.isFinite(z) || z < -12000 || z > 24000) continue;
        altitude[i] = z;
        const east = (b + d - a - c) / (2 * dx), north = (a + b - c - d) / (2 * dy);
        const slope = Math.atan(Math.hypot(east, north)) * 180 / Math.PI;
        if (layer === 'slope') {
          const color = slopeColors[slope < 5 ? 0 : slope < 10 ? 1 : slope < 20 ? 2 : 3];
          rgba.set(color, 4 * i);
        } else {
          const k = 3 * Math.min(30000, Math.max(0, z + 8500));
          const light = Math.min(1.12, Math.max(.65, .99 + (east - north) * .6));
          for (let channel = 0; channel < 3; channel++) rgba[4*i+channel] = ramp[k+channel] * light;
        }
        rgba[4*i+3] = 255;
      }
    }
    const canvas = new OffscreenCanvas(cells, cells);
    canvas.getContext('2d').putImageData(new ImageData(rgba, cells, cells), 0, 0);
    const bitmap = canvas.transferToImageBitmap();
    self.postMessage({ id, bitmap, altitude }, [bitmap, altitude.buffer]);
  } catch (error) { self.postMessage({ id, error: String(error) }); }
};
