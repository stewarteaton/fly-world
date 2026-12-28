import { heightNow } from './elevation.js';
import { cart } from './cesium.js';

/** Returns an update function to call with the aircraft each frame. */
export function createClouds(scene) {
  const C = window.Cesium;
  // Fair-weather cumulus that follows the aircraft around on a fixed world grid
  const clouds = scene.primitives.add(new C.CloudCollection({ noiseDetail: 16 }));
  const CELL = 0.07, placed = new Map();
  const rand = (i, j, k) => { const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453; return s - Math.floor(s); };
  return function update(p) {
    const ci = Math.floor(p.lat / CELL), cj = Math.floor(p.lon / CELL), R = 5;
    for (const [key, { cloud, i, j }] of placed) {
      if (Math.abs(i - ci) > R || Math.abs(j - cj) > R) { clouds.remove(cloud); placed.delete(key); }
    }
    for (let i = ci - R; i <= ci + R; i++) for (let j = cj - R; j <= cj + R; j++) {
      const key = `${i},${j}`;
      if (placed.has(key) || rand(i, j, 1) > 0.42) continue;
      const lat = (i + rand(i, j, 2)) * CELL, lon = (j + rand(i, j, 3)) * CELL, ground = heightNow(lat, lon);
      if (ground === undefined) continue;
      const w = 900 + rand(i, j, 4) * 1500;
      placed.set(key, { i, j, cloud: clouds.add({
        position: cart({ lat, lon }, Math.max(1500, ground + 900) + rand(i, j, 5) * 500),
        scale: new C.Cartesian2(w, w * 0.42), maximumSize: new C.Cartesian3(30, 12, 14), slice: 0.35 + rand(i, j, 6) * 0.15, brightness: 1,
      }) });
    }
  };
}
