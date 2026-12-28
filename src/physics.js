// Flight model for a ~5.5 t twin turboprop. No rendering dependencies.
// World axes: x east, y north, z up (local ENU). Body axes: f forward, l left, u up.
export const RAD = Math.PI / 180;
export const EARTH = 6371000;
const G = 9.81, MASS = 5500, WING = 28, POWER = 1.27e6, STATIC_THRUST = 22000;
const STALL = 15 * RAD;
export const GEAR_HEIGHT = 2.3;

export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const n = len(a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
const addTo = (a, b, k) => { a[0] += b[0] * k; a[1] += b[1] * k; a[2] += b[2] * k; };
export const wrap = (d) => ((d + 540) % 360 + 360) % 360 - 180;

export function createPlane({ lat, lon, alt, heading = 0, speed = 0, onGround = false, throttle = 0 }) {
  const s = Math.sin(heading * RAD), c = Math.cos(heading * RAD);
  return {
    lat, lon, alt, v: [s * speed, c * speed, 0],
    f: [s, c, 0], l: [-c, s, 0], u: [0, 0, 1],
    rates: [0, 0, 0], // roll right, pitch up, yaw right (rad/s)
    throttle, flaps: 0, brake: false, onGround, crashed: null, stalled: false,
    elevator: 0, aileron: 0, rudder: 0, touchdown: null,
  };
}

export const attitude = (p) => ({
  heading: (Math.atan2(p.f[0], p.f[1]) / RAD + 360) % 360,
  pitch: Math.asin(clamp(p.f[2], -1, 1)) / RAD,
  roll: Math.atan2(p.l[2], p.u[2]) / RAD, // right wing down is positive
});
export const speed = (p) => len(p.v);

function rotate(p, roll, pitch, yaw) {
  const w = [0, 0, 0];
  addTo(w, p.f, roll); addTo(w, p.l, -pitch); addTo(w, p.u, -yaw);
  addTo(p.f, cross(w, p.f), 1); p.f = norm(p.f);
  addTo(p.u, cross(w, p.u), 1);
  p.l = norm(cross(p.u, p.f)); p.u = cross(p.f, p.l);
}

/** Advance dt seconds. ground(lat, lon) returns terrain height in metres. */
export function step(p, dt, ground) {
  if (p.crashed) return;
  const V = Math.max(len(p.v), 0.01);
  const vf = dot(p.v, p.f), vl = dot(p.v, p.l), vu = dot(p.v, p.u);
  const moving = V > 5;
  const alpha = moving ? Math.atan2(-vu, vf) : 0;
  const beta = moving ? Math.atan2(-vl, Math.max(vf, 1)) : 0;
  const rho = 1.225 * Math.exp(-p.alt / 9000), qS = 0.5 * rho * V * V * WING;
  p.stalled = !p.onGround && alpha > STALL;

  // Aerodynamic coefficients
  let cl = 0.25 + 5.2 * alpha;
  if (alpha > STALL) cl = Math.max(0.5, 0.25 + 5.2 * STALL - 5 * (alpha - STALL));
  cl = Math.max(cl, -1) + p.flaps * 0.35;
  const cd = 0.026 + 0.04 * cl * cl + p.flaps * 0.025 + 0.6 * beta * beta + 1.5 * Math.max(0, alpha - STALL);

  const vh = norm(p.v), a = [0, 0, -G];
  if (moving) {
    const lift = [...p.u]; addTo(lift, vh, -dot(p.u, vh));
    addTo(a, norm(lift), cl * qS / MASS);
    addTo(a, p.l, 0.8 * beta * qS / MASS);
  }
  addTo(a, vh, -cd * qS / MASS);
  const power = POWER * p.throttle * Math.pow(rho / 1.225, 0.7);
  addTo(a, p.f, Math.min(STATIC_THRUST * p.throttle, power * 0.8 / Math.max(V, 1)) / MASS);

  // Controls command body rates; with a neutral stick the aircraft holds its attitude.
  const eff = clamp((V / 50) ** 2, 0, 1), { roll } = attitude(p), phi = roll * RAD;
  const turn = p.onGround ? 0 : G / Math.max(V, 40) * clamp(Math.sin(phi), -0.95, 0.95);
  let wr = p.aileron * 1.1 * eff, wp = p.elevator * 0.38 * eff, wy = p.rudder * 0.2 * eff + 1.5 * beta * eff;
  if (p.onGround) {
    wr = 0;
    wy = clamp(p.rudder + p.aileron, -1, 1) * 0.45 * Math.min(V / 8, 1) / (1 + V / 25);
  } else {
    if (!p.aileron && Math.abs(roll) < 12) wr -= 0.4 * phi;
    wy += turn;
    wp += turn * Math.tan(clamp(phi, -1.2, 1.2));
    if (alpha > STALL) wp -= 3 * (alpha - STALL) + 0.1;
    if (V < 35) wp -= 0.25 * (1 - V / 35) * (p.f[2] > -0.5 ? 1 : 0);
  }
  const k = 1 - Math.exp(-dt * 6);
  [wr, wp, wy].forEach((w, i) => { p.rates[i] += (w - p.rates[i]) * k; });
  rotate(p, p.rates[0] * dt, p.rates[1] * dt, p.rates[2] * dt);

  addTo(p.v, a, dt);

  const oldGround = ground(p.lat, p.lon);
  const mLon = EARTH * RAD * Math.cos(p.lat * RAD);
  p.lat += p.v[1] * dt / (EARTH * RAD);
  p.lon += p.v[0] * dt / mLon;
  p.alt += p.v[2] * dt;

  const gh = ground(p.lat, p.lon), floor = gh + GEAR_HEIGHT;
  if (p.alt <= floor + (p.onGround ? 0.05 : 0)) contact(p, dt, floor, (gh - oldGround) / dt);
  else p.onGround = false;
}

export function crash(p, reason) { p.crashed = reason; p.v = [0, 0, 0]; }

function contact(p, dt, floor, groundRate) {
  const sink = groundRate - p.v[2], V = len(p.v), { roll, pitch } = attitude(p);
  if (!p.onGround) {
    p.touchdown = { sink, speed: V };
    if (sink > 6) crash(p, `Hit the ground at ${Math.round(sink * 197)} ft/min`);
    else if (Math.abs(roll) > 25) crash(p, 'Wingtip strike');
    else if (pitch < -8) crash(p, 'Nose-first landing');
  } else if (V > 15 && groundRate > 8) crash(p, 'Ran into rising ground');
  if (p.crashed) return;

  p.onGround = true;
  p.alt = floor;
  p.v[2] = Math.max(p.v[2], groundRate);
  // Tyres: no sideways slip, plus rolling drag or brakes along the direction of travel.
  addTo(p.v, p.l, -dot(p.v, p.l) * (1 - Math.exp(-dt * 8)));
  const h = Math.hypot(p.v[0], p.v[1]);
  const slow = Math.min(h, (p.brake ? 5 : 0.2) * dt);
  if (h > 0) { p.v[0] -= p.v[0] / h * slow; p.v[1] -= p.v[1] / h * slow; }
  // Settle on the gear: wings level, nose between level and the tail-strike limit.
  const settle = 1 - Math.exp(-dt * 4);
  let dp = 0;
  if (pitch < 0) dp = -pitch * settle;
  else if (pitch > 11) dp = 11 - pitch;
  else if (p.elevator <= 0) dp = -pitch * settle * 0.4;
  rotate(p, -roll * RAD * settle, dp * RAD, 0);
}

export function distance(a, b) {
  const dLat = (b.lat - a.lat) * RAD, dLon = (b.lon - a.lon) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.sqrt(h));
}
export function bearing(a, b) {
  const p1 = a.lat * RAD, p2 = b.lat * RAD, d = (b.lon - a.lon) * RAD;
  return (Math.atan2(Math.sin(d) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(d)) / RAD + 360) % 360;
}
export function offset(a, brg, dist) {
  return {
    lat: a.lat + Math.cos(brg * RAD) * dist / (EARTH * RAD),
    lon: a.lon + Math.sin(brg * RAD) * dist / (EARTH * RAD * Math.cos(a.lat * RAD)),
  };
}

/** Steer toward a course, altitude and speed by moving the same controls the player has. */
export function autopilot(p, course, targetAlt, targetSpeed) {
  const V = Math.max(speed(p), 1), { roll } = attitude(p);
  const track = Math.atan2(p.v[0], p.v[1]) / RAD;
  const bank = clamp(wrap(course - track) * 1.2, -25, 25);
  p.aileron = clamp((bank - roll) * 0.05 - p.rates[0] * 0.5, -1, 1);
  const vs = clamp((targetAlt - p.alt) * 0.1, -10, V < 65 ? 1 : 12);
  p.elevator = clamp((vs / V - p.v[2] / V) * 6 - p.rates[1] * 1.5, -1, 1);
  p.rudder = 0;
  p.throttle = clamp(0.55 + (targetSpeed - V) * 0.06 + (vs > 3 ? 0.3 : 0), 0, 1);
}
