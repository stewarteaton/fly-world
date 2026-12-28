import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { decode, hits, } from '../src/buildings.js';
import { runwayFrame } from '../src/elevation.js';
import airports from '../src/airports.json' with { type: 'json' };

test('collision uses the rotated footprint and the roof height', () => {
  const b = { x: 100, y: 100, hl: 30, hw: 5, h: 20, a: Math.PI / 2, base: 1000 };
  assert.ok(hits(b, 100, 125, 1010, 0));
  assert.ok(!hits(b, 125, 100, 1010, 0));
  assert.ok(!hits(b, 100, 100, 1021, 0));
});

for (const a of airports) {
  test(`${a.id} building data is intact and clear of the runway`, { skip: !existsSync(`public/buildings/${a.id}.json`) }, () => {
    const index = JSON.parse(readFileSync(`public/buildings/${a.id}.json`)), raw = readFileSync(`public/buildings/${a.id}.bin`);
    const data = new Uint16Array(raw.buffer, raw.byteOffset, raw.length / 2);
    let total = 0;
    for (const [key, [first, count]] of Object.entries(index)) {
      const [i, j] = key.split(',').map(Number), cos = Math.cos((i / 100 + 0.005) * Math.PI / 180);
      assert.equal(first, total); total += count;
      for (let n = first; n < first + count; n++) {
        const b = decode(data, n, cos), r = runwayFrame(a.ends, i / 100 + b.y / 111195, j / 100 + b.x / (111195 * cos));
        if (b.h < 2 || b.h > 300 || (r.along > 0 && r.along < r.length && Math.abs(r.side) < a.width / 2 + 40)) assert.fail(`bad building ${key} #${n}`);
      }
    }
    assert.equal(total * 12, raw.length);
    assert.ok(total > 300, `only ${total}`);
  });
}

test('tower bumps are removed in downtown Panama City and nowhere else', async () => {
  const { flattenTowers, tileX, tileY } = await import('../src/elevation.js');
  const bump = (lat, lon) => {
    const z = 13, x = tileX(lon, z), y = tileY(lat, z), h = new Float32Array(65536).fill(5);
    const at = Math.floor(y % 1 * 256) * 256 + Math.floor(x % 1 * 256); h[at] = 60;
    return flattenTowers(h, z, Math.floor(x), Math.floor(y))[at];
  };
  assert.equal(bump(8.985, -79.515), 5);
  assert.equal(bump(14.62, -90.52), 60);
});
