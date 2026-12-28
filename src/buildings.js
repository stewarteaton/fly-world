// Real building footprints (Overture Maps) as lit, windowed boxes, streamed in 0.01 degree cells around the aircraft.
import airports from './airports.json' with { type: 'json' };
import { height, heightNow } from './elevation.js';
import { EARTH, RAD, distance, offset } from './physics.js';

const NEAR = 5500, K = EARTH * RAD;
const REC = 6; // uint16 per building: x, y, length, width, height (dm), angle

/** Decode one building relative to its cell's south-west corner, in metres. */
export function decode(data, i, cos) {
  const o = i * REC;
  return {
    x: data[o] / 65535 * 0.01 * K * cos, y: data[o + 1] / 65535 * 0.01 * K,
    hl: data[o + 2] / 20, hw: data[o + 3] / 20, h: data[o + 4] / 10, a: data[o + 5] / 65535 * Math.PI,
  };
}
export const hits = (b, x, y, z, r = 5) => {
  const dx = x - b.x, dy = y - b.y, c = Math.cos(b.a), s = Math.sin(b.a);
  return z < b.base + b.h && Math.abs(dx * c + dy * s) < b.hl + r && Math.abs(dy * c - dx * s) < b.hw + r;
};

const hash = (n) => { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); };
const srgb = (hex) => [1, 3, 5].map((i) => Math.round((parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2 * 255));
const ROOFS = ['#a35f45', '#8c4f3c', '#b9b4aa', '#9a9c9c', '#c9c5bb', '#7d8386', '#a8765a'].map(srgb);
const BIG_ROOFS = ['#d5d4cf', '#b8bbbc', '#9aa3a8', '#c7c2b6'].map(srgb);
const WALLS = ['#e4dccb', '#d9c9a8', '#cfd3d3', '#d8b99a', '#e9e6df', '#b9c4c2', '#cda58a'].map(srgb);

/** Two repeating bays of a facade; one repeat is 6 m wide and one 3.2 m storey tall. */
function facade() {
  const c = Object.assign(document.createElement('canvas'), { width: 64, height: 32 }), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 32);
  g.fillStyle = '#d2d0cc'; g.fillRect(0, 29, 64, 3);
  for (const x of [8, 40]) { g.fillStyle = '#4b5963'; g.fillRect(x, 8, 16, 14); g.fillStyle = '#6d808c'; g.fillRect(x, 8, 16, 5); }
  return c.toDataURL('image/png');
}
let facadeUri;

