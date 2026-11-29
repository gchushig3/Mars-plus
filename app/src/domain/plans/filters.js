// AI-assisted (Claude; changes with Cursor, used by Henry). Reviewed by the MARS+ team.
// Filters of the plan chain, including an optional return requirement. Each returns null (pass) or {code, values} (fail).
// They run in order and never compensate for each other.

import { legsOfPlan, stopOfTask, taskMinutes } from './tasks.js';
import { checkWeatherWindow, localHoursForMinutes } from '../weather/window.js';
import { evaDoseUGy, minutesOutside } from '../radiation/dose.js';
import { workspaceRejects } from '../terrain/workspace.js';

const nonnegative = (value) => Number.isFinite(value) && value >= 0;
const missing = (code, values = {}) => ({ status: 'insufficient', code, values });

/** 1 · Terrain: every leg has a safe route. Adds travel minutes to ctx. */
export function terrainFilter(ctx) {
  const { params, plan, legs, options } = ctx;
  if (ctx.terrainAvailable === false) return missing('noTerrainData');
  let travel = 0;
  for (const id of legsOfPlan(params, plan)) {
    const leg = legs[id];
    if (!leg || !Number.isFinite(leg.timeMin)) return { code: 'noRoute', values: { leg: id } };
    if (leg.timeMin < 0) return missing('noTerrainData');
    travel += leg.timeMin * options.paceFactor;
  }
  ctx.travelMin = travel;
  return null;
}

/** 2 · Science: each task's stop has a safe workspace. Adds work minutes to ctx. */
export function scienceFilter(ctx) {
  const { params, plan, stops } = ctx;
  let work = 0;
  for (const task of plan.tasks) {
    const stop = stops[stopOfTask(params, task)];
    if (!stop || !stop.ok || workspaceRejects(stop.criteria, params)) return { code: 'noWorkspace', values: { task } };
    const taskTime = taskMinutes(params, task);
    if (!nonnegative(taskTime)) return missing('invalidPlanTime');
    work += taskTime;
  }
  ctx.workMin = work;
  return null;
}

/** 3 · Time: airlock + travel + work + reserve within the EVA limit. */
export function timeFilter(ctx) {
  const o = ctx.options;
  if (![ctx.travelMin, ctx.workMin, o.airlockMin, o.reserveMin, o.limitMin].every(nonnegative) ||
      !Number.isFinite(o.paceFactor) || o.paceFactor <= 0 ||
      !Number.isFinite(ctx.departure) || ctx.departure < 0 || ctx.departure >= 24) return missing('invalidPlanTime');
  ctx.nominalMin = o.airlockMin + ctx.travelMin + ctx.workMin;
  ctx.totalMin = ctx.nominalMin + o.reserveMin;
  if (!Number.isFinite(ctx.totalMin)) return missing('invalidPlanTime');
  if (ctx.totalMin > o.limitMin) return { code: 'overLimit', values: { overMin: Math.ceil(ctx.totalMin - o.limitMin), limitMin: o.limitMin } };
  return null;
}

/** 4 · Weather: dust-storm alert, then every hour of the budgeted window within the thresholds.
 *  The window is the whole EVA clock (airlock + travel + work + reserve): the reserve may
 *  still be spent outside, so a contingency return must not fall in a failing hour.
 *  Dose uses a shorter interval; see radiationFilter. */
export function weatherFilter(ctx) {
  const o = ctx.options;
  if (o.dustStormAlert) {
    const values = Number.isFinite(o.dustTau) ? { tau: o.dustTau, threshold: o.dustThreshold } : {};
    return { code: 'dustStorm', values };
  }
  if (o.dustDataMissing) return missing('noDustData');
  if (!Number.isFinite(o.minGroundTempC) || !nonnegative(o.maxMeanWindMs)) return missing('noWeatherLimits');
  return checkWeatherWindow(ctx.weather, o.weatherScenario, ctx.departure, localHoursForMinutes(ctx.totalMin) * 60, o);
}

/** 5 · Radiation: solar particle event alert, then dose = rate x time on the surface.
 *  Surface time is walking + tasks. Airlock is inside the habitat; the reserve is unused
 *  on a nominal EVA. Neither is exposure at the unshielded RAD rate. */
export function radiationFilter(ctx) {
  const o = ctx.options;
  if (o.solarEventAlert) return { code: 'solarEvent', values: {} };
  const rate = ctx.radiation?.backgroundUGyH;
  if (o.radiationDataMissing || !nonnegative(rate) || !nonnegative(o.maxDoseUGy)) return missing('noRadiationData');
  ctx.outsideMin = minutesOutside(ctx.travelMin, ctx.workMin);
  ctx.doseUGy = evaDoseUGy(rate, ctx.outsideMin);
  if (!Number.isFinite(ctx.doseUGy)) return missing('noRadiationData');
  if (ctx.doseUGy > o.maxDoseUGy) return { code: 'doseOverLimit', values: { doseUGy: ctx.doseUGy, limitUGy: o.maxDoseUGy } };
  return null;
}

/** 6 · Require a demonstrable way home within the chosen time, or report it as advice. */
export function returnFilter(ctx) {
  const { returnPolicy, returnLimitMin, paceFactor } = ctx.options;
  const policy = returnPolicy === 'dust' ? 'dust' : 'fast';
  const summary = ctx.returnMargins?.[ctx.plan.id]?.[policy];
  const timeMin = summary?.worst ? summary.worst.timeMin * paceFactor : null;
  const values = { timeMin, limit: returnLimitMin };
  const incomplete = !summary || summary.incomplete || timeMin === null;
  const unreachable = Boolean(summary?.unreachable);
  const overLimit = timeMin !== null && timeMin > returnLimitMin;
  ctx.returnMargin = { ...values, policy, incomplete, unreachable, overLimit };
  if (returnPolicy !== 'fast' && returnPolicy !== 'dust') return null;
  if (unreachable) return { code: 'returnUnreachable', values };
  if (incomplete || !Number.isFinite(returnLimitMin) || returnLimitMin <= 0) return missing('returnUnknown', values);
  return overLimit ? { code: 'returnOverLimit', values } : null;
}

export const FILTER_CHAIN = [terrainFilter, scienceFilter, timeFilter, weatherFilter, radiationFilter, returnFilter];
