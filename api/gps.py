"""Short-lived private GPS sharing. The read capability cannot update a fix."""

import os
import hashlib
import json
import math
import re
import sys
import time
from http.server import BaseHTTPRequestHandler
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend import live_store


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def key(code):
    return "rr:fix:" + digest(code)


def validate(row, now):
    def number(name, low, high, optional=False):
        v = row.get(name)
        if v is None and optional:
            return None
        if type(v) not in (int, float) or not math.isfinite(v) or not low <= v <= high:
            raise ValueError()
        return v

    if row.get("consent") is not True or type(row.get("type")) is not int:
        raise ValueError()
    angle = number("angle", 0, 359.99999999, True)
    return dict(
        coord=[number("lng", -180, 180), number("lat", -84, 84)],
        type=number("type", 0, 16),
        authorized=True,
        speed=number("speed", 0, 230, True),
        angle=angle or 0,
        headingKnown=angle is not None,
        accuracy=number("accuracy", 0, 100),
        timestamp=number("timestamp", now - 29999, now + 5000),
        color=0,
    )


def process(method, auth, body, now):
    if not live_store.credentials() or os.getenv("ENABLE_GPS") != "true":
        return 503, {}
    if not re.fullmatch(r"Bearer [a-f0-9]{64}(,[a-f0-9]{64}){0,9}", auth):
        return 401, {}
    codes = list(dict.fromkeys(auth[7:].split(",")))
    if method == "GET":
        values = live_store.execute([["MGET", *map(key, codes)]])[0]
        result = []
        for code, value in zip(codes, values):
            if value:
                row = json.loads(value)
                if -5000 <= now - row["timestamp"] < 30000:
                    result.append(dict(row, id="GPS-" + digest(code)[:12]))
        return 200, result
    if len(codes) != 1:
        return 400, {}
    viewer = digest(codes[0])
    name = key(viewer)
    if method == "DELETE":
        live_store.execute([["DEL", name]])
        return 200, {}
    try:
        row = validate(json.loads(body), now)
    except (AttributeError, ValueError, TypeError, OverflowError):
        return 400, {}
    ttl = min(30000, int(row["timestamp"] + 30000 - now))
    live_store.execute([["SET", name, json.dumps(row), "PX", ttl]])
    return 200, {"viewer": viewer}


class handler(BaseHTTPRequestHandler):
    def run_request(self):
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not 0 <= size <= 1024 or "?" in self.path:
                status, result = 400, {}
            else:
                status, result = process(
                    self.command,
                    self.headers.get("Authorization", ""),
                    self.rfile.read(size) if size else b"",
                    int(time.time() * 1000),
                )
        except Exception:
            status, result = 503, {}
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "private, no-store")
        self.end_headers()
        self.wfile.write(json.dumps(result).encode())

    do_GET = do_POST = do_DELETE = run_request
