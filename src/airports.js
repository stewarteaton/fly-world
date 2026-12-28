// The 14 airports. Each runway end knows its heading, its opposite end and the runway length.
import data from './airports.json' with { type: 'json' };
import { bearing, EARTH, RAD } from './physics.js';

/** Position relative to a runway end: metres along the centreline, metres to the side, and runway length. */
export function runwayFrame(end, lat, lon) {
  const k = EARTH * RAD, c = Math.cos(end.lat * RAD);
  const bx = (end.opposite.lon - end.lon) * k * c, by = (end.opposite.lat - end.lat) * k, length = Math.hypot(bx, by);
  const px = (lon - end.lon) * k * c, py = (lat - end.lat) * k;
  return { along: (px * bx + py * by) / length, side: (px * by - py * bx) / length, length };
}

for (const { ends: [a, b] } of data) {
  Object.assign(a, { opposite: b, heading: bearing(a, b) });
  Object.assign(b, { opposite: a, heading: bearing(b, a) });
  a.length = b.length = runwayFrame(a, b.lat, b.lon).length;
}
export default data;
