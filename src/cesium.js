// Shared Cesium shorthands. Cesium itself is loaded by a script tag in index.html.
const C = window.Cesium;
export const AMBER = C.Color.fromCssColorString('#ffb000');
export const cart = (p, h = 0) => C.Cartesian3.fromDegrees(p.lon, p.lat, h);
