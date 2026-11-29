// Exploratory terrain indicators for this project. Footprint widths are grid windows, not engineering requirements.
export const SITE_SCREEN = Object.freeze({
  landing: { size: 20, stride: 20, minShare: 0.95, maxSlope: 8, maxRoughM: 0.30 },
  shelter: { size: 6, stride: 12, minShare: 1, maxSlope: 5, maxRoughM: 0.20 },
});

export function screenSiteFootprints(model) {
  const { grid, blocked } = model;
  const { rows, cols, z, slope, rough, duneLarge, res, cosLat } = grid;
  return Object.fromEntries(Object.entries(SITE_SCREEN).map(([kind, rule]) => {
    const footprints = [];
    const { size, stride, minShare, maxSlope, maxRoughM } = rule;
    const passes = (v) => !blocked[v] && slope[v] <= maxSlope && rough[v] <= maxRoughM && duneLarge[v] <= 0.1;
    for (let r = 1; r + size < rows; r += stride) {
      for (let c = 1; c + size < cols; c += stride) {
        let good = 0, covered = 0, totalZ = 0, slopeSum = 0, duneSum = 0;
        for (let i = r; i < r + size; i++) {
          for (let j = c; j < c + size; j++) {
            const v = i * cols + j;
            if (![z[v], slope[v], rough[v], duneLarge[v]].every(Number.isFinite)) continue;
            covered++;
            totalZ += z[v];
            slopeSum += slope[v];
            duneSum += duneLarge[v];
            if (passes(v)) good++;
          }
        }
        const count = size ** 2;
        const middle = (r + Math.floor(size / 2)) * cols + c + Math.floor(size / 2);
        if (covered !== count || !passes(middle) || good < minShare * count) continue;
        const north = grid.latOfRow(r - 0.5), south = grid.latOfRow(r + size - 0.5);
        const west = grid.lonOfCol(c - 0.5), east = grid.lonOfCol(c + size - 0.5);
        const [lon, lat] = grid.coordOf(middle);
        footprints.push({ bounds: [[south, west], [north, east]], point: { lon, lat },
          areaM2: count * res ** 2 * cosLat, passShare: good / count, elevationM: totalZ / count,
          meanSlopeDeg: slopeSum / count, duneShare: duneSum / count });
      }
    }
    return [kind, { limit: rule, footprints }];
  }));
}
