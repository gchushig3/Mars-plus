// Training estimate. Distances describe an interval along the planned itinerary.
export function exerciseMargin({ walkMinutes, timeFactor, entryMinutes, reserveMinutes, suitMinutes }) {
  if (walkMinutes.some(time => time === null || Number.isNaN(time))) return { status: 'unknown' };
  if (walkMinutes.includes(Infinity)) return { status: 'unreachable' };
  if (!walkMinutes.length || !walkMinutes.every(time => Number.isFinite(time) && time >= 0)) return { status: 'unknown' };
  const walkMin = Math.max(...walkMinutes) * timeFactor;
  const insideMin = walkMin + entryMinutes;
  const marginMin = suitMinutes - insideMin - reserveMinutes;
  return { status: marginMin >= 0 ? 'within' : 'over', walkMin, insideMin, marginMin };
}
