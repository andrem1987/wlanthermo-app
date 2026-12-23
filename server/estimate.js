// Restzeit-Schätzung. Kerntemperatur nähert sich der Garraumtemperatur exponentiell (Newton);
// ohne Garraumfühler wird die aktuelle Steigung linear fortgeschrieben.

const MIN = 60_000;

export function slopePerMinute(points) {
  const k = points.length;
  if (k < 2) return null;
  const t0 = points[0][0];
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const [t, v] of points) {
    const x = (t - t0) / MIN;
    sx += x; sy += v; sxx += x * x; sxy += x * v;
  }
  const d = k * sxx - sx * sx;
  return d === 0 ? null : (k * sxy - sx * sy) / d;
}

/**
 * @param points [[ms, temp], ...] aufsteigend
 * @returns {{state: string, minutes?: number, readyAt?: number, perHour?: number}}
 */
export function estimate(points, target, ambient, { now = Date.now(), unit = 'C', current = null } = {}) {
  const scale = unit === 'F' ? 1.8 : 1;
  if (current !== null && current >= target) return { state: 'reached' };
  const recent = points.filter(([t]) => t >= now - 20 * MIN && t <= now);
  if (!recent.length) return { state: 'none' };
  const temp = current ?? recent[recent.length - 1][1];
  if (temp >= target) return { state: 'reached' };
  const span = (recent[recent.length - 1][0] - recent[0][0]) / MIN;
  if (span < 5) return { state: 'measuring' };

  const slope = slopePerMinute(recent);
  const perHour = slope * 60;
  if (perHour < -2 * scale) return { state: 'falling', perHour };
  if (perHour < 1 * scale) return { state: 'plateau', perHour };

  let minutes;
  if (ambient !== null && ambient !== undefined && ambient > temp) {
    if (ambient <= target + scale) return { state: 'tooCold', perHour };
    const k = slope / (ambient - temp);
    minutes = Math.log((ambient - temp) / (ambient - target)) / k;
  } else {
    minutes = (target - temp) / slope;
  }
  if (!Number.isFinite(minutes) || minutes > 48 * 60) return { state: 'plateau', perHour };
  return { state: 'ok', minutes: Math.max(1, Math.round(minutes)), readyAt: now + minutes * MIN, perHour };
}
