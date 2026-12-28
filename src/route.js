// Route planning: terrain profile, runway choice, and the course the autopilot flies.
import { height, heightNow, runwayFrame } from './elevation.js';
import { bearing, distance, offset, wrap, clamp, attitude, speed, RAD } from './physics.js';

const FINAL = 12000; // final approach length, metres

export async function planRoute(from, to) {
  const a = from.ends[0], b = to.ends[0], total = distance(a, b), n = Math.ceil(total / 2000);
  const at = (i) => ({ lat: a.lat + (b.lat - a.lat) * i / n, lon: a.lon + (b.lon - a.lon) * i / n });
  const terrain = await Promise.all(Array.from({ length: n + 1 }, (_, i) => { const p = at(i); return height(p.lat, p.lon, 10).catch(() => 0); }));

  // Land from whichever end has the lower ground under its approach.
  const options = await Promise.all([0, 1].map(async (i) => {
    const end = to.ends[i], inbound = bearing(end, to.ends[1 - i]);
    let slope = 3;
    for (let d = 1500; d <= FINAL; d += 500) {
      const p = offset(end, inbound + 180, d), h = await height(p.lat, p.lon, 11).catch(() => 0);
      slope = Math.max(slope, Math.atan2(h + 60 + d * 0.012 - end.elev, d) / RAD);
    }
    return { end, inbound, slope: Math.min(slope, 7) };
  }));
  const approach = options[0].slope <= options[1].slope ? options[0] : options[1];
  const fix = offset(approach.end, approach.inbound + 180, FINAL);
  return {
    from, to, total, terrain, approach,
    fix: { ...fix, alt: approach.end.elev + FINAL * Math.tan(approach.slope * RAD) },
    cruise: Math.max(1800, Math.max(...terrain) + 700), phase: 'enroute',
  };
}

export const threshold = (r) => ({ lat: r.approach.end.lat, lon: r.approach.end.lon });

/** Position on final: distance to threshold, sideways error, and glide angle to the threshold. */
export function onFinal(route, p) {
  const { end } = route.approach, other = route.to.ends.find((e) => e !== end);
  const { along, side } = runwayFrame([end, other], p.lat, p.lon);
  return { dist: -along, side, angle: Math.atan2(p.alt - 2 - end.elev, -along + 300) / RAD };
}

/** What the autopilot should do now. Returns null when it is time to hand over for landing. */
export function guidance(route, p) {
  const f = onFinal(route, p), hdg = attitude(p).heading, { inbound, slope, end } = route.approach;
  const toFix = distance(p, route.fix);
  if (route.phase === 'enroute' && toFix < 3500) route.phase = 'final';
  if (route.phase === 'final' && f.dist < 3000 && Math.abs(f.side) > 1200) route.phase = 'enroute'; // missed it: go round
  let course, alt, spd;
  if (route.phase === 'final') {
    if (f.dist > 0 && f.dist < 6500 && Math.abs(f.side) < 500 && Math.abs(wrap(hdg - inbound)) < 20) return null;
    course = inbound - clamp(f.side * 0.03, -55, 55);
    alt = Math.max(end.elev + 150, end.elev + Math.max(0, f.dist) * Math.tan(slope * RAD));
    alt = Math.min(alt, route.fix.alt); spd = 85;
  } else {
    course = bearing(p, route.fix);
    alt = Math.min(route.cruise, route.fix.alt + Math.max(0, toFix - 5000) * 0.055);
    spd = toFix < 9000 ? 95 : 130;
  }
  // Terrain ahead
  let climb = 0;
  const reach = route.phase === 'final' ? 4000 : 14000, margin = route.phase === 'final' ? 100 : 400;
  for (let d = 0; d <= reach; d += 500) {
    const q = offset(p, course, d), h = heightNow(q.lat, q.lon) ?? 0;
    alt = Math.max(alt, h + margin);
    if (d) climb = Math.max(climb, (h + 150 - p.alt) / d);
  }
  if (climb > 0.07) course = Math.atan2(p.v[0], p.v[1]) / RAD + 40; // too steep: circle up first
  return { course, alt, speed: speed(p) < 70 ? 130 : spd };
}
