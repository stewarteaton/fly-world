import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlane, step, speed, attitude, autopilot, wrap, bearing, distance } from '../src/physics.js';
import { grade } from '../src/elevation.js';
import airports, { runwayFrame } from '../src/airports.js';

const run = (p, secs, ground, control = () => {}) => {
  for (let i = 0; i < secs * 60 && !p.crashed; i++) { control(p, i / 60); step(p, 1 / 60, ground); }
  return p;
};

test('takes off from a runway, including high-altitude Toncontín', () => {
  for (const elev of [0, 1020, 1500]) {
    const p = createPlane({ lat: 14, lon: -87, alt: elev + 2.3, onGround: true, throttle: 1 });
    run(p, 45, () => elev, (p) => { p.elevator = speed(p) > 55 && attitude(p).pitch < 8 ? 0.6 : 0; });
    assert.equal(p.crashed, null);
    assert.ok(p.alt > elev + 60, `alt gained ${p.alt - elev}`);
  }
});

test('stays parked with the engine idle', () => {
  const p = run(createPlane({ lat: 14, lon: -87, alt: 2.3, onGround: true }), 10, () => 0);
  assert.ok(speed(p) < 0.1 && p.onGround);
});

test('hands-off cruise is stable', () => {
  const p = run(createPlane({ lat: 14, lon: -87, alt: 2000, speed: 115, throttle: 0.7 }), 120, () => 0);
  const a = attitude(p);
  assert.ok(Math.abs(p.alt - 2000) < 500, `alt ${p.alt}`);
  assert.ok(Math.abs(a.roll) < 2 && Math.abs(a.pitch) < 5);
});

test('right stick rolls right and turns right; up elevator climbs', () => {
  const p = createPlane({ lat: 14, lon: -87, alt: 2000, speed: 110, throttle: 0.8 });
  run(p, 10, () => 0, (p, t) => { p.aileron = t < 0.6 ? 1 : 0; });
  assert.ok(attitude(p).roll > 15 && attitude(p).heading > 5 && attitude(p).heading < 180);
  const q = createPlane({ lat: 14, lon: -87, alt: 2000, speed: 110, throttle: 1 });
  run(q, 5, () => 0, (q, t) => { q.elevator = t < 0.5 ? 1 : 0; });
  assert.ok(q.v[2] > 5);
});

test('autopilot reaches course and altitude', () => {
  const p = createPlane({ lat: 14, lon: -87, alt: 1500, speed: 100, throttle: 0.7 });
  run(p, 240, () => 0, (p) => autopilot(p, 120, 2500, 125));
  assert.ok(Math.abs(wrap(attitude(p).heading - 120)) < 3, `hdg ${attitude(p).heading}`);
  assert.ok(Math.abs(p.alt - 2500) < 30, `alt ${p.alt}`);
  assert.ok(Math.abs(speed(p) - 125) < 8, `spd ${speed(p)}`);
});

test('gentle touchdown lands and brakes to a stop; hard impact crashes', () => {
  const p = createPlane({ lat: 14, lon: -87, alt: 15, speed: 58 });
  p.v[2] = -2; p.brake = true; p.flaps = 2;
  run(p, 60, () => 0);
  assert.equal(p.crashed, null);
  assert.ok(p.onGround && speed(p) < 1);
  const q = createPlane({ lat: 14, lon: -87, alt: 400, speed: 90 });
  assert.ok(run(q, 30, () => 0, (q) => { q.elevator = attitude(q).pitch > -30 ? -1 : 0; }).crashed);
});

test('runways are graded flat and airport data is sane', () => {
  for (const a of airports) {
    const [p, q] = a.ends, r = runwayFrame(p, q.lat, q.lon);
    assert.ok(r.length > 1300 && r.length < 3400, `${a.id} ${r.length}`);
    assert.ok(p.opposite === q && Math.abs(wrap(p.heading - q.heading)) > 179.9);
    assert.ok(Math.abs(r.side) < 0.01 && Math.abs(distance(p, q) - r.length) < 5);
    assert.ok(Math.abs(grade(p.lat, p.lon, 9999) - p.elev) < 0.5);
  }
  assert.equal(Math.round(bearing({ lat: 10, lon: -84 }, { lat: 11, lon: -84 })), 0);
});
