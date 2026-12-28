"""Rebuild public/buildings/ from Overture Maps building footprints.
    pip install duckdb shapely numpy pyarrow && python scripts/buildings.py [AIRPORT_ID ...]
Each footprint becomes an oriented box: six uint16 per building (x, y within a 0.01 degree cell;
length, width, height in decimetres; angle), grouped by cell, with an index of cell -> [first, count].
"""
import json, math, pathlib, sys, time
import duckdb, numpy as np, shapely

RELEASE = "2026-12-16.0"
ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "public/buildings"
# City centre, when it is away from the airport
CENTRE = {"MGGT": (14.62, -90.52), "MSSS": (13.70, -89.20), "MHLM": (15.505, -88.025), "MHTG": (14.09, -87.20),
          "MZBZ": (17.497, -88.190), "MNMG": (12.13, -86.26), "MROC": (9.935, -84.085), "MRLB": (10.633, -85.437),
          "MPTO": (8.985, -79.525), "MHLC": (15.775, -86.79), "MPDA": (8.43, -82.43), "MGTK": (16.925, -89.89)}
K = 111195.0

def estimate_height(area, rnd):
    """Most footprints have no surveyed height, so guess from size: houses low, big sheds a little taller."""
    h = np.where(rnd < 0.62, 3.4, 6.2) + rnd * 0.8
    h = np.where(area > 250, 4.5 + rnd * 6, h)
    return np.where(area > 1500, 7 + rnd * 5, h)

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    db = duckdb.connect()
    db.execute("install httpfs; load httpfs; install spatial; load spatial; set s3_region='us-west-2'; set threads=4; set memory_limit='4GB'; set enable_object_cache=true")
    for a in json.loads((ROOT / "src/airports.json").read_text()):
        if sys.argv[1:] and a["id"] not in sys.argv[1:]:
            continue
        t0, (p, q) = time.time(), a["ends"]
        boxes = [((p["lat"] + q["lat"]) / 2, (p["lon"] + q["lon"]) / 2, 0.04)]
        if a["id"] in CENTRE: boxes.append((*CENTRE[a["id"]], 0.06))
        s, n = min(b[0] - b[2] for b in boxes), max(b[0] + b[2] for b in boxes)
        w, e = min(b[1] - b[2] for b in boxes), max(b[1] + b[2] for b in boxes)
        t = db.execute(f"""select ST_AsWKB(geometry)::blob g, height h, num_floors f
            from read_parquet('s3://overturemaps-us-west-2/release/{RELEASE}/theme=buildings/type=building/*')
            where bbox.xmin between {w} and {e} and bbox.ymin between {s} and {n}""").to_arrow_table()
        geom = shapely.from_wkb(t["g"].to_numpy(zero_copy_only=False))
        cos = math.cos(math.radians((s + n) / 2))
        m = shapely.transform(geom, lambda c: (c - [w, s]) * [K * cos, K])
        area = shapely.area(m)
        env = shapely.oriented_envelope(m)
        ok = (shapely.get_type_id(env) == 3) & (area > 12)
        env, area = env[ok], area[ok]
        height, floors = (t[c].to_numpy(zero_copy_only=False).astype(float)[ok] for c in "hf")
        c = shapely.get_coordinates(env).reshape(-1, 5, 2)
        mid, u, v = c[:, :4].mean(1), c[:, 1] - c[:, 0], c[:, 2] - c[:, 1]
        L, W, ang = np.hypot(*u.T), np.hypot(*v.T), np.arctan2(u[:, 1], u[:, 0]) % math.pi
        shrink = np.sqrt(np.clip(area / np.maximum(L * W, 1), 0.3, 1)); L, W = L * shrink, W * shrink
        rnd = np.random.default_rng(1).random(len(area))
        known = np.where(height > 0, height, floors * 3.2)
        H = np.clip(np.where(known > 0, known, estimate_height(area, rnd)), 2.5, 300)
        lon, lat = w + mid[:, 0] / (K * cos), s + mid[:, 1] / K
        # Keep the runway and its surroundings clear
        bx, by = (q["lon"] - p["lon"]) * K * cos, (q["lat"] - p["lat"]) * K; ln = math.hypot(bx, by)
        px, py = (lon - p["lon"]) * K * cos, (lat - p["lat"]) * K
        along, side = (px * bx + py * by) / ln, np.abs(px * by - py * bx) / ln
        keep = ~((side < a["width"] / 2 + 45 + np.maximum(L, W) / 2) & (along > -250) & (along < ln + 250))
        lon, lat, L, W, H, ang, known = (x[keep] for x in (lon, lat, L, W, H, ang, known))
        ci, cj = np.floor(lat * 100).astype(int), np.floor(lon * 100).astype(int)
        order = np.lexsort((cj, ci)); ci, cj = ci[order], cj[order]
        rec = np.stack([(lon[order] * 100 - cj) * 65535, (lat[order] * 100 - ci) * 65535, L[order] * 10, W[order] * 10, H[order] * 10, ang[order] / math.pi * 65535], 1)
        np.clip(rec, 0, 65535).astype("<u2").tofile(OUT / f"{a['id']}.bin")
        cells, first, count = np.unique(np.stack([ci, cj], 1), axis=0, return_index=True, return_counts=True)
        (OUT / f"{a['id']}.json").write_text(json.dumps({f"{i},{j}": [int(f), int(k)] for (i, j), f, k in zip(cells, first, count)}, separators=(",", ":")))
        print(f"{a['id']} {a['city']}: {len(lon)} buildings, {int((known > 0).sum())} with real heights, tallest {H.max():.0f} m, {time.time() - t0:.0f}s", flush=True)

main()
