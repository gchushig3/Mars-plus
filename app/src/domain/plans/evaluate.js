// AI-assisted (Claude; changes with Cursor, used by Henry). Reviewed by the MARS+ team.
// Runs every candidate (plan x departure hour) through the filter chain and ranks the viable ones.

import { planCatalog } from './tasks.js';
import { FILTER_CHAIN } from './filters.js';
import { localHoursForMinutes } from '../weather/window.js';
import { minutesOutside, shareOfSol } from '../radiation/dose.js';

/**
 * @typedef {{limitMin:number, reserveMin:number, airlockMin:number, paceFactor:number,
 *            weatherScenario:'typical'|'worst'|'storm', dustStormAlert:boolean, solarEventAlert:boolean,
 *            minGroundTempC:number, maxMeanWindMs:number, maxDoseUGy:number, departureHours:number[], returnPolicy:'advisory'|'fast'|'dust',
 *            returnLimitMin:number}} PlanOptions
 * @typedef {{planId:string, departure:number, status:'viable'|'rejected'|'insufficient', filter:number|null,
 *            reason:{code:string,values:object}|null, travelMin?:number, workMin?:number, totalMin?:number,
 *            outsideMin?:number, nominalMin?:number, returnHour?:number, budgetEndHour?:number, doseUGy?:number}} PlanResult
 */

/** Default options built from model parameters. */
export function defaultPlanOptions(params) {
  return {
    limitMin: params.eva.limitMin,
    reserveMin: params.eva.reserveMin,
    airlockMin: params.eva.airlockMin,
    paceFactor: params.pace.normal,
    weatherScenario: 'typical',
    dustStormAlert: false,
    dustAlertOverride: null,
    dustSol: null,
    radiationDay: null,
    solarEventAlert: false,
    minGroundTempC: params.weather.minGroundTempC,
    maxMeanWindMs: params.weather.maxMeanWindMs,
    maxDoseUGy: params.radiation.maxDoseUGyPerEva,
    departureHours: params.eva.departureHours,
    returnPolicy: 'advisory',
    returnLimitMin: params.contingency?.maxMinutesFromHabitat ?? 45,
  };
}

/** @returns {PlanResult} */
export function evaluateCandidate(input, plan, departure, options) {
  const ctx = { ...input, plan, departure, options, travelMin: 0, workMin: 0, totalMin: 0, doseUGy: 0 };
  for (let i = 0; i < FILTER_CHAIN.length; i++) {
    const fail = FILTER_CHAIN[i](ctx);
    if (fail) return finalize(ctx, fail.status ?? 'rejected', i + 1, { code: fail.code, values: fail.values });
  }
  return finalize(ctx, 'viable', null, null);
}

function finalize(ctx, status, filter, reason) {
  const r = { planId: ctx.plan.id, departure: ctx.departure, status, filter, reason };
  if (ctx.totalMin > 0) {
    r.travelMin = ctx.travelMin; r.workMin = ctx.workMin; r.totalMin = ctx.totalMin;
    r.outsideMin = minutesOutside(ctx.travelMin, ctx.workMin);
    r.outsideShareOfSol = shareOfSol(r.outsideMin);
    r.nominalMin = ctx.nominalMin;
    r.airlockMin = ctx.options.airlockMin;
    r.reserveMin = ctx.options.reserveMin;
    r.returnHour = ctx.departure + localHoursForMinutes(ctx.nominalMin);
    r.budgetEndHour = ctx.departure + localHoursForMinutes(ctx.totalMin);
  }
  if (ctx.returnMargin) r.returnMargin = ctx.returnMargin;
  if (status === 'viable') r.doseUGy = ctx.doseUGy;
  return r;
}

/**
 * @param {{params:object, legs:Record<string,{timeMin:number}>, stops:object, weather:object, radiation:object}} input
 * @param {PlanOptions} options
 */
export function evaluatePlans(input, options) {
  const plans = planCatalog(input.params);
  const value = Object.fromEntries(plans.map((p) => [p.id, p.scienceValue]));
  const results = [];
  for (const plan of plans) for (const h of options.departureHours) results.push(evaluateCandidate(input, plan, h, options));

  const viable = results.filter((r) => r.status === 'viable')
    .sort((a, b) => value[b.planId] - value[a.planId] || a.totalMin - b.totalMin || a.departure - b.departure);
  const insufficient = results.filter((r) => r.status === 'insufficient');
  let closest = null;
  if (!viable.length) {
    // Under an alert every candidate fails the same way; point to the plan that would work without the alerts.
    const withoutAlerts = (options.dustStormAlert || options.solarEventAlert)
      ? evaluatePlans(input, { ...options, dustStormAlert: false, solarEventAlert: false }).recommended : null;
    closest = withoutAlerts
      ? results.find((r) => r.planId === withoutAlerts.planId && r.departure === withoutAlerts.departure)
      : [...(insufficient.length ? insufficient : results)]
        .sort((a, b) => b.filter - a.filter || value[b.planId] - value[a.planId] || a.departure - b.departure)[0];
  }
  return { options, results, viable, insufficient, recommended: viable[0] ?? null, closest };
}
