"""Shared state for serverless functions. No database credentials in clients."""

import os
import httpx


def credentials():
    for prefix in ("UPSTASH_REDIS_REST", "KV_REST_API"):
        url, token = os.getenv(prefix + "_URL", ""), os.getenv(prefix + "_TOKEN")
        if url.startswith("https://") and token:
            return url.rstrip("/"), token
    return None


def execute(commands):
    url, token = credentials()
    response = httpx.post(
        url + "/pipeline",
        headers={"Authorization": "Bearer " + token},
        json=commands,
        timeout=6,
    )
    response.raise_for_status()
    rows = response.json()
    if len(rows) != len(commands) or any("error" in row for row in rows):
        raise ValueError("Storage unavailable")
    return [row["result"] for row in rows]
