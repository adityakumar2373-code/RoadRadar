import math
from api import gps
from backend import live_store, online


def test_private_sessions(monkeypatch):
    monkeypatch.setattr(live_store, "credentials", lambda: True)
    data = {}

    def execute(commands):
        cmd, *args = commands[0]
        if cmd == "SET":
            name, row, unit, ttl = args
            assert unit == "PX" and ttl == 29000
            data[name] = row
        elif cmd == "MGET":
            return [[data.get(key) for key in args]]
        elif cmd == "DEL":
            data.pop(args[0], None)

    monkeypatch.setattr(live_store, "execute", execute)
    secret = "Bearer " + "1" * 64
    now = 100000
    body = b'{"lng":85,"lat":20,"type":2,"timestamp":99000,"accuracy":9,"consent":true,"plate":"private"}'
    run = gps.process
    monkeypatch.delenv("ENABLE_GPS", raising=False)
    assert run("POST", secret, body, now)[0] == 503
    monkeypatch.setenv("ENABLE_GPS", "true")
    assert run("POST", "", body, now)[0] == 401
    assert run("POST", secret, body.replace(b"true", b"false"), now)[0] == 400
    assert run("POST", secret, body, now + 30000)[0] == 400
    status, result = run("POST", secret, body, now)
    viewer = "Bearer " + result["viewer"]
    assert viewer != secret and status == 200
    assert run("GET", "Bearer " + "2" * 64, b"", now) == (200, [])
    assert run("GET", viewer, b"", now + 30000) == (200, [])
    run("DELETE", viewer, b"", now)
    fixes = run("GET", viewer, b"", now)[1]
    assert len(fixes) == 1 and fixes[0]["speed"] is None
    assert "plate" not in fixes[0] and "private" not in str(data)
    run("DELETE", secret, b"", now)
    assert run("GET", viewer, b"", now) == (200, [])


def test_forecast_validation():
    periodic = {i: 0.5 + 0.4 * math.sin(i * 2 * math.pi / 288) for i in range(2020)}
    assert online.forecast({i: 0.2 for i in periodic}, 2019) == []
    assert online.forecast(dict(list(periodic.items())[:2015]), 2014) == []
    assert online.forecast(periodic, 2021) == []
    predictions = online.forecast(periodic, 2019)
    assert [row["minutes"] for row in predictions] == [15, 30, 60]
    assert all(0 <= row["congestion"] <= 100 and row["mae"] < 1 for row in predictions)


def test_history_is_opt_in(monkeypatch):
    monkeypatch.setattr(live_store, "credentials", lambda: True)
    monkeypatch.delenv("ALLOW_HISTORY", raising=False)
    snap = dict(
        provider="TomTom",
        timestamp=3000000,
        flows=[dict(id=5, closed=False, speed=20, free=40, timestamp=3000000)],
    )
    online.attach(snap)
    assert "learning" not in snap
    monkeypatch.setenv("ALLOW_HISTORY", "true")

    def pipeline(commands):
        assert commands[0] == ["HSETNX", "rr:speed:TomTom:5", "10", 0.5]
        return [1, 1, ["10", "0.5"]]

    monkeypatch.setattr(live_store, "execute", pipeline)
    online.attach(snap)
    assert snap["learning"] == [dict(id=5, bins=1, minimum=2016, predictions=[])]
