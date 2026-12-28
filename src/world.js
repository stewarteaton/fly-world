// Cesium scene: globe, runways, labels, aircraft model and cameras.
import airports from './airports.json' with { type: 'json' };
import landmarks from './landmarks.json' with { type: 'json' };
import { heightGrid, heightNow, runwayFrame } from './elevation.js';
import { createBuildings } from './buildings.js';
import { bearing, offset, RAD } from './physics.js';

const C = window.Cesium;
const AMBER = C.Color.fromCssColorString('#ffb000');
const cart = (p, h = 0) => C.Cartesian3.fromDegrees(p.lon, p.lat, h);
const mid = (a) => ({ lat: (a.ends[0].lat + a.ends[1].lat) / 2, lon: (a.ends[0].lon + a.ends[1].lon) / 2 });

function grainTile() {
  const n = 256, c = Object.assign(document.createElement('canvas'), { width: n, height: n }), g = c.getContext('2d');
  const img = g.createImageData(n, n), sum = new Float32Array(n * n);
  for (const [cell, amp] of [[32, 0.3], [8, 0.35], [2, 0.35]]) { // wrapping value noise
    const m = n / cell, v = Float32Array.from({ length: m * m }, () => Math.random() * 2 - 1), fade = (t) => t * t * (3 - 2 * t);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = Math.floor(x / cell), j = Math.floor(y / cell), fx = fade(x / cell - i), fy = fade(y / cell - j), at = (a, b) => v[(b % m) * m + a % m];
      sum[y * n + x] += amp * ((at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy);
    }
  }
  sum.forEach((v, i) => { img.data.fill(v > 0 ? 235 : 10, i * 4, i * 4 + 3); img.data[i * 4 + 3] = Math.min(255, Math.abs(v) * 260); });
  g.putImageData(img, 0, 0);
  return c.toDataURL();
}

