# Fly World

**[Play it in your browser](https://fly.stewarteaton.dev)** (needs a keyboard)

A browser flight sim over real geography. Pick two of 14 Central American cities, take off, and fly between them over
real terrain, satellite imagery and 2.3 million real building footprints. No API keys needed.

![Flying over the Panama City waterfront](docs/screenshot.jpg)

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

## Data and credits

Terrain, imagery, buildings and airports all come from open or free sources. The game shows the required credits on
screen while you fly; keep them there. Full details and licences are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

- **Non-commercial only as it stands:** the Sentinel-2 imagery is licensed CC BY-NC-SA 4.0. To use the game
  commercially, change the imagery URL in `src/world.js` to a source you have licensed.
- **Real:** terrain, imagery, building footprints, and runway positions and lengths.
- **Estimated or made up:** the heights of most buildings (about 59,000 of 2.3 million are recorded, mostly in Panama
  City), building colours and windows, runway paint and clouds.
- **Not for real navigation.**

### Optional: sharper imagery

Get a free Esri key with basemap access at <https://location.arcgis.com>, copy `.env.example` to `.env.local`, paste the
key and restart `npm run dev`. Anyone who can open a hosted copy of the game can read the key, so restrict it to your
site's address before publishing.

### Rebuilding the data

`scripts/airports.py` rebuilds the airport list and `scripts/buildings.py` the building files. Usage is at the top of each.

## Licence

The code is [MIT](LICENSE). The building data, aircraft model and imagery keep their own licences, listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
