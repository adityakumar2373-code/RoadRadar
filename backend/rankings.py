"""Optional regional comparisons using a single provider, bounding-box size and time window."""

import asyncio, os, math, httpx
from . import providers, db

cities = {
    "Bhubaneswar": (85.837, 20.282),
    "Delhi": (77.209, 28.614),
    "Bengaluru": (77.5946, 12.9716),
    "Mumbai": (72.8777, 19.076),
    "Kolkata": (88.3639, 22.5726),
    "Hyderabad": (78.4867, 17.385),
    "Chennai": (80.2707, 13.0827),
    "Pune": (73.8567, 18.5204),
}


def score(data):
    stamp = providers.ms(data.get("sourceUpdated"))
    if not stamp or not -30000 < db.now() - stamp < 300000:
        return None
    length = loss = 0
    for item in data.get("results", []):
        f = item.get("currentFlow", {})
        m = item.get("location", {}).get("length", 0)
        if not m or not f.get("freeFlow") or f.get("speed") is None:
            continue
        length += m
        loss += m * (1 - max(0, min(1, f["speed"] / f["freeFlow"])))
    if length < 20000:
        return None
    return dict(
        time=stamp, congestion=round(100 * loss / length, 1), km=round(length / 1000)
    )


async def compare():
    key = os.getenv("HERE_API_KEY")
    if not key or os.getenv("ENABLE_RANKINGS") != "true":
        return []
    async with httpx.AsyncClient(timeout=8) as c:

        async def city(name, center):
            x, y = center
            a = 5 / (111.32 * math.cos(math.radians(y)))
            b = 5 / 111.32
            bbox = ",".join(f"{k:.5f}" for k in [x - a, y - b, x + a, y + b])
            r = await c.get(
                "https://data.traffic.hereapi.com/v7/flow",
                params={
                    "apiKey": key,
                    "in": "bbox:" + bbox,
                    "locationReferencing": "shape",
                },
            )
            item = score(r.raise_for_status().json())
            if item:
                return dict(name=name, coord=center, **item)

        values = await asyncio.gather(
            *(city(*p) for p in cities.items()), return_exceptions=True
        )
        return sorted(
            [v for v in values if isinstance(v, dict)], key=lambda v: -v["congestion"]
        )
