"""Match observed flow to the bundled OSM ways, never to arbitrary parallel roads."""

from functools import lru_cache
from datetime import datetime
import os, gzip, json, math, asyncio
import httpx
from shapely import LineString, Point, STRtree
from pathlib import Path
import time

base = Path(__file__).resolve().parent


def now():
    return time.time_ns() // 1_000_000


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


def closure_ways(lines):
    """Only accept a full, directed, close match on a one-way carriageway."""
    roads = network()[0]
    result = set()
    for line in lines:
        if len(line) < 2:
            continue
        shape = LineString(list(map(metric, line)))
        for road_id, offset in matches(line):
            road, one_way = roads[road_id]
            if not one_way or offset > 5 or road.length < 12:
                continue
            if shape.buffer(5).covers(road):
                result.add(road_id)
    return sorted(result)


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
    for row in data["results"]:
        cur = row.get("currentFlow", {})
        closed = cur.get("traversability") == "closed"
        if (
            (not closed and cur.get("speed") is None)
            or not cur.get("freeFlow")
            or cur.get("confidence") == 0
        ):
            continue
        for path in paths(row):
            for id, error in matches(path):
                f = flow(
                    id,
                    0 if closed else cur["speed"] * 3.6,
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
        0 if d.get("roadClosure") else d["currentSpeed"],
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
    for obj in r.raise_for_status().json()["incidents"]:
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
                end=end,
                source="TomTom",
                closedWays=(
                    closure_ways([g["coordinates"]])
                    if kind == "Road closure" and g["type"] == "LineString"
                    else []
                ),
                delay=round(delay / 60) if delay is not None and delay >= 0 else None,
            )
        )
    return result


def paths(row):
    line = []
    for part in row.get("location", {}).get("shape", {}).get("links", []):
        coords = [(p["lng"], p["lat"]) for p in part.get("points", [])]
        if not coords:
            continue
        if line and line[-1] != coords[0]:
            yield line
            line = []
        line.extend(coords[1:] if line else coords)
    if line:
        yield line


async def here_incidents(client, key):
    params = {"apiKey": key, "in": "bbox:" + bbox, "locationReferencing": "shape"}
    res = await client.get(
        "https://data.traffic.hereapi.com/v7/incidents", params=params
    )
    data = res.raise_for_status().json()
    stamp = ms(data.get("sourceUpdated"))
    if not stamp or not -30000 < now() - stamp < 300000:
        raise ValueError("Expired incidents")
    kinds = {
        "accident": "Accident",
        "construction": "Construction",
        "roadClosure": "Road closure",
        "congestion": "Traffic jam",
        "disabledVehicle": "Breakdown",
        "weather": "Weather",
        "plannedEvent": "Public event",
        "detour": "Diversion",
    }
    events = []
    for row in data["results"]:
        props = row["incidentDetails"]
        kind = (
            "Road closure"
            if props.get("roadClosed") is True
            else kinds.get(props.get("type"))
        )
        path = next(paths(row), [])
        start, end = ms(props.get("startTime")), ms(props.get("endTime"))
        if not path or not kind or (start and start > now()) or (end and end <= now()):
            continue
        desc = props.get("description") or {}
        events.append(
            dict(
                id="here-" + str(props["id"]),
                kind=kind,
                name=row["location"].get("description") or kind,
                coord=list(path[0]),
                detail=desc.get("value", "") if isinstance(desc, dict) else str(desc),
                severity={
                    "critical": "High",
                    "major": "High",
                    "minor": "Moderate",
                    "lowImpact": "Low",
                }.get(props.get("criticality"), "Unknown"),
                time=start,
                end=end,
                source="HERE",
                closedWays=closure_ways(paths(row)) if kind == "Road closure" else [],
                delay=None,
            )
        )
    return stamp, events


async def get_flows(client, hk, tt):
    if hk:
        return await here(client, hk)
    ids = list(
        dict.fromkeys(
            int(i)
            for i in os.getenv(
                "TOMTOM_ROADS", "218526247,218526245,279088748,300173739"
            ).split(",")
            if i.strip()
        )
    )[:12]
    stamp = now()
    rows = await asyncio.gather(
        *(probe(client, tt, i, stamp) for i in ids), return_exceptions=True
    )
    if not rows or all(isinstance(row, Exception) for row in rows):
        raise ValueError("No probe responses")
    return stamp, [f for f in rows if isinstance(f, dict)]


async def get_incidents(client, hk, tt):
    if tt:
        return now(), await incidents(client, tt)
    return await here_incidents(client, hk)


def unavailable(provider, service, exc):
    # Provider error bodies and request URLs can contain credentials.
    reason = "check provider availability"
    if isinstance(exc, httpx.HTTPStatusError):
        reason = {
            401: "check the API key",
            403: "check plan and region access",
            429: "provider quota reached",
        }.get(exc.response.status_code, reason)
    elif isinstance(exc, httpx.TimeoutException):
        reason = "provider timed out"
    elif isinstance(exc, ValueError) and str(exc).startswith("Expired"):
        reason = "provider data expired"
    return f"{provider} {service} unavailable · {reason}."


async def refresh():
    tt = os.getenv("TOMTOM_API_KEY")
    hk = os.getenv("HERE_API_KEY")
    d = dict(
        provider="HERE" if hk else "TomTom" if tt else "No provider",
        timestamp=0,
        flows=[],
        incidents=[],
    )
    if not hk and not tt:
        return {**d, "issue": "Traffic provider not configured."}
    async with httpx.AsyncClient(timeout=9) as client:
        speeds, events = await asyncio.gather(
            get_flows(client, hk, tt),
            get_incidents(client, hk, tt),
            return_exceptions=True,
        )
    if isinstance(speeds, Exception):
        d["issue"] = unavailable(d["provider"], "traffic", speeds)
    else:
        d["timestamp"], d["flows"] = speeds
    source = "TomTom" if tt else "HERE"
    if isinstance(events, Exception):
        d["incidentWarning"] = unavailable(source, "incidents", events)
    else:
        d["incidentProvider"] = source
        d["incidentTime"], d["incidents"] = events
    return d
