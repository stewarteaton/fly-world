# Rebuild src/airports.json from OurAirports CSVs (public domain):
#   python3 -I scripts/airports.py airports.csv runways.csv > src/airports.json
import csv, json, sys
CITY = {
 "MGGT": ("Guatemala City", "Guatemala"), "MGTK": ("Flores / Tikal", "Guatemala"),
 "MZBZ": ("Belize City", "Belize"), "MSSS": ("San Salvador", "El Salvador"),
 "MHLM": ("San Pedro Sula", "Honduras"), "MHTG": ("Tegucigalpa", "Honduras"),
 "MHLC": ("La Ceiba", "Honduras"), "MHRO": ("Roatán", "Honduras"),
 "MNMG": ("Managua", "Nicaragua"), "MRLB": ("Liberia", "Costa Rica"),
 "MROC": ("San José", "Costa Rica"), "MPBO": ("Bocas del Toro", "Panama"),
 "MPDA": ("David", "Panama"), "MPTO": ("Panama City", "Panama")}
FT = 0.3048
best = {}
for r in csv.DictReader(open(sys.argv[2], encoding="utf-8")):
    i = r["airport_ident"]
    if i in CITY and r["closed"] == "0" and (i not in best or int(r["length_ft"]) > int(best[i]["length_ft"])):
        best[i] = r
end = lambda r, p: {"name": r[p+"_ident"], "lat": round(float(r[p+"_latitude_deg"]), 6),
                    "lon": round(float(r[p+"_longitude_deg"]), 6), "elev": round(float(r[p+"_elevation_ft"])*FT, 1)}
out = [{"id": i, "city": c, "country": k, "width": round(int(best[i]["width_ft"])*FT),
        "ends": [end(best[i], "le"), end(best[i], "he")]} for i, (c, k) in CITY.items()]
print(json.dumps(out, ensure_ascii=False, indent=1))
