"""Same-origin TomTom relative flow tiles. Never forward credentials or upstream errors."""
import logging
import math
import os
import re
import time
from http.server import BaseHTTPRequestHandler
from urllib.parse import urlsplit

import httpx

logging.getLogger("httpx").setLevel(logging.WARNING)


def coordinates(query):
    match = re.fullmatch(r"z=([0-9]{1,2})&x=([0-9]{1,6})&y=([0-9]{1,6})&v=([0-9]{1,9})", query)
    if not match:
        return None
    z, x, y, version = map(int, match.groups())
    if not 6 <= z <= 16 or not 0 <= int(time.time() // 120) - version <= 3:
        return None
    n = 2 ** z
    def row(lat):
        return int(n * (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2)
    if int(248*n/360) <= x <= int(278*n/360) and row(38) <= y <= row(6):
        return z, x, y


def fetch_tile(query):
    tile = coordinates(query)
    if not tile:
        return 400, b""
    key = os.getenv("TOMTOM_API_KEY")
    if not key:
        return 503, b""
    z, x, y = tile
    try:
        response = httpx.get(
            f"https://api.tomtom.com/traffic/map/4/tile/flow/relative/{z}/{x}/{y}.png",
            params={"key": key, "tileSize": 512, "thickness": 2},
            timeout=7,
        )
        if response.status_code == 429:
            return 429, b""
        if response.status_code == 200 and response.content.startswith(b"\x89PNG\r\n\x1a\n"):
            return 200, response.content
    except httpx.HTTPError:
        pass
    return 502, b""


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        status, data = fetch_tile(urlsplit(self.path).query)
        self.send_response(status)
        self.send_header("Content-Type", "image/png")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "public, max-age=60, s-maxage=120" if data else "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)
