import '@fontsource/b612/400.css';
import '@fontsource/b612/700.css';
import '@fontsource/b612-mono/700.css';
import './style.css';
import airports from './airports.json' with { type: 'json' };
import { createWorld } from './world.js';
import { heightNow, height, prefetch } from './elevation.js';
import { createPlane, step, autopilot, attitude, speed, distance, bearing, offset, clamp, GEAR_HEIGHT, RAD } from './physics.js';
import { planRoute, guidance, onFinal } from './route.js';
import { drawHud, KT, FT } from './hud.js';
import { startSound, updateSound, toggleMute } from './sound.js';

const $ = (id) => document.getElementById(id);
const byId = Object.fromEntries(airports.map((a) => [a.id, a]));
const WARPS = [1, 2, 4, 8, 16];

let state = 'menu', p, route, view = 'chase', warp = 1, auto = false, ground = 0, msgUntil = 0, flown = 0, helpSeen = false;
const keys = new Set();

// ---------- Menu ----------
for (const sel of [$('from'), $('to')]) for (const a of airports) sel.add(new Option(`${a.city}, ${a.country}`, a.id));
$('from').value = 'MGGT'; $('to').value = 'MSSS';

const world = await createWorld($('globe'), $('credits'));

function refreshMenu() {
  const a = byId[$('from').value], b = byId[$('to').value], same = a === b;
  $('fly').disabled = same; $('fly').textContent = 'Fly';
  const km = distance(a.ends[0], b.ends[0]) / 1000;
  $('leg').textContent = same ? 'Pick two different cities.' : `${Math.round(km)} km, about ${Math.round(km / 0.13 / 60)} minutes at normal speed`;
  world.setPins(a.id, b.id, true);
}
$('from').onchange = $('to').onchange = refreshMenu;
const chosen = (name) => document.querySelector(`input[name=${name}]:checked`).value;
document.querySelectorAll('input[name=hour]').forEach((i) => { i.onchange = () => world.setHour(+i.value); });

function showMenu() {
  state = 'menu'; auto = false; keys.clear();
  $('menu').hidden = false; $('hud').hidden = $('end').hidden = $('help').hidden = true;
  world.setHour(+chosen('hour')); world.overview(); refreshMenu();
}
$('menu').onsubmit = (e) => { e.preventDefault(); startSound(); begin(); };
$('again').onclick = () => begin(); $('back').onclick = showMenu;
$('helpClose').onclick = () => { $('help').hidden = true; };

// ---------- Flight ----------
async function begin() {
  state = 'loading';
  $('fly').disabled = true; $('fly').textContent = 'Loading terrain';
  const from = byId[$('from').value], to = byId[$('to').value];
  const fresh = await planRoute(from, to);
  if (state !== 'loading') return;
  route = fresh; auto = false; warp = 1; flown = 0; keys.clear();
  world.setPins(from.id, to.id, false);
  world.layRunways([from, to]);
  world.showApproach(route.approach.end, route.approach.inbound, route.approach.slope);
  world.resetCamera();
  world.setHour(+chosen('hour'), (from.ends[0].lon + to.ends[0].lon) / 2);

  // Depart from the end that points closest to the destination
  const course = bearing(from.ends[0], to.ends[0]);
  const headings = [bearing(from.ends[0], from.ends[1]), bearing(from.ends[1], from.ends[0])];
  const i = Math.cos((headings[0] - course) * RAD) >= Math.cos((headings[1] - course) * RAD) ? 0 : 1;
  const start = offset(from.ends[i], headings[i], 60);
  await height(start.lat, start.lon).catch(() => {});
  if (chosen('start') === 'runway') {
    p = createPlane({ ...start, alt: from.ends[i].elev + GEAR_HEIGHT, heading: headings[i], onGround: true });
  } else {
    const nearby = Math.max(...route.terrain.slice(0, 10));
    p = createPlane({ ...start, alt: Math.max(from.ends[i].elev + 900, nearby + 500), heading: course, speed: 120, throttle: 0.7 });
  }
  ground = heightNow(p.lat, p.lon) ?? from.ends[i].elev;
  $('end').hidden = true; $('menu').hidden = true; $('hud').hidden = false;
  world.follow(p, view, 1);
  say('Loading terrain', 30);
  await world.waitForTiles(9000);
  if (state !== 'loading') return;
  state = 'flying';
  if (!helpSeen) { $('help').hidden = false; helpSeen = true; $('helpClose').focus(); }
  say(p.onGround ? `Runway ${from.ends[i].name}. Hold R for throttle, then S to lift off at 110 knots.` : 'You have control. Press P for autopilot.', 9);
}

