"""Download Telluride's ski runs, lifts and peaks from OpenStreetMap for the trail map page.

    python tools/fetch_osm_map.py

Writes assets/telluride-ski-map.geojson. This is a one-off reference file for the site, not part
of the daily pipeline. The data is (c) OpenStreetMap contributors, available under the Open
Database License (ODbL); the trail map page credits it.
"""
import json
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

BBOX = (37.89, -107.89, 37.975, -107.76)   # south, west, north, east: the ski area and the town
URL = "https://overpass-api.de/api/interpreter"
OUT = Path(__file__).resolve().parent.parent / "assets" / "telluride-ski-map.geojson"
LIFT_TYPES = {"chair_lift", "gondola", "mixed_lift", "platter", "t-bar", "j-bar", "drag_lift", "rope_tow", "magic_carpet", "cable_car"}


def query():
    b = "(%s,%s,%s,%s)" % BBOX
    q = ("[out:json][timeout:90];("
         'way["piste:type"="downhill"]' + b + ";"
         'way["aerialway"]' + b + ";"
         'node["natural"="peak"]["name"]' + b + ";"
         ");out geom tags;")
    req = urllib.request.Request(URL, data=urllib.parse.urlencode({"data": q}).encode(),
                                 headers={"User-Agent": "telluride-tracker-map/1.0"})
    with urllib.request.urlopen(req, timeout=120) as resp:
        return json.load(resp)


def pt(p):
    return [round(p["lon"], 5), round(p["lat"], 5)]


def convert(osm):
    features = []
    for e in osm["elements"]:
        tags = e.get("tags", {})
        if e["type"] == "node":
            features.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": pt(e)},
                             "properties": {"id": "node/%d" % e["id"], "kind": "peak", "name": tags.get("name"),
                                            "ele": tags.get("ele")}})
            continue
        coords = [pt(p) for p in e.get("geometry", [])]
        if len(coords) < 2:
            continue
        name = tags.get("name") or tags.get("piste:name")
        if tags.get("piste:type") == "downhill":
            closed = coords[0] == coords[-1] and len(coords) > 3
            is_area = closed and tags.get("area") != "no"
            geom = {"type": "Polygon", "coordinates": [coords]} if is_area else {"type": "LineString", "coordinates": coords}
            features.append({"type": "Feature", "geometry": geom,
                             "properties": {"id": "way/%d" % e["id"], "kind": "run", "name": name,
                                            "difficulty": tags.get("piste:difficulty"), "grooming": tags.get("piste:grooming"),
                                            "area": is_area}})
        elif tags.get("aerialway") in LIFT_TYPES:
            features.append({"type": "Feature", "geometry": {"type": "LineString", "coordinates": coords},
                             "properties": {"id": "way/%d" % e["id"], "kind": "lift", "name": name,
                                            "aerialway": tags.get("aerialway")}})
    features.sort(key=lambda f: (f["properties"]["kind"], f["properties"]["name"] or "", f["properties"]["id"]))
    return {"type": "FeatureCollection",
            "properties": {"source": "OpenStreetMap via the Overpass API", "license": "ODbL 1.0",
                           "attribution": "© OpenStreetMap contributors", "bbox": list(BBOX),
                           "retrieved": datetime.now(timezone.utc).strftime("%Y-%m-%d")},
            "features": features}


def main():
    data = convert(query())
    OUT.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")
    kinds = {}
    for f in data["features"]:
        kinds[f["properties"]["kind"]] = kinds.get(f["properties"]["kind"], 0) + 1
    print("wrote", OUT, kinds, "%.0f KB" % (OUT.stat().st_size / 1024))


if __name__ == "__main__":
    main()
