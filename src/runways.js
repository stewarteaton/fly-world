// Runway lights, painted surfaces and the approach guide line.
import airports from './airports.js';
import { offset, RAD } from './physics.js';
import { cart, AMBER } from './cesium.js';

export function createRunways(scene) {
  const C = window.Cesium, points = scene.primitives.add(new C.PointPrimitiveCollection());

  // Runway edge lights, everywhere
  for (const a of airports) {
    const [p, q] = a.ends, { heading: hdg, length } = p;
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
    return [[d0, s0], [d1, s0], [d1, s1], [d0, s1]].map(([d, s]) => cart(offset(offset(origin, hdg, d), hdg + 90, s)));
  }
  function lay(list) {
    runwayPrims.forEach((p) => scene.groundPrimitives.remove(p));
    runwayPrims = [];
    const paint = [], asphalt = [];
    const inst = (pts, color) => new C.GeometryInstance({
      geometry: new C.PolygonGeometry({ polygonHierarchy: new C.PolygonHierarchy(pts), vertexFormat: C.PerInstanceColorAppearance.FLAT_VERTEX_FORMAT }),
      attributes: { color: C.ColorGeometryInstanceAttribute.fromColor(color) },
    });
    const white = C.Color.fromCssColorString('#e8e6df'), tar = C.Color.fromCssColorString('#3a3b3d');
    for (const a of list) {
      const [p] = a.ends, { heading: hdg, length } = p, half = a.width / 2;
      asphalt.push(inst(quad(p, hdg, -60, length + 60, -half - 4, half + 4), tar));
      for (let d = 120; d < length - 150; d += 60) paint.push(inst(quad(p, hdg, d, d + 32, -0.6, 0.6), white));
      for (const s of [-1, 1]) paint.push(inst(quad(p, hdg, 0, length, s * (half - 1) - 0.5, s * (half - 1) + 0.5), white));
      for (const end of a.ends) {
        const bars = Math.floor((half - 4) / 3.6);
        for (let i = 0; i < bars; i++) for (const s of [-1, 1]) {
          const c = s * (3 + i * 3.6); paint.push(inst(quad(end, end.heading, 8, 42, c - 0.9, c + 0.9), white));
        }
        for (const s of [-1, 1]) paint.push(inst(quad(end, end.heading, 300, 350, s * 9 - 3, s * 9 + 3), white));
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
  function showApproach({ end, slope }) {
    lines.removeAll();
    const far = 12000, start = offset(end, end.heading + 180, far);
    lines.add({
      positions: [cart(start, end.elev + far * Math.tan(slope * RAD)), cart(offset(end, end.heading, 300), end.elev + 2)],
      width: 2, material: C.Material.fromType('PolylineDash', { color: AMBER.withAlpha(0.8), dashLength: 18 }),
    });
  }

  return { lay, showApproach, hideApproach: () => lines.removeAll() };
}
