// AI-assisted (Claude; changes with Cursor, used by Henry). Reviewed by the MARS+ team.
import { SI_MINUTES_PER_SOL } from '../weather/window.js';

// Absorbed dose for time on the surface: dose (uGy) = rate (uGy/h) x hours.
// Keep in parity with pipeline/lib/EvaDose.cs.
//
// What counts as exposure at the unshielded surface rate (RAD detector E):
//   - walking between stops
//   - science tasks at the stops (the crew is outside)
// What does not:
//   - airlock time: the crew is inside the habitat, which shields galactic cosmic rays
//   - the reserve: unused margin on a nominal timeline, not time spent outside
// Galactic cosmic rays are uniform at this scale, so less time outside means less dose.

/** Minutes at the surface rate. */
export function minutesOutside(travelMin, workMin) {
  return travelMin + workMin;
}

export function evaDoseUGy(rateUGyPerHour, minutesOnSurface) {
  return (rateUGyPerHour * minutesOnSurface) / 60;
}

/** Share of one surface day represented by an exposure (0..1). */
export function shareOfSol(minutesOnSurface) {
  return minutesOnSurface / SI_MINUTES_PER_SOL;
}
/** Validated UTC date accepted as YYYY-DDD or YYYY-MM-DD. */
export function ordinalUtcDay(value) {
  if (typeof value !== 'string') return null;
  const ordinal = /^(\d{4})-(\d{3})$/.exec(value);
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (!ordinal && !iso) return null;
  const start = Date.parse(value.slice(0, 4) + '-01-01T00:00:00Z');
  if (ordinal) {
    const y = Number(ordinal[1]);
    const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
    return Number(ordinal[2]) >= 1 && Number(ordinal[2]) <= (leap ? 366 : 365) ? value : null;
  }
  const time = Date.parse(value + 'T00:00:00Z');
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) return null;
  return value.slice(0, 4) + '-' + String((time - start) / 86400000 + 1).padStart(3, '0');
}

/** Peak RAD measurement and event classification for the selected historical UTC day. */
export function radDay(radiation, day) {
  if (!day) return { day: null, peakUGyH: null, event: false };
  const ordinal = ordinalUtcDay(day);
  const series = Array.isArray(radiation?.series) ? radiation.series : [];
  const timestamp = /^\d{4}-\d{3} (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/;
  const rates = series.filter((row) => typeof row?.[0] === 'string' && timestamp.test(row[0]) && row[0].split(' ')[0] === ordinal &&
    Number.isFinite(row[1]) && row[1] >= 0).sort(([a], [b]) => a.localeCompare(b));
  const seconds = ([utc]) => utc.split(' ')[1].split(':').reduce((x, n) => 60 * x + Number(n), 0);
  const spacing = rates.slice(1).map((row, i) => seconds(row) - seconds(rates[i])).filter((v) => v > 0).sort((a, b) => a - b);
  const meanUGyH = rates.length ? rates.reduce((sum, [, rate]) => sum + rate, 0) / rates.length : null;
  return {
    meanUGyH,
    medianSpacingMin: spacing.length ? spacing[Math.floor(spacing.length / 2)] / 60 : null,
    day: ordinal ?? day,
    count: rates.length,
    firstUtc: rates[0]?.[0] ?? null,
    lastUtc: rates.at(-1)?.[0] ?? null,
    peakUGyH: rates.length ? Math.max(...rates.map(([, rate]) => rate)) : null,
    event: rates.length > 0 && Array.isArray(radiation?.event?.days) && radiation.event.days.includes(ordinal),
  };
}
