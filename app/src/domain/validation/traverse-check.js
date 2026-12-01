// AI-assisted (Claude; changes with Cursor, used by Henry). Reviewed by the MARS+ team.
// Compare the mask with an approximate rover corridor, from straight chords between waypoints.

import { workspaceLimits } from '../terrain/workspace.js';

const MARS_R = 3396190;
const DEG = Math.PI / 180;

/**
 * @param {ReturnType<import('../terrain/cost.js').buildCostModel>} model
 * @param {number[][]} coords [lon, lat] of the rover traverse
 */
export function checkTraverse(model, coords) {
  const { grid, blocked, params } = model;
  const cells = new Set();
  let lengthInsideM = 0;
  for (let i = 1; i < coords.length; i++) {
    const [lo1, la1] = coords[i - 1], [lo2, la2] = coords[i];
    const dx = (lo2 - lo1) * DEG * Math.cos(((la1 + la2) / 2) * DEG) * MARS_R, dy = (la2 - la1) * DEG * MARS_R;
    const len = Math.hypot(dx, dy);
    if (len === 0) continue;
    for (const { cell, start, end } of grid.traceSegment(coords[i - 1], coords[i])) {
      if (cell < 0) continue;
      cells.add(cell);
      lengthInsideM += len * (end - start);
    }
  }
  let blockedCells = 0, rockBlocked = 0, slopeBlocked = 0, largeDuneCells = 0;
  const duneLimit = workspaceLimits(params).maxLargeDuneFraction;
  for (const c of cells) {
    if (blocked[c]) blockedCells++;
    if (grid.rock[c] > params.terrain.rockBlockFraction) rockBlocked++;
    if (grid.slope[c] > params.terrain.slopeBlockDeg) slopeBlocked++;
    if (grid.duneLarge[c] > duneLimit) largeDuneCells++;
  }
  let areaBlocked = 0;
  for (let i = 0; i < grid.size; i++) if (blocked[i]) areaBlocked++;
  return {
    cellsInside: cells.size, lengthInsideM, blockedCells, rockBlocked, slopeBlocked, largeDuneCells,
    blockedShare: cells.size ? blockedCells / cells.size : null, areaBlockedShare: areaBlocked / grid.size,
  };
}
