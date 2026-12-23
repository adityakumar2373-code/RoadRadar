"""Vercel request handler. Public road conditions and optional aggregate forecasts."""

import asyncio, json, logging, threading, time, sys
from http.server import BaseHTTPRequestHandler
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend import providers, live_store, online
import os

logging.getLogger("httpx").setLevel(logging.WARNING)
_lock = threading.Lock()
_expires = 0
_body = b""


def snapshot():
    global _body, _expires
    with _lock:
        if time.monotonic() >= _expires:
            try:
                result = asyncio.run(providers.refresh())
                result["sharing"] = bool(
                    live_store.credentials() and os.getenv("ENABLE_GPS") == "true"
                )
                try:
                    online.attach(result)
                except Exception:
                    result["learningError"] = True
                _body = json.dumps(
                    result, allow_nan=False, separators=(",", ":")
                ).encode()
                ttl = 60 if result.get("issue") else 120
            except Exception:
                _body = b'{"issue":"Traffic service unavailable.","flows":[],"incidents":[]}'
                ttl = 60
            _expires = time.monotonic() + ttl
        return _body, max(1, int(_expires - time.monotonic()))


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if "?" in self.path:
            self.send_error(400)
            return
        body, ttl = snapshot()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Vercel-CDN-Cache-Control", f"public, s-maxage={ttl}")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