function say(text, secs = 4, warn = false) {
  $('msg').textContent = text; $('msg').classList.toggle('warn', warn); msgUntil = performance.now() + secs * 1000;
}

function finish(title, text) {
  state = 'ended'; auto = false; keys.clear();
  $('endTitle').textContent = title; $('endText').textContent = text; $('end').hidden = false; $('again').focus();
}

function setAuto(on) {
  auto = on;
  if (on) { p.flaps = 0; p.brake = false; route.phase = 'enroute'; }
}

const groundAt = (lat, lon) => (ground = heightNow(lat, lon) ?? ground);
const down = (...k) => k.some((c) => keys.has(c));
const approach = (cur, want, dt, rate) => cur + (want - cur) * (1 - Math.exp(-dt * rate));

function readControls(dt) {
  const stick = (neg, pos) => (down(...pos) ? 1 : 0) - (down(...neg) ? 1 : 0);
  const elev = stick(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']), ail = stick(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']), rud = stick(['KeyQ'], ['KeyE']);
  if (auto && (elev || ail)) { setAuto(false); say('Autopilot off, you have control.'); }
  p.throttle = clamp(p.throttle + stick(['KeyF'], ['KeyR']) * dt * 0.5, 0, 1);
  p.brake = keys.has('Space');
  if (auto) return;
  const ease = (cur, want, rate) => { const v = approach(cur, want, dt, want ? rate : rate * 2); return Math.abs(v) < 0.02 && !want ? 0 : v; };
  p.elevator = ease(p.elevator, elev, 4); p.aileron = ease(p.aileron, ail, 5); p.rudder = ease(p.rudder, rud, 5);
}

function fly(dt) {
  readControls(dt);
  const steps = Math.max(1, Math.ceil(dt * warp * 60)), h = dt * warp / steps;
  if (!auto && warp > 1 && p.alt - ground < 250) { warp = 1; say('Time back to normal near the ground.'); }
  for (let i = 0; i < steps && !p.crashed; i++) {
    if (auto && i % 6 === 0) {
      const g = guidance(route, p);
      if (!g) {
        setAuto(false); warp = 1; p.throttle = 0.3; p.elevator = p.aileron = 0; p.flaps = 1;
        say(`Runway ${route.approach.end.name} is straight ahead. You have control: follow the dashed line, cross the runway edge near 110 knots.`, 12);
      } else Object.assign(p, { cmd: g });
    }
    if (auto) autopilot(p, p.cmd.course, p.cmd.alt, p.cmd.speed);
    step(p, h, groundAt);
    flown += h;
  }
  const ahead = offset(p, Math.atan2(p.v[0], p.v[1]) / RAD, Math.max(3000, speed(p) * warp * 6));
  prefetch(p.lat, p.lon); prefetch(ahead.lat, ahead.lon); prefetch(ahead.lat, ahead.lon, 10);
  world.updateClouds(p);
  world.buildings.update(p, dt);
  if (p.alt - ground < 320 && world.buildings.collide(p)) { p.crashed = 'Hit a building'; p.v = [0, 0, 0]; }

  if (p.crashed) return finish('Crashed', `${p.crashed}, ${Math.round(distance(p, route.to.ends[0]) / 1000)} km from ${route.to.city}.`);
  if (p.touchdown && p.onGround && speed(p) < 1.5 && flown > 30) {
    const at = airports.find((a) => a.ends.some((e) => distance(p, e) < 4000)), fpm = Math.round(p.touchdown.sink * FT * 60);
    const feel = fpm < 150 ? 'Very smooth' : fpm < 350 ? 'A normal touchdown' : 'A firm one';
    if (at === route.to) finish(`Welcome to ${route.to.city}`, `${feel}, at ${fpm} ft/min and ${Math.round(p.touchdown.speed * KT)} knots. Flight time ${Math.round(flown / 60)} minutes.`);
  }
  if (p.stalled) say('Stall: nose down, add power', 0.5, true);
  else if (!p.onGround && !auto && onFinal(route, p).dist > 6000) {
    const q = offset(p, attitude(p).heading, speed(p) * 12), gh = heightNow(q.lat, q.lon) ?? 0;
    if (p.alt + p.v[2] * 12 < gh + 40) say('Terrain ahead: pull up', 0.5, true);
  }
}

