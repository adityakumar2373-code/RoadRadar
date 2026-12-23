"""Make an ODbL Bhubaneswar extract from a Geofabrik OSM PBF."""

import json, gzip, re, sys, math, os, osmium as o
from collections import defaultdict
from shapely.geometry import LineString, box, Polygon

root = "public/data/"
os.makedirs(root, exist_ok=True)
bounds = [85.74, 20.183, 85.927, 20.388]
extent = box(*bounds)


def inside(x, y):
    return bounds[0] <= x <= bounds[2] and bounds[1] <= y <= bounds[3]


def en(t):
    s = t.get("name:en") or t.get("name", "")
    return s if re.search("[a-zA-Z]", s) else ""


def num(t, k):
    n = re.search(r"^[0-9.]+", t.get(k, ""))
    try:
        return float(n[0]) if n else 0
    except ValueError:
        return 0


def save(file, obj):
    with gzip.open(root + file + ".bin", "wt", compresslevel=8) as f:
        json.dump(obj, f, separators=(",", ":"))


places = []
roads = []
land = []
objects = []
buildings = defaultdict(list)
pbf = sys.argv[1]
for n in o.FileProcessor(pbf, o.osm.NODE).with_filter(
    o.filter.KeyFilter(
        "place",
        "highway",
        "tourism",
        "amenity",
        "railway",
        "barrier",
        "leisure",
        "aeroway",
        "natural",
        "shop",
        "office",
    )
):
    x, y = round(n.lon, 6), round(n.lat, 6)
    if not inside(x, y):
        continue
    t = n.tags
    name = en(t)
    kind = (
        t.get("place")
        or t.get("amenity")
        or t.get("railway")
        or t.get("tourism")
        or t.get("shop")
        or t.get("leisure")
        or t.get("aeroway")
        or t.get("office")
    )
    if kind and name:
        places.append([name, kind, x, y])
    if (
        t.get("highway") in ["traffic_signals", "street_lamp"]
        or t.get("barrier") == "toll_booth"
        or t.get("natural") == "tree"
    ):
        objects.append([t.get("highway") or t.get("barrier") or "tree", x, y])
for w in (
    o.FileProcessor(pbf, o.osm.NODE | o.osm.WAY)
    .with_locations("sparse_mem_array")
    .with_filter(o.filter.EntityFilter(o.osm.WAY))
    .with_filter(
        o.filter.KeyFilter(
            "highway",
            "landuse",
            "building",
            "railway",
            "aeroway",
            "leisure",
            "water",
            "natural",
            "waterway",
            "amenity",
            "tourism",
            "shop",
        )
    )
):
    if len(w.nodes) < 2 or not w.nodes[0].location.valid():
        continue
    x, y = w.nodes[0].lon, w.nodes[0].lat
    if not inside(x, y) and (
        not w.tags.get("water") or not (85.55 < x < 86.1 and 20 < y < 20.59)
    ):
        continue
    t = w.tags
    name = en(t)
    c = [[round(n.lon, 6), round(n.lat, 6)] for n in w.nodes if n.location.valid()]
    if len(c) < 2:
        continue
    if not inside(x, y) and not LineString(c).intersects(extent):
        continue
    h = t.get("highway")
    if (
        h
        and h not in ("platform", "proposed", "construction", "abandoned", "bus_stop")
        and t.get("area") != "yes"
    ):
        if t.get("oneway") == "-1":
            c.reverse()
        one = (
            t.get("oneway") in ("yes", "true", "1", "-1")
            or (t.get("junction") == "roundabout" and t.get("oneway") != "no")
            or h == "motorway"
        )
        tags = {
            k: t[k]
            for k in [
                "access",
                "motor_vehicle",
                "motorcycle",
                "bicycle",
                "oneway:bicycle",
                "foot",
                "hgv",
                "bus",
                "junction",
                "toll",
                "surface",
                "layer",
                "service",
            ]
            if k in t
        }
        for k in ["bridge", "tunnel"]:
            if t.get(k) and t[k] != "no":
                tags[k] = True
        roads.append(
            [
                w.id,
                h,
                name,
                t.get("ref", ""),
                one,
                int(num(t, "lanes")),
                num(t, "maxspeed"),
                tags,
                c,
            ]
        )
        continue
    if name:
        kind = (
            t.get("amenity")
            or t.get("tourism")
            or t.get("shop")
            or t.get("leisure")
            or t.get("aeroway")
            or t.get("landuse")
        )
        if kind:
            p = LineString(c).centroid
            places.append([name, kind, round(p.x, 6), round(p.y, 6)])
    if t.get("building") and c[0] == c[-1] and len(c) > 3:
        height = num(t, "height") or num(t, "building:levels") * 3.2
        buildings[f"{math.floor(x*100)}-{math.floor(y*100)}"].append(
            [c, round(height, 1), t["building"], num(t, "min_height")]
        )
    elif t.get("railway") in ("rail", "light_rail") or t.get("aeroway") in (
        "runway",
        "taxiway",
    ):
        land.append([t.get("railway") or t.get("aeroway"), c, name])
    elif t.get("waterway") in ("river", "canal", "stream", "drain") and c[0] != c[-1]:
        land.append([t["waterway"], c, name])
    else:
        k = (
            t.get("leisure")
            or t.get("landuse")
            or t.get("natural")
            or t.get("amenity")
            or t.get("aeroway")
        )
        if t.get("water") or t.get("waterway") == "riverbank":
            k = "water"
        if (
            k
            and len(c) > 3
            and c[0] == c[-1]
            and k not in ("parking", "residential", "yes")
            and 1e-8 < Polygon(c).area < 0.2
        ):
            land.append([k, c, name])
print(
    "roads",
    len(roads),
    "places",
    len(places),
    "buildings",
    sum(map(len, buildings.values())),
    len(buildings),
    "land",
    len(land),
)
save(
    "city",
    dict(
        places=places,
        roads=roads,
        land=land,
        objects=objects,
        bounds=bounds,
        blocks=list(buildings),
    ),
)
for k, v in buildings.items():
    save(k, v)