/** Build a binary glTF: one mesh with a wall part (windows) and a roof part (plain). */
export function toGlb(list) {
  const n = list.length, nv = n * 20;
  const pos = new Float32Array(nv * 3), nor = new Int8Array(nv * 4), col = new Uint8Array(nv * 4), uv = new Float32Array(nv * 2);
  const wall = new Uint32Array(n * 24), roof = new Uint32Array(n * 6);
  const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  let v = 0, w = 0, r = 0;
  const put = (x, y, z, nx, ny, nz, c, s, t) => {
    pos.set([x, y, z], v * 3); nor.set([nx * 127, ny * 127, nz * 127], v * 4); col.set([c[0], c[1], c[2], 255], v * 4); uv.set([s, t], v * 2);
    min[0] = Math.min(min[0], x); min[1] = Math.min(min[1], y); min[2] = Math.min(min[2], z);
    max[0] = Math.max(max[0], x); max[1] = Math.max(max[1], y); max[2] = Math.max(max[2], z);
    v++;
  };
  list.forEach((b, i) => {
    const c = Math.cos(b.a), s = Math.sin(b.a), k = hash(i + b.x), big = b.hl * b.hw * 4 > 900 || b.h > 15;
    const roofC = (big ? BIG_ROOFS : ROOFS)[Math.floor(k * (big ? BIG_ROOFS : ROOFS).length)], wallC = WALLS[Math.floor(hash(i * 3 + b.y) * WALLS.length)];
    const p = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([l, m]) => [b.x + l * b.hl * c - m * b.hw * s, b.y + l * b.hl * s + m * b.hw * c]);
    const top = b.base + b.h, bottom = b.base - 4, storeys = Math.max(1, Math.round(b.h / 3.2)), under = storeys * 4 / b.h;
    for (let e = 0; e < 4; e++) {
      const [p0, p1] = [p[e], p[(e + 1) % 4]], len = 2 * (e % 2 ? b.hw : b.hl), bays = Math.max(1, Math.round(len / 3)) / 2;
      const nx = (p1[1] - p0[1]) / (len || 1), ny = (p0[0] - p1[0]) / (len || 1), at = v;
      put(p0[0], p0[1], bottom, nx, ny, 0, wallC, 0, under); put(p1[0], p1[1], bottom, nx, ny, 0, wallC, bays, under);
      put(p1[0], p1[1], top, nx, ny, 0, wallC, bays, -storeys); put(p0[0], p0[1], top, nx, ny, 0, wallC, 0, -storeys);
      wall.set([at, at + 1, at + 2, at, at + 2, at + 3], w); w += 6;
    }
    const at = v;
    for (const q of p) put(q[0], q[1], top, 0, 0, 1, roofC, 0, 0);
    roof.set([at, at + 1, at + 2, at, at + 2, at + 3], r); r += 6;
  });
  const parts = [pos, nor, col, uv, wall, roof], views = [];
  let len = 0;
  parts.forEach((a, i) => { views.push({ buffer: 0, byteOffset: len, byteLength: a.byteLength, target: i < 4 ? 34962 : 34963, ...(i === 1 || i === 2 ? { byteStride: 4 } : {}) }); len += a.byteLength; });
  const attributes = { POSITION: 0, NORMAL: 1, COLOR_0: 2, TEXCOORD_0: 3 };
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'],
    meshes: [{ primitives: [{ attributes, indices: 4, material: 0 }, { attributes, indices: 5, material: 1 }] }],
    materials: [
      { pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.9 } },
      { pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 1 } },
    ],
    textures: [{ source: 0, sampler: 0 }], images: [{ uri: (facadeUri ??= facade()) }],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
    buffers: [{ byteLength: len }], bufferViews: views,
    accessors: [
      { bufferView: 0, componentType: 5126, count: nv, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5120, normalized: true, count: nv, type: 'VEC3' },
      { bufferView: 2, componentType: 5121, normalized: true, count: nv, type: 'VEC4' },
      { bufferView: 3, componentType: 5126, count: nv, type: 'VEC2' },
      { bufferView: 4, componentType: 5125, count: wall.length, type: 'SCALAR' },
      { bufferView: 5, componentType: 5125, count: roof.length, type: 'SCALAR' },
    ],
  };
  let text = JSON.stringify(json); text += ' '.repeat((4 - text.length % 4) % 4);
  const out = new Uint8Array(12 + 8 + text.length + 8 + len), dv = new DataView(out.buffer);
  [0x46546c67, 2, out.length, text.length, 0x4e4f534a].forEach((x, i) => dv.setUint32(i * 4, x, true));
  out.set(new TextEncoder().encode(text), 20);
  dv.setUint32(20 + text.length, len, true); dv.setUint32(24 + text.length, 0x004e4942, true);
  let o = 28 + text.length;
  for (const a of parts) { out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), o); o += a.byteLength; }
  return out;
}