export async function createWorld(container, credits) {
  await Promise.all([document.fonts.load('14px B612'), document.fonts.load('bold 14px B612')]);
  const widget = new C.CesiumWidget(container, {
    baseLayer: false, creditContainer: credits, msaaSamples: 4, shouldAnimate: true,
    terrainProvider: new C.CustomHeightmapTerrainProvider({
      width: 65, height: 65, tilingScheme: new C.WebMercatorTilingScheme(),
      callback: (x, y, level) => heightGrid(x, y, level),
      credit: new C.Credit('Terrain: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank">Mapzen / AWS Terrain Tiles</a>', true),
    }),
  });
  const { scene, camera, clock } = widget, { globe } = scene;
  scene.screenSpaceCameraController.enableInputs = false;
  const imagery = scene.imageryLayers.addImageryProvider(new C.UrlTemplateImageryProvider({
    url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg',
    maximumLevel: 14,
    credit: new C.Credit('Imagery: <a href="https://s2maps.eu" target="_blank">Sentinel-2 cloudless</a> by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2020)', true),
  }));
  imagery.brightness = 1.35; imagery.gamma = 1.12; imagery.saturation = 1.08;
  // With a free ArcGIS key, switch to sub-metre Esri imagery close up. Sentinel-2 stays for the
  // distance because it has no clouds in it.
  const key = import.meta.env.VITE_ARCGIS_KEY;
  if (key) {
    scene.imageryLayers.add(new C.ImageryLayer(new C.UrlTemplateImageryProvider({
      url: `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=${encodeURIComponent(key)}`,
      maximumLevel: 19, credit: new C.Credit('Powered by <a href="https://www.esri.com" target="_blank">Esri</a>: Esri, Maxar, Earthstar Geographics, and the GIS User Community', true),
    }), { minimumTerrainLevel: 13, brightness: 1.28, gamma: 1.12, saturation: 1.08 }));
  } else // Sentinel-2 is 10 m per pixel, so add neutral grain up close to keep a sense of speed near the ground.
  scene.imageryLayers.add(new C.ImageryLayer(new C.UrlTemplateImageryProvider({ url: grainTile(), maximumLevel: 17 }), { minimumTerrainLevel: 14, alpha: 0.55 }));
  globe.baseColor = C.Color.fromCssColorString('#0b2233');
  globe.enableLighting = true;
  globe.depthTestAgainstTerrain = true;
  globe.preloadSiblings = true;
  globe.tileCacheSize = 400;

  widget.creditDisplay.addStaticCredit(new C.Credit('Buildings: <a href="https://overturemaps.org" target="_blank">Overture Maps</a>, © OpenStreetMap contributors, Microsoft, Google', true));
  const buildings = createBuildings(scene);

  // Labels
  const labels = scene.primitives.add(new C.LabelCollection({ scene }));
  const points = scene.primitives.add(new C.PointPrimitiveCollection());
  const addLabel = (text, p, h, far, color, bold) => labels.add({
    text, position: cart(p, h), font: `${bold ? 'bold ' : ''}28px B612`, scale: 0.5,
    fillColor: color, outlineColor: C.Color.BLACK.withAlpha(0.7), outlineWidth: 5, style: C.LabelStyle.FILL_AND_OUTLINE,
    verticalOrigin: C.VerticalOrigin.BOTTOM, horizontalOrigin: C.HorizontalOrigin.CENTER, pixelOffset: new C.Cartesian2(0, -10),
    distanceDisplayCondition: new C.DistanceDisplayCondition(0, far), translucencyByDistance: new C.NearFarScalar(far * 0.6, 1, far, 0.15),
    disableDepthTestDistance: 0,
  });
  for (const [name, lat, lon, h] of landmarks) {
    addLabel(name, { lat, lon }, h + 150, 90e3, C.Color.WHITE);
  }
  const pins = airports.map((a) => {
    const p = mid(a), h = a.ends[0].elev + 250;
    addLabel(a.city, p, h, 6e6, C.Color.WHITE, true);
    return points.add({ id: a.id, position: cart(p, h), pixelSize: 9, color: C.Color.WHITE, outlineColor: C.Color.BLACK.withAlpha(0.6), outlineWidth: 2, disableDepthTestDistance: Infinity });
  });

  // Runway edge lights, everywhere
  for (const a of airports) {
    const [p, q] = a.ends, hdg = bearing(p, q), { length } = runwayFrame(a.ends, q.lat, q.lon);
    for (let d = 0; d <= length; d += 60) for (const side of [-90, 90]) {
      const at = offset(offset(p, hdg, d), hdg + side, a.width / 2 + 2);
      points.add({
        position: cart(at, p.elev + (q.elev - p.elev) * d / length + 0.8), pixelSize: 3,
        color: d > length - 600 ? AMBER : C.Color.fromCssColorString('#fff3d0'),
        scaleByDistance: new C.NearFarScalar(200, 1.3, 9000, 0.5), distanceDisplayCondition: new C.DistanceDisplayCondition(0, 16000),
      });
    }
  }

  // Runway surface and paint, for the airports in play
  let runwayPrims = [];
  function quad(origin, hdg, d0, d1, s0, s1) {
    return [[d0, s0], [d1, s0], [d1, s1], [d0, s1]].map(([d, s]) => {
      const o = offset(offset(origin, hdg, d), hdg + 90, s); return cart(o);
    });
  }
  function layRunways(list) {
    runwayPrims.forEach((p) => scene.groundPrimitives.remove(p));
    runwayPrims = [];
    const paint = [], asphalt = [];
    const inst = (pts, color) => new C.GeometryInstance({
      geometry: new C.PolygonGeometry({ polygonHierarchy: new C.PolygonHierarchy(pts), vertexFormat: C.PerInstanceColorAppearance.FLAT_VERTEX_FORMAT }),
      attributes: { color: C.ColorGeometryInstanceAttribute.fromColor(color) },
    });
    const white = C.Color.fromCssColorString('#e8e6df'), tar = C.Color.fromCssColorString('#3a3b3d');
    for (const a of list) {
      const [p, q] = a.ends, hdg = bearing(p, q), { length } = runwayFrame(a.ends, q.lat, q.lon), half = a.width / 2;
      asphalt.push(inst(quad(p, hdg, -60, length + 60, -half - 4, half + 4), tar));
      for (let d = 120; d < length - 150; d += 60) paint.push(inst(quad(p, hdg, d, d + 32, -0.6, 0.6), white));
      for (const s of [-1, 1]) paint.push(inst(quad(p, hdg, 0, length, s * (half - 1) - 0.5, s * (half - 1) + 0.5), white));
      for (const [end, h] of [[p, hdg], [q, hdg + 180]]) {
        const bars = Math.floor((half - 4) / 3.6);
        for (let i = 0; i < bars; i++) for (const s of [-1, 1]) {
          const c = s * (3 + i * 3.6); paint.push(inst(quad(end, h, 8, 42, c - 0.9, c + 0.9), white));
        }
        for (const s of [-1, 1]) paint.push(inst(quad(end, h, 300, 350, s * 9 - 3, s * 9 + 3), white));
      }
    }
    for (const g of [asphalt, paint]) {
      runwayPrims.push(scene.groundPrimitives.add(new C.GroundPrimitive({
        geometryInstances: g, appearance: new C.PerInstanceColorAppearance({ flat: true, translucent: false }),
        classificationType: C.ClassificationType.TERRAIN,
      })));
    }
  }

  // Approach guide line
  const lines = scene.primitives.add(new C.PolylineCollection());
  function showApproach(end, inbound, slope) {
    lines.removeAll();
    const far = 12000, start = offset(end, inbound + 180, far);
    lines.add({
      positions: [cart(start, end.elev + far * Math.tan(slope * RAD)), cart(offset(end, inbound, 300), end.elev + 2)],
      width: 2, material: C.Material.fromType('PolylineDash', { color: AMBER.withAlpha(0.8), dashLength: 18 }),
    });
  }

  // Fair-weather cumulus that follows the aircraft around on a fixed world grid
  const clouds = scene.primitives.add(new C.CloudCollection({ noiseDetail: 16 }));
  const CELL = 0.07, placed = new Map();
  const rand = (i, j, k) => { const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453; return s - Math.floor(s); };
  function updateClouds(p) {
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
  }

  // Aircraft
  const model = scene.primitives.add(await C.Model.fromGltfAsync({ url: '/plane.glb', minimumPixelSize: 0, shadows: C.ShadowMode.DISABLED }));
  model.show = false;
  const ready = () => model.activeAnimations.addAll({ loop: C.ModelAnimationLoop.REPEAT, multiplier: 3 });
  if (model.ready) ready(); else model.readyEvent.addEventListener(ready);

  const enu = new C.Matrix4(), body = new C.Matrix4(), tmp = new C.Cartesian3();
  const toWorld = (v) => C.Matrix4.multiplyByPointAsVector(enu, new C.Cartesian3(...v), new C.Cartesian3());

  function placePlane(p) {
    C.Transforms.eastNorthUpToFixedFrame(cart(p, p.alt), undefined, enu);
    const { f, l, u } = p;
    C.Matrix4.fromArray([f[0], f[1], f[2], 0, l[0], l[1], l[2], 0, u[0], u[1], u[2], 0, 0, 0, 0, 1], 0, body);
    model.modelMatrix = C.Matrix4.multiply(enu, body, new C.Matrix4());
  }

  const look = { yaw: 0, pitch: 0, dist: 62 };
  let smooth = null;
  function follow(p, mode, dt) {
    placePlane(p);
    model.show = mode !== 'cockpit';
    const at = cart(p, p.alt);
    if (mode === 'cockpit') {
      const rot = C.Matrix3.fromQuaternion(C.Quaternion.fromAxisAngle(new C.Cartesian3(...p.u), -look.yaw));
      const dir = C.Matrix3.multiplyByVector(rot, new C.Cartesian3(...p.f), new C.Cartesian3());
      const d = toWorld([dir.x + p.u[0] * -look.pitch, dir.y + p.u[1] * -look.pitch, dir.z + p.u[2] * -look.pitch]);
      C.Cartesian3.normalize(d, d);
      const eye = toWorld([0, 1, 2].map((i) => p.f[i] * 6 + p.u[i] * 2));
      C.Cartesian3.add(at, eye, tmp);
      // Re-orthogonalise up against the look direction
      const up = toWorld(p.u), k = C.Cartesian3.dot(up, d);
      C.Cartesian3.subtract(up, C.Cartesian3.multiplyByScalar(d, k, new C.Cartesian3()), up);
      camera.setView({ destination: tmp, orientation: { direction: d, up: C.Cartesian3.normalize(up, up) } });
      return;
    }
    const heading = Math.atan2(p.f[0], p.f[1]), pitch = Math.asin(Math.max(-1, Math.min(1, p.f[2])));
    if (!smooth) smooth = { heading, pitch };
    const k = 1 - Math.exp(-dt * 2.5);
    smooth.heading += Math.atan2(Math.sin(heading - smooth.heading), Math.cos(heading - smooth.heading)) * k;
    smooth.pitch += (pitch * 0.6 - smooth.pitch) * k;
    const h = smooth.heading + look.yaw, e = Math.max(-1.4, Math.min(1.45, 0.2 - smooth.pitch + look.pitch));
    const off = [-Math.sin(h) * Math.cos(e) * look.dist, -Math.cos(h) * Math.cos(e) * look.dist, Math.sin(e) * look.dist];
    const floor = heightNow(p.lat, p.lon) ?? 0;
    off[2] = Math.max(off[2], floor + 3 - p.alt);
    const dest = C.Cartesian3.add(at, toWorld(off), new C.Cartesian3());
    const dir = toWorld([-off[0], -off[1], -off[2] + look.dist * 0.12]);
    C.Cartesian3.normalize(dir, dir);
    const up = toWorld([0, 0, 1]);
    C.Cartesian3.subtract(up, C.Cartesian3.multiplyByScalar(dir, C.Cartesian3.dot(up, dir), new C.Cartesian3()), up);
    camera.setView({ destination: dest, orientation: { direction: dir, up: C.Cartesian3.normalize(up, up) } });
  }

  function overview() {
    buildings.clear(); model.show = false; smooth = null; lines.removeAll();
    // Shifted west so the isthmus sits to the right of the menu panel
    camera.setView({ destination: C.Cartesian3.fromDegrees(-88.6, 2.6, 1.5e6), orientation: { heading: 0.1, pitch: -57 * RAD, roll: 0 } });
  }
  function setPins(from, to, visible) {
    pins.forEach((pin) => {
      pin.show = visible;
      const on = pin.id === from || pin.id === to;
      pin.color = on ? AMBER : C.Color.WHITE; pin.pixelSize = on ? 14 : 9;
    });
  }
  // Solar time at the given longitude, so sunset looks like sunset in both Guatemala and Panama.
  const setHour = (hour, lon = -86) => { clock.currentTime = C.JulianDate.fromDate(new Date(Date.UTC(2026, 1, 15, 0, 0) + (hour - lon / 15 + 0.23) * 3600e3)); };

  return {
    scene, buildings, look, follow, overview, setPins, setHour, layRunways, showApproach, updateClouds,
    toggleLabels: () => { labels.show = !labels.show; },
    resetCamera: () => { smooth = null; look.yaw = look.pitch = 0; look.dist = 62; },
    pick: (x, y) => scene.pick(new C.Cartesian2(x, y), 24, 24)?.id,
    waitForTiles: (ms) => new Promise((done) => {
      const t0 = performance.now();
      const id = setInterval(() => { const t = performance.now() - t0; if ((t > 700 && globe.tilesLoaded) || t > ms) { clearInterval(id); done(); } }, 150);
    }),
  };
}
