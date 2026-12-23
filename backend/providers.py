"""Match observed flow to the bundled OSM ways, never to arbitrary parallel roads."""

from functools import lru_cache
from datetime import datetime
import os, gzip, json, math, asyncio
import httpx
from shapely import LineString, Point, STRtree
from .db import base, now

bbox = "85.74,20.183,85.927,20.388"


def ms(d):
    if not d:
        return None
    return int(datetime.fromisoformat(d.replace("Z", "+00:00")).timestamp() * 1000)


def metric(p):
    return (p[0] * 104400, p[1] * 111320)


@lru_cache(maxsize=1)
def network():
    with gzip.open(base.parent / "public/data/city.bin") as f:
        roads = json.load(f)["roads"]
    lines = {
        r[0]: (LineString(list(map(metric, r[-1]))), r[4])
        for r in roads
        if r[1].split("_")[0]
        in ("motorway", "trunk", "primary", "secondary", "tertiary")
    }
    return lines, list(lines), STRtree([g for g, _ in lines.values()])


def matches(path):
    """Require orientation agreement and way coverage at three sample points."""
    if len(path) < 2:
        return []
    lines, ids, index = network()
    shape = LineString(list(map(metric, path)))
    if shape.length < 8:
        return []
    result = []
    for idx in index.query(shape, predicate="dwithin", distance=12):
        road_id = ids[idx]
        line, one = lines[road_id]
        if line.length < 6:
            continue
        pts = [line.interpolate(f, normalized=True) for f in (0.2, 0.5, 0.8)]
        if max(shape.distance(p) for p in pts) > 12:
            continue
        delta = shape.project(pts[-1]) - shape.project(pts[0])
        if (delta if one else abs(delta)) < 0.42 * line.length:
            continue
        result.append((road_id, shape.distance(pts[1])))
    return result


def flow(id, v, free, closed, confidence, stamp):
    if v is None or free is None or not 0 <= v < 250 or not 0 < free < 250:
        return None
    return dict(
        id=id,
        speed=round(v, 1),
        free=round(free, 1),
        closed=bool(closed),
        confidence=(
            confidence if confidence is not None and 0 <= confidence <= 1 else None
        ),
        timestamp=stamp,
    )


async def here(client, key):
    params = {"apiKey": key, "in": "bbox:" + bbox, "locationReferencing": "shape"}
    res = await client.get("https://data.traffic.hereapi.com/v7/flow", params=params)
    data = res.raise_for_status().json()
    stamp = ms(data.get("sourceUpdated"))
    if not stamp or not -30000 < now() - stamp < 300000:
        raise ValueError("Expired observations")
    best = {}
    for row in data.get("results", []):
        cur = row.get("currentFlow", {})
        if "speed" not in cur or "freeFlow" not in cur:
            continue
        for part in row["location"].get("shape", {}).get("links", []):
            path = [(p["lng"], p["lat"]) for p in part.get("points", [])]
            for id, error in matches(path):
                f = flow(
                    id,
                    cur["speed"] * 3.6,
                    cur["freeFlow"] * 3.6,
                    cur.get("traversability") == "closed",
                    cur.get("confidence"),
                    stamp,
                )
                if f and error < best.get(id, (math.inf, None))[0]:
                    best[id] = (error, f)
    return stamp, [f for _, f in best.values()]


async def probe(client, key, id, stamp):
    line = network()[0][id][0]
    p = line.interpolate(0.5, normalized=True)
    params = dict(
        key=key, point=f"{p.y/111320:.6f},{p.x/104400:.6f}", unit="KMPH", openLr="false"
    )
    r = await client.get(
        "https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/16/json",
        params=params,
    )
    d = r.raise_for_status().json()["flowSegmentData"]
    path = [(p["longitude"], p["latitude"]) for p in d["coordinates"]["coordinate"]]
    if id not in dict(matches(path)):
        return None
    return flow(
        id,
        d["currentSpeed"],
        d["freeFlowSpeed"],
        d.get("roadClosure", False),
        d.get("confidence"),
        stamp,
    )


async def incidents(client, key):
    fields = "{incidents{type,geometry{type,coordinates},properties{id,iconCategory,magnitudeOfDelay,events{description},startTime,endTime,delay,from,to}}}"
    r = await client.get(
        "https://api.tomtom.com/traffic/services/5/incidentDetails",
        params=dict(
            key=key,
            bbox=bbox,
            fields=fields,
            language="en-GB",
            timeValidityFilter="present",
        ),
    )
    result = []
    for obj in r.raise_for_status().json().get("incidents", []):
        p = obj["properties"]
        g = obj["geometry"]
        start = ms(p.get("startTime"))
        end = ms(p.get("endTime"))
        if (start and start > now()) or (end and end < now()):
            continue
        kind = {
            1: "Accident",
            2: "Weather",
            3: "Weather",
            4: "Weather",
            5: "Weather",
            6: "Traffic jam",
            7: "Diversion",
            8: "Road closure",
            9: "Construction",
            10: "Weather",
            11: "Waterlogging",
            14: "Breakdown",
        }.get(p["iconCategory"])
        if not kind or g["type"] not in ("LineString", "Point"):
            continue
        coord = g["coordinates"] if g["type"] == "Point" else g["coordinates"][0]
        delay = p.get("delay")
        result.append(
            dict(
                id="tt-" + str(p["id"]),
                kind=kind,
                name=p.get("from") or kind,
                coord=coord[:2],
                detail=", ".join(e["description"] for e in p.get("events", [])),
                severity={1: "Low", 2: "Moderate", 3: "High", 4: "High"}.get(
                    p.get("magnitudeOfDelay"), "Unknown"
                ),
                time=start,
                source="TomTom",
                delay=round(delay / 60) if delay is not None and delay >= 0 else None,
            )
        )
    return result


async def refresh():
    tt = os.getenv("TOMTOM_API_KEY")
    hk = os.getenv("HERE_API_KEY")
    d = dict(
        provider="HERE" if hk else "TomTom" if tt else "No provider",
        timestamp=now(),
        flows=[],
        incidents=[],
    )
    if not hk and not tt:
        return {**d, "issue": "No provider configured."}
    async with httpx.AsyncClient(timeout=9) as client:
        if tt:
            try:
                d["incidents"] = await incidents(client, tt)
            except (httpx.HTTPError, ValueError, KeyError, TypeError, IndexError):
                d["incidentWarning"] = "TomTom incidents unavailable."
        if hk:
            d["timestamp"], d["flows"] = await here(client, hk)
        else:
            ids = list(
                dict.fromkeys(
                    int(i)
                    for i in os.getenv(
                        "TOMTOM_ROADS", "218526247,218526245,279088748,300173739"
                    ).split(",")
                    if i.strip()
                )
            )[:12]
            rows = await asyncio.gather(
                *(probe(client, tt, i, d["timestamp"]) for i in ids),
                return_exceptions=True,
            )
            d["flows"] = [f for f in rows if isinstance(f, dict)]
        return d