export function createBuildings(scene) {
  const C = window.Cesium, cities = new Map(), cells = new Map(); // cells: "i,j" -> { list, model }
  let busy = false, clock = 0;
  // Simple daylight: sky light everywhere plus sun on the faces turned to it.
  const shader = new C.CustomShader({
    lightingModel: C.LightingModel.UNLIT,
    fragmentShaderText: `void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
      float sun = max(dot(normalize(fsInput.attributes.normalEC), czm_lightDirectionEC), 0.0);
      material.diffuse *= 0.5 + 0.6 * sun;
    }`,
  });

  function city(a) {
    if (!cities.has(a.id)) {
      const c = {}; cities.set(a.id, c);
      Promise.all([fetch(`/buildings/${a.id}.json`).then((r) => r.json()), fetch(`/buildings/${a.id}.bin`).then((r) => r.arrayBuffer())])
        .then(([index, buf]) => { c.index = index; c.data = new Uint16Array(buf); })
        .catch(() => setTimeout(() => cities.delete(a.id), 20000)); // retry later
    }
    return cities.get(a.id);
  }

  async function add(key, i, j, { index, data }) {
    const cell = { i, j }; cells.set(key, cell);
    const lat = i / 100, lon = j / 100, cos = Math.cos((lat + 0.005) * RAD), [first, count] = index[key];
    // Heights come from the same tiles as the drawn terrain, so buildings sit on it.
    await Promise.all([0, 0.01].flatMap((a) => [0, 0.01].map((b) => height(lat + a, lon + b))));
    const list = [];
    for (let n = first; n < first + count; n++) {
      const b = decode(data, n, cos);
      b.base = heightNow(lat + b.y / K, lon + b.x / (K * cos)) ?? 0;
      list.push(b);
    }
    const model = await C.Model.fromGltfAsync({
      // Cesium caches in-memory models by basePath; without a unique one, every cell shows the first cell's mesh.
      url: toGlb(list), basePath: `/buildings/cell/${key}/`, upAxis: C.Axis.Z, forwardAxis: C.Axis.X, shadows: C.ShadowMode.DISABLED, allowPicking: false, customShader: shader, environmentMapOptions: { enabled: false },
      modelMatrix: C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(lon, lat, 0)),
    });
    if (cells.get(key) !== cell) { model.destroy(); return; }
    cell.list = list; cell.cos = cos; cell.model = scene.primitives.add(model);
    if (import.meta.env.DEV) model.readyEvent.addEventListener(() => {
      const mid = C.Matrix4.multiplyByPoint(C.Matrix4.inverse(model.modelMatrix, new C.Matrix4()), model.boundingSphere.center, new C.Cartesian3());
      const lo = Math.min(...list.map((b) => b.base - 4)), hi = Math.max(...list.map((b) => b.base + b.h));
      if (Math.abs(mid.z - (lo + hi) / 2) > 1) console.error(`Building cell ${key} is drawing another cell's mesh`);
    });
  }

  function update(p, dt) {
    if ((clock += dt) < 0.12) return;
    clock = 0;
    for (const [key, c] of cells) {
      if (distance(p, { lat: c.i / 100 + 0.005, lon: c.j / 100 + 0.005 }) > NEAR * 1.35) { if (c.model) scene.primitives.remove(c.model); cells.delete(key); }
    }
    if (busy || p.alt - (heightNow(p.lat, p.lon) ?? 0) > 5000) return;
    // Look a little ahead, and load the nearest missing cell first
    const at = offset(p, Math.atan2(p.v[0], p.v[1]) / RAD, 1500);
    let best = null;
    for (const a of airports) {
      if (distance(p, a.ends[0]) > 45000) continue;
      const c = city(a);
      if (!c.index) continue;
      const ci = Math.floor(at.lat * 100), cj = Math.floor(at.lon * 100);
      for (let i = ci - 5; i <= ci + 5; i++) for (let j = cj - 5; j <= cj + 5; j++) {
        const key = `${i},${j}`;
        if (!c.index[key] || cells.has(key)) continue;
        const d = distance(at, { lat: i / 100 + 0.005, lon: j / 100 + 0.005 });
        if (d < NEAR && (!best || d < best.d)) best = { key, i, j, c, d };
      }
    }
    if (!best) return;
    busy = true;
    add(best.key, best.i, best.j, best.c).catch(() => cells.delete(best.key)).finally(() => { busy = false; });
  }

  /** Is the aircraft touching a building? */
  function collide(p) {
    const i = Math.floor(p.lat * 100), j = Math.floor(p.lon * 100), c = cells.get(`${i},${j}`);
    if (!c?.list) return false;
    const x = (p.lon - j / 100) * K * c.cos, y = (p.lat - i / 100) * K, z = p.alt - 2;
    return c.list.some((b) => hits(b, x, y, z));
  }
  const clear = () => { for (const c of cells.values()) if (c.model) scene.primitives.remove(c.model); cells.clear(); };
  return { update, collide, clear, cells, stats: () => ({ cells: cells.size, buildings: [...cells.values()].reduce((n, c) => n + (c.list?.length ?? 0), 0) }) };
}
