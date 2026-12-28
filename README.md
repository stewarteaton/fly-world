# Fly World

Isthmus: a browser flight sim over the real geography of Central America. 14 airports, no API keys needed.

    npm install
    npm run dev      # then open the printed URL
    npm test         # flight model, airport and building data checks

Press H in flight for the controls.

## How it fits together

| File | Job |
| --- | --- |
| `src/physics.js` | Flight model, autopilot control loops, navigation maths. No browser code. |
| `src/elevation.js` | Terrain heights for drawing, collision and planning; flattens ground at runways. |
| `src/buildings.js` | 2.3 million building footprints as lit boxes, streamed around the aircraft, with collision. |
| `src/route.js` | Terrain profile, choice of landing runway, autopilot guidance. |
| `src/airports.js` | Airport list; every runway end knows its heading, length and opposite end. |
| `src/world.js` | Cesium globe, imagery, labels, aircraft, cameras. Uses `src/runways.js` and `src/clouds.js`. |
| `src/hud.js`, `src/sound.js`, `src/main.js` | Instruments, audio, menu and game loop. |

## Data and licences

- Elevation: [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/), about 30 m, open data with attribution.
- Imagery: [Sentinel-2 cloudless 2020](https://s2maps.eu) by EOX, 10 m per pixel. CC BY-NC-SA 4.0: **non-commercial use only**.
  To sell or monetise this, change the imagery URL in `src/world.js` to a source you have licensed.
- Buildings: [Overture Maps](https://overturemaps.org) 2026-12-16 (OpenStreetMap, Microsoft, Google), ODbL. Rebuild with `scripts/buildings.py`.
  Footprints are real. Heights are surveyed for about 59,000 buildings, mostly in Panama City; the rest are estimated from size.
- Optional sharper imagery: Esri World Imagery. Get a free key at <https://location.arcgis.com>, copy `.env.example`
  to `.env.local`, paste the key and restart `npm run dev`. The key is visible to anyone who can open the page, so
  restrict it to your own site address before publishing.
- Airports and runways: [OurAirports](https://ourairports.com/data/), public domain. Rebuild with `scripts/airports.py`.
- Engine and aircraft model: [CesiumJS](https://github.com/CesiumGS/cesium), Apache 2.0.

The satellite photo is real; runway paint, clouds, building colours and windows, and the fine ground grain seen up close are generated.
Not for real navigation.