// ---------- Input ----------
addEventListener('keydown', (e) => {
  if (state === 'menu' || state === 'loading' || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === 'Escape') return showMenu();
  if (e.code === 'KeyH' || (!$('help').hidden && e.code === 'Enter')) { e.preventDefault(); $('help').hidden = !$('help').hidden; return; }
  if (state !== 'flying' || !$('help').hidden) return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.repeat) return;
  switch (e.code) {
    case 'KeyC': view = view === 'chase' ? 'cockpit' : 'chase'; world.look.yaw = world.look.pitch = 0; break;
    case 'KeyV': p.flaps = (p.flaps + 1) % 3; break;
    case 'KeyL': world.toggleLabels(); break;
    case 'KeyM': say(toggleMute() ? 'Sound off' : 'Sound on', 1.5); break;
    case 'Backspace': begin(); break;
    case 'KeyT':
      if (!auto && p.alt - ground < 250) say('Climb above 820 feet, or use autopilot, to speed up time.');
      else warp = WARPS[(WARPS.indexOf(warp) + 1) % WARPS.length];
      break;
    case 'KeyP':
      if (auto) { setAuto(false); say('Autopilot off, you have control.'); }
      else if (p.onGround || p.alt - ground < 60) say('Climb above 200 feet first.');
      else { setAuto(true); say(`Autopilot is flying to ${route.to.city}. Press T to speed up time.`, 6); }
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

const globe = $('globe');
let drag = null;
globe.onpointerdown = (e) => {
  if (state === 'menu') {
    const id = world.pick(e.clientX, e.clientY);
    if (byId[id]) { if (id === $('from').value) $('from').value = $('to').value; $('to').value = id; refreshMenu(); }
    return;
  }
  drag = [e.clientX, e.clientY]; globe.setPointerCapture(e.pointerId);
};
globe.onpointermove = (e) => {
  if (!drag) return;
  world.look.yaw += (e.clientX - drag[0]) * 0.005;
  world.look.pitch = clamp(world.look.pitch + (e.clientY - drag[1]) * 0.004, -1.3, 1.3);
  drag = [e.clientX, e.clientY];
};
globe.onpointerup = globe.onpointercancel = () => { drag = null; };
globe.addEventListener('wheel', (e) => { e.preventDefault(); if (state !== 'menu') world.look.dist = clamp(world.look.dist * Math.exp(e.deltaY * 0.001), 30, 600); }, { passive: false });

// ---------- Loop ----------
let last = performance.now();
world.scene.preUpdate.addEventListener(() => {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
  const running = state === 'flying' && $('help').hidden;
  if (running && dt > 0) fly(dt);
  if (state === 'flying' || state === 'ended') {
    world.follow(p, view, dt);
    drawHud({ p, route, ground, warp, auto, view, target: auto && p.cmd ? p.cmd.course : bearing(p, route.approach.end) });
  }
  if (now > msgUntil && $('msg').textContent) $('msg').textContent = '';
  updateSound(p?.throttle ?? 0, p ? speed(p) : 0, running);
});

showMenu();
if (import.meta.env.DEV) window.sim = { get p() { return p; }, get route() { return route; }, get state() { return state; }, world, set warp(w) { warp = w; }, setAuto };
