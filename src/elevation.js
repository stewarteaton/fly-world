// Terrain heights from the AWS Terrain Tiles open dataset (Terrarium PNGs, no key).
// One source feeds rendering, collision and the route profile, so they always agree.
import airports from './airports.json' with { type: 'json' };
import { RAD, EARTH, clamp } from './physics.js';

const URL_BASE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const MAX_Z = 13, SIZE = 256, MAX_TILES = 320;
const tiles = new Map(); // key -> { heights } | { promise }

export const tileX = (lon, z) => (lon + 180) / 360 * 2 ** z;
export const tileY = (lat, z) => (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * 2 ** z;
const lonOf = (x, z) => x / 2 ** z * 360 - 180;
const latOf = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) / RAD;

// Radar elevation picks up Panama City's towers as steep little hills along the bay. Remove bumps
// narrower than about 300 m there (a morphological opening: local minimum, then local maximum).
const TOWERS = { w: -79.542, e: -79.475, s: 8.945, n: 9.02 };
export function flattenTowers(h, z, x, y) {
  const c0 = (tileX(TOWERS.w, z) - x) * SIZE, c1 = (tileX(TOWERS.e, z) - x) * SIZE;
  const r0 = (tileY(TOWERS.n, z) - y) * SIZE, r1 = (tileY(TOWERS.s, z) - y) * SIZE;
  const r = Math.round(150 / (40075017 / 2 ** z / SIZE));
  if (c1 < 0 || r1 < 0 || c0 > SIZE || r0 > SIZE || r < 1) return h;
  const pass = (src, pick, dx, dy) => src.map((_, i) => {
    const px = i % SIZE, py = (i - px) / SIZE; let v = src[i];
    for (let k = -r; k <= r; k++) v = pick(v, src[clamp(py + k * dy, 0, SIZE - 1) * SIZE + clamp(px + k * dx, 0, SIZE - 1)]);
    return v;
  });
  const { min, max } = Math;
  const open = pass(pass(pass(pass(h, min, 1, 0), min, 0, 1), max, 1, 0), max, 0, 1);
  return h.map((v, i) => { const px = i % SIZE, py = (i - px) / SIZE; return px >= c0 && px < c1 && py >= r0 && py < r1 ? open[i] : v; });
}

async function download(key) {
  const res = await fetch(`${URL_BASE}/${key}.png`, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`terrain ${key}: ${res.status}`);
  const bmp = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const ctx = new OffscreenCanvas(SIZE, SIZE).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  const px = ctx.getImageData(0, 0, SIZE, SIZE).data, h = new Float32Array(SIZE * SIZE);
  // The dataset includes sea-floor depths; clamp so the ocean is flat.
  for (let i = 0; i < h.length; i++) h[i] = Math.max(0, px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768);
  return flattenTowers(h, ...key.split('/').map(Number));
}

function load(z, x, y) {
  const key = `${z}/${x}/${y}`;
  let t = tiles.get(key);
  if (t) { tiles.delete(key); tiles.set(key, t); return t.promise; } // refresh LRU order
  t = {};
  t.promise = download(key).then((h) => (t.heights = h), (e) => { tiles.delete(key); throw e; });
  tiles.set(key, t);
  if (tiles.size > MAX_TILES) tiles.delete(tiles.keys().next().value);
  return t.promise;
}

function bilinear(h, u, v) { // u, v in 0..1 across the tile
  const x = clamp(u * SIZE - 0.5, 0, SIZE - 1), y = clamp(v * SIZE - 0.5, 0, SIZE - 1);
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(x0 + 1, SIZE - 1), y1 = Math.min(y0 + 1, SIZE - 1);
  const fx = x - x0, fy = y - y0;
  return (h[y0 * SIZE + x0] * (1 - fx) + h[y0 * SIZE + x1] * fx) * (1 - fy)
    + (h[y1 * SIZE + x0] * (1 - fx) + h[y1 * SIZE + x1] * fx) * fy;
}

/** Position relative to a runway: metres along its centreline, metres to the side, and its length. */
export function runwayFrame(ends, lat, lon) {
  const [a, b] = ends, k = EARTH * RAD, c = Math.cos(a.lat * RAD);
  const bx = (b.lon - a.lon) * k * c, by = (b.lat - a.lat) * k, length = Math.hypot(bx, by);
  const px = (lon - a.lon) * k * c, py = (lat - a.lat) * k;
  return { along: (px * bx + py * by) / length, side: (px * by - py * bx) / length, length };
}

// 30 m elevation data is lumpy at runway scale, so grade the ground to surveyed runway elevations.
const FLAT = 170, BLEND = 700;
export function grade(lat, lon, h) {
  for (const { ends } of airports) {
    if (Math.abs(lat - ends[0].lat) > 0.06 || Math.abs(lon - ends[0].lon) > 0.06) continue;
    const { along, side, length } = runwayFrame(ends, lat, lon);
    const t = clamp(along, 0, length), d = Math.hypot(along - t, side);
    if (d > BLEND) continue;
    const s = clamp((d - FLAT) / (BLEND - FLAT), 0, 1), w = s * s * (3 - 2 * s);
    const rwy = ends[0].elev + (ends[1].elev - ends[0].elev) * t / length;
    return rwy + (h - rwy) * w;
  }
  return h;
}

const REGION = { w: -93, e: -76, s: 6, n: 19 };
export const nearAirports = (w, s, e, n) => airports.some(({ ends: [a] }) => a.lon > w - 0.06 && a.lon < e + 0.06 && a.lat > s - 0.06 && a.lat < n + 0.06);

/** 65x65 height grid for one map tile, cut from a source tile two levels up (fewer downloads). */
export async function heightGrid(x, y, level, n = 65) {
  const w = lonOf(x, level), e = lonOf(x + 1, level), north = latOf(y, level), s = latOf(y + 1, level);
  const out = new Float32Array(n * n);
  if (level > 6 && (e < REGION.w || w > REGION.e || north < REGION.s || s > REGION.n)) return out;
  const z = clamp(level - 2, 0, MAX_Z), f = 2 ** (level - z), sx = Math.floor(x / f), sy = Math.floor(y / f);
  let h;
  try { h = await load(z, sx, sy); } catch { return out; }
  const check = nearAirports(w, s, e, north);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const gx = x + i / (n - 1), gy = y + j / (n - 1);
    let v = bilinear(h, gx / f - sx, gy / f - sy);
    if (check) v = grade(latOf(gy, level), lonOf(gx, level), v);
    out[j * n + i] = v;
  }
  return out;
}

/** Best height already in memory, or undefined. */
export function heightNow(lat, lon) {
  for (const z of [MAX_Z, 11, 10]) {
    const x = tileX(lon, z), y = tileY(lat, z), t = tiles.get(`${z}/${Math.floor(x)}/${Math.floor(y)}`);
    if (t?.heights) return grade(lat, lon, bilinear(t.heights, x % 1, y % 1));
  }
}
export async function height(lat, lon, z = MAX_Z) {
  const x = tileX(lon, z), y = tileY(lat, z);
  const h = await load(z, Math.floor(x), Math.floor(y));
  return grade(lat, lon, bilinear(h, x % 1, y % 1));
}
export const prefetch = (lat, lon, z = MAX_Z) => { load(z, Math.floor(tileX(lon, z)), Math.floor(tileY(lat, z))).catch(() => {}); };
