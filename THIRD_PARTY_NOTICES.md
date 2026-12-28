# Third-party notices

These parts of the project belong to others and keep their own licences.

## Included in this repository

**Building data** (`public/buildings/`): derived from the [Overture Maps Foundation](https://overturemaps.org) buildings
theme, release 2026-12-16.0, for the areas around the 14 airports. Footprints were simplified to rectangles and missing
heights estimated. © OpenStreetMap contributors, Overture Maps Foundation, Microsoft, Google (Open Buildings).
Licensed under the [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/). If you share a
changed version of this data, it must stay under the ODbL.

**Aircraft model** (`public/plane.glb`): "Cesium Air" from [CesiumJS](https://github.com/CesiumGS/cesium),
© CesiumJS Contributors, [Apache License 2.0](licenses/Apache-2.0.txt). Changed here: the Cesium logos were removed and
"FLY WORLD" lettering added.

**Airports and runways** (`src/airports.json`): from [OurAirports](https://ourairports.com/data/), public domain.

## Loaded while the game runs

**Terrain**: [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/), by Mapzen / Tilezen, built from SRTM,
GMTED2010, ETOPO1 and other sources. See the [full attribution list](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).

**Satellite imagery**: [Sentinel-2 cloudless 2020](https://s2maps.eu) by EOX IT Services GmbH (contains modified
Copernicus Sentinel data 2020), [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Non-commercial use only.

**Optional close-up imagery**: Esri World Imagery, under the terms of your own Esri account. Powered by Esri: Esri, Maxar,
Earthstar Geographics, and the GIS User Community.

## Installed by npm

[CesiumJS](https://github.com/CesiumGS/cesium) (Apache 2.0), [B612](https://github.com/polarsys/b612) font by Airbus
(SIL Open Font License 1.1), [Vite](https://vite.dev) (MIT).
