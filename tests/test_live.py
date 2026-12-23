"""Provider contract checks. Fixtures live only in tests, never in the application."""

import asyncio, json
from datetime import datetime, timezone
import httpx
from api import traffic
from backend import providers, analytics, db


def test_vercel_no_provider(monkeypatch):
    for name in ("HERE_API_KEY", "TOMTOM_API_KEY"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(traffic, "_expires", 0)
    monkeypatch.setattr(traffic, "_body", b"")
    body, ttl = traffic.snapshot()
    data = json.loads(body)
    assert data["issue"] and data["flows"] == data["incidents"] == []
    assert 0 < ttl <= 60


def test_independent_here_feeds(monkeypatch):
    monkeypatch.delenv("TOMTOM_API_KEY", raising=False)
    monkeypatch.setenv("HERE_API_KEY", "test-secret")
    line = providers.network()[0][218526247][0]
    points = [dict(lng=x / 104400, lat=y / 111320) for x, y in line.coords]
    loc = dict(description="Test way", shape={"links": [dict(points=points)]})
    row = dict(location=loc, currentFlow=dict(speed=5, freeFlow=15, confidence=0.8))
    event = dict(
        location=loc,
        incidentDetails={
            "id": 1,
            "type": "accident",
            "criticality": "major",
            "description": {"value": "Fixture"},
        },
    )
    status = {"flow": 200, "incidents": 200}
    times = dict.fromkeys(status, datetime.now(timezone.utc).isoformat())

    def mock(req):
        name = req.url.path.rsplit("/", 1)[-1]
        return httpx.Response(
            status[name],
            json={
                "sourceUpdated": times[name],
                "results": [row if name == "flow" else event],
            },
        )

    client = httpx.AsyncClient
    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kw: client(transport=httpx.MockTransport(mock), **kw),
    )

    def fetch():
        data = asyncio.run(providers.refresh())
        assert "test-secret" not in json.dumps(data)
        return data

    data = fetch()
    f = next(f for f in data["flows"] if f["id"] == 218526247)
    assert (f["speed"], f["free"]) == (18, 54)
    assert (
        data["incidentProvider"] == "HERE"
        and data["incidents"][0]["kind"] == "Accident"
    )
    row["currentFlow"].pop("speed")
    row["currentFlow"]["traversability"] = "closed"
    event["incidentDetails"]["roadClosed"] = True
    data = fetch()
    assert data["flows"][0]["closed"] and data["flows"][0]["speed"] == 0
    assert data["incidents"][0]["kind"] == "Road closure"
    status["flow"] = 403
    data = fetch()
    assert data["issue"] and not data["flows"] and data["incidents"]
    status["flow"] = 200
    times["incidents"] = "2001-01-01T00:00:00Z"
    data = fetch()
    assert data["incidentWarning"] and not data["incidents"] and data["flows"]


def test_no_forecast_without_observations(monkeypatch, tmp_path):
    monkeypatch.setattr(db, "history", True)
    monkeypatch.setattr(analytics, "folder", tmp_path)
    monkeypatch.setattr(db, "series", lambda *_: [])
    assert analytics.train(1) == []
    assert analytics.forecast(1, []) == []
    assert list(tmp_path.iterdir()) == []


def test_directed_closure_geometry(monkeypatch):
    from shapely import LineString, STRtree

    points = [(85.82, 20.27), (85.821, 20.27)]
    line = LineString(list(map(providers.metric, points)))
    roads = {1: (line, True), 2: (line, False)}
    monkeypatch.setattr(
        providers, "network", lambda: (roads, [1, 2], STRtree([line, line]))
    )
    assert providers.closure_ways([points]) == [1]
    assert providers.closure_ways([points[::-1]]) == []
    assert providers.closure_ways([points[:1]]) == []
    assert providers.closure_ways([[points[0], (85.82085, 20.27)]]) == []


def test_flow_tile_proxy(monkeypatch):
    from api import flow
    query = f"z=6&x=47&y=28&v={int(flow.time.time() // 120)}"
    monkeypatch.delenv("TOMTOM_API_KEY", raising=False)
    assert flow.fetch_tile(query) == (503, b"")
    monkeypatch.setenv("TOMTOM_API_KEY", "secret")
    for invalid in [query + "&key=other", query.replace("x=47", "x=1"), query.split("&v")[0]+"&v=0"]:
        assert flow.fetch_tile(invalid) == (400, b"")
    for status, body, expected in [(429, b"secret", 429), (403, b"secret", 502),
                                    (200, b"html", 502), (200, b"\x89PNG\r\n\x1a\n", 200)]:
        monkeypatch.setattr(flow.httpx, "get", lambda *a, **kw: httpx.Response(status, content=body))
        assert flow.fetch_tile(query) == (expected, body if expected == 200 else b"")
