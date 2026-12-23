"""No network calls or external data credentials required."""

import uuid, pytest, os
from sqlalchemy import create_engine
from fastapi.testclient import TestClient
from backend import db, main, providers, analytics


@pytest.fixture
def client(tmp_path, monkeypatch):
    for name in ["TOMTOM_API_KEY", "HERE_API_KEY", "REDIS_URL"]:
        monkeypatch.delenv(name, raising=False)
    for name in ["MODERATOR_TOKEN", "GPS_WRITE_TOKEN", "GPS_READ_TOKEN"]:
        monkeypatch.setenv(name, name * 4)
    monkeypatch.setattr(main, "redis_url", None)
    monkeypatch.setattr(db, "history", False)
    engine = create_engine("sqlite:///" + str(tmp_path / "test.sqlite"))
    monkeypatch.setattr(db, "db", engine)
    main.rate.clear()
    with TestClient(main.app) as c:
        yield c
    engine.dispose()


def token(role):
    return {"Authorization": "Bearer " + os.getenv(role + "_TOKEN")}


def test_no_provider(client):
    assert client.get("/health").json()["ok"]
    data = client.get("/traffic").json()
    assert data["issue"] and not data["flows"]
    assert client.get("/history/1?hours=6").json()["samples"] == []
    assert client.get("/history/1?hours=24").json()["predictions"] == []
    assert client.get("/history/1?hours=100000").status_code == 422


def test_queue(client):
    body = dict(kind="Accident", detail="Unverified note", coord=[85.827, 20.295])
    assert client.post("/reports", json=body).status_code == 202
    assert client.post("/reports", json=body).status_code == 409
    assert client.get("/traffic").json()["incidents"] == []
    assert client.get("/moderation").status_code == 403
    mod = token("MODERATOR")
    report = client.get("/moderation", headers=mod).json()[0]
    assert (
        client.post(
            "/moderation/" + report["id"],
            headers=mod,
            json={
                "status": "verified",
                "public_note": "Lane obstructed",
                "severity": "High",
            },
        ).status_code
        == 200
    )
    d = client.get("/traffic")
    assert "Unverified note" not in d.text
    assert d.json()["incidents"][0]["detail"] == "Lane obstructed"


def test_limits(client):
    assert (
        client.post("/reports", json=dict(kind="Weather", coord=[0, 0])).status_code
        == 422
    )
    for i in range(7):
        r = client.post(
            "/reports", json=dict(kind="Weather", coord=[85.82 + i * 0.004, 20.304])
        )
    assert r.status_code == 429


def test_gps(client):
    read = token("GPS_READ")
    write = token("GPS_WRITE")
    f = dict(
        session=str(uuid.uuid4()),
        consent=True,
        type=2,
        coord=[85.83, 20.28],
        angle=20,
        speed=30,
        timestamp=db.now(),
    )
    assert client.post("/gps", headers=read, json=f).status_code == 403
    for update in [
        dict(consent=False),
        dict(consent=1),
        dict(timestamp=db.now() - 35000),
        dict(plate="test"),
    ]:
        assert (
            client.post("/gps", headers=write, json={**f, **update}).status_code == 422
        )
    assert client.post("/gps", headers=write, json=f).status_code == 200
    assert client.post("/gps", headers=write, json=f).status_code == 409
    assert client.get("/gps", headers=write).status_code == 403
    res = client.get("/gps", headers=read)
    assert res.headers["cache-control"] == "no-store"
    assert f["session"] not in res.text and res.json()[0]["id"].startswith("GPS-")
    assert client.request(
        "DELETE", "/gps", json={"session": f["session"]}, headers=write
    ).is_success
    assert client.get("/gps", headers=read).json() == []
    assert not db.query("SELECT * FROM observations")


def test_consented_storage_gate(client, monkeypatch):
    ts = db.now()
    d = {
        "provider": "TomTom",
        "flows": [
            dict(id=5, timestamp=ts, free=50, speed=25, confidence=0.91, closed=False)
        ],
    }
    db.record(d)
    assert not db.query("SELECT * FROM observations")
    monkeypatch.setattr(db, "history", True)
    db.record({**d, "provider": "Demo"})
    assert not db.query("SELECT * FROM observations")
    db.record(d)
    db.record(d)
    assert client.get("/timeline?hours=168").json()["times"] == [ts]
    assert client.get("/snapshot?at=" + str(ts)).json()["flows"][0]["id"] == 5
    assert len(client.get("/history/5?hours=24").json()["samples"]) == 1
    assert analytics.train(5) == []


def test_actual_map_match():
    lines, _, _ = providers.network()
    rid = 218526247
    line, one = lines[rid]
    points = [(x / 104400, y / 111320) for x, y in line.coords]
    assert rid in dict(providers.matches(points)) and one
    assert rid not in dict(providers.matches(points[::-1]))
    assert rid not in dict(providers.matches([[x + 0.01, y] for x, y in points]))


def test_stale(client, monkeypatch):
    monkeypatch.setattr(
        main, "snapshot", dict(timestamp=db.now() - 360000, flows=[dict(id=3)])
    )
    assert client.get("/traffic").json()["flows"] == []


def test_rankings(client):
    from backend.rankings import score

    assert client.get("/rankings").json()["cities"] == []
    entry = dict(location=dict(length=25000), currentFlow=dict(freeFlow=20, speed=10))
    from datetime import datetime, timezone

    assert (
        score(
            dict(sourceUpdated=datetime.now(timezone.utc).isoformat(), results=[entry])
        )["congestion"]
        == 50
    )
    assert score(dict(sourceUpdated="2000-01-01T00:00:00Z", results=[entry])) is None


def test_training_readiness(client, monkeypatch):
    monkeypatch.setenv("TRAIN_ROADS", "auto")
    assert client.get("/history/12").json()["readiness"] == {"enabled": False}
    assert analytics.training_roads() == []
    monkeypatch.setattr(db, "history", True)
    stamp = 1800000000100
    monkeypatch.setattr(db, "now", lambda: stamp + 1000)

    def observation(timestamp):
        return dict(
            id=12, timestamp=timestamp, free=40, speed=30, closed=False, confidence=0.8
        )

    db.record(
        dict(
            provider="HERE",
            flows=[observation(stamp - i * 300000) for i in range(2016)]
            + [observation(stamp - 1)],
        )
    )
    status = client.get("/history/12?hours=1").json()["readiness"]
    assert status["bins"] == status["minimum"] == 2016
    assert analytics.training_roads() == [12]
    db.record(dict(provider="TomTom", flows=[observation(stamp + 1)]))
    assert not analytics.training_roads()
    assert "Different providers" in analytics.readiness(12)["reason"]
