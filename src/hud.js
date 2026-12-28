import { attitude, speed, distance, bearing, wrap, GEAR_HEIGHT, RAD } from './physics.js';
import { onFinal } from './route.js';

const $ = (id) => document.getElementById(id);
export const KT = 1.94384, FT = 3.28084;
const AMBER = '#ffb000';

function fit(canvas) {
  const r = window.devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) { canvas.width = Math.round(w * r); canvas.height = Math.round(h * r); }
  const g = canvas.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h);
  g.shadowColor = 'rgba(0,0,0,.7)'; g.shadowBlur = 3; g.strokeStyle = g.fillStyle = '#fff';
  return [g, w, h];
}

function drawTape(heading, target) {
  const [g, w] = fit($('tape')), px = w / 70;
  g.font = '14px B612'; g.textAlign = 'center';
  for (let d = Math.ceil((heading - 35) / 5) * 5; d <= heading + 35; d += 5) {
    const x = w / 2 + (d - heading) * px, n = ((d % 360) + 360) % 360, major = n % 10 === 0;
    g.fillRect(x, 26, 1.5, major ? 10 : 6);
    if (n % 30 === 0) g.fillText({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[n] ?? String(n / 10).padStart(2, '0'), x, 20);
  }
  g.beginPath(); g.moveTo(w / 2, 38); g.lineTo(w / 2 - 6, 48); g.lineTo(w / 2 + 6, 48); g.fill();
  const off = Math.max(-34, Math.min(34, wrap(target - heading))), x = w / 2 + off * px;
  g.fillStyle = AMBER; g.beginPath(); g.moveTo(x, 36); g.lineTo(x - 6, 26); g.lineTo(x + 6, 26); g.fill();
}

function drawLadder(a, show) {
  const [g, w, h] = fit($('ladder'));
  if (!show) return;
  const px = h / 38; // approximate degrees-to-pixels for the 60° camera
  g.translate(w / 2, h / 2); g.lineWidth = 2;
  g.beginPath(); g.moveTo(-34, 0); g.lineTo(-12, 0); g.lineTo(0, 9); g.lineTo(12, 0); g.lineTo(34, 0); g.stroke();
  g.rotate(-a.roll * RAD); g.font = '14px B612'; g.lineWidth = 1.5;
  for (let d = -30; d <= 30; d += 5) {
    const y = (a.pitch - d) * px;
    if (Math.abs(y) > h * 0.27) continue;
    const half = d === 0 ? 170 : 60;
    g.globalAlpha = d === 0 ? 0.9 : 0.6;
    g.beginPath(); g.moveTo(-half, y); g.lineTo(-half + (d ? 32 : 110), y); g.moveTo(half - (d ? 32 : 110), y); g.lineTo(half, y); g.stroke();
    if (d) { g.textAlign = 'left'; g.fillText(d, half + 6, y + 5); }
  }
  g.globalAlpha = 1;
}

function drawProfile(route, p, done) {
  const [g, w, h] = fit($('profile')), t = route.terrain, top = Math.max(route.cruise, p.alt) * 1.12;
  const y = (alt) => h - 2 - alt / top * (h - 8);
  const shape = () => { g.beginPath(); g.moveTo(0, h); t.forEach((e, i) => g.lineTo(i / (t.length - 1) * w, y(e))); g.lineTo(w, h); g.closePath(); };
  g.shadowBlur = 0;
  g.fillStyle = 'rgba(255,255,255,.28)'; shape(); g.fill();
  g.save(); g.beginPath(); g.rect(0, 0, done * w, h); g.clip(); g.fillStyle = 'rgba(255,255,255,.62)'; shape(); g.fill(); g.restore();
  const x = Math.max(5, Math.min(w - 5, done * w));
  g.fillStyle = AMBER; g.fillRect(x - 0.75, y(p.alt), 1.5, h);
  g.beginPath(); g.arc(x, Math.max(5, y(p.alt)), 5, 0, 7); g.fill();
}

const set = (id, text) => { const el = $(id); if (el.textContent !== text) el.textContent = text; };

export function drawHud({ p, route, ground, warp, cmd, view }) {
  const a = attitude(p), V = speed(p), left = distance(p, route.approach.end);
  drawTape(a.heading, cmd ? cmd.course : bearing(p, route.approach.end));
  drawLadder(a, view === 'cockpit');
  drawProfile(route, p, 1 - Math.min(1, left / route.total));
  // Indicated airspeed, so the numbers to fly by are the same at high-altitude airports
  set('spd', String(Math.round(V * Math.sqrt(Math.exp(-p.alt / 9000)) * KT)));
  set('alt', String(Math.round(p.alt * FT / 10) * 10));
  set('thr', `Throttle ${Math.round(p.throttle * 100)}%`);
  set('cfg', [p.flaps ? `Flaps ${p.flaps}` : 'Flaps up', p.brake && 'Brakes'].filter(Boolean).join(', '));
  const fpm = Math.round(p.v[2] * FT * 60 / 50) * 50;
  set('vs', `${fpm > 0 ? '+' : ''}${fpm || 0} ft/min`);
  set('agl', `${Math.max(0, Math.round((p.alt - ground - GEAR_HEIGHT) * FT / 10) * 10)} above ground`);
  set('flags', [cmd && 'Autopilot', warp > 1 && `Time ×${warp}`].filter(Boolean).join('    '));
  set('sFrom', route.from.city); set('sTo', `${route.to.city}, runway ${route.approach.end.name}`);
  const mins = V > 30 ? Math.round(left / V / 60) : null;
  set('sMid', `${Math.round(left / 1000)} km to go${mins ? `, ${mins} min` : ''}`);

  const f = onFinal(route, p), show = !p.onGround && f.dist > 200 && f.dist < 15000 && Math.abs(f.side) < f.dist * 0.35;
  $('papi').hidden = !show;
  if (show) {
    const e = f.angle - route.approach.slope, whites = e > 0.6 ? 4 : e > 0.2 ? 3 : e > -0.2 ? 2 : e > -0.6 ? 1 : 0;
    [...$('papi').querySelectorAll('u')].forEach((u, i) => u.classList.toggle('red', i >= whites));
    set('papiText', ['Too low', 'Slightly low', 'On glide path', 'Slightly high', 'Too high'][whites]);
  }
}
