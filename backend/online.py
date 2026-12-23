"""Small per-road ridge models for Vercel. Only observed five-minute bins are used."""

import math
import os
from . import live_store

BIN = 300_000
MINIMUM = 2016
WINDOW = 14 * 288


def features(data, t):
    phase = 2 * math.pi * ((t + 66) % 288) / 288  # IST
    return [
        1.0,
        data[t],
        data[t - 1],
        data[t - 6],
        math.sin(phase),
        math.cos(phase),
        math.sin(2 * phase),
        math.cos(2 * phase),
    ]


def fit(rows):
    # Solve the small regularized normal equations with partial pivoting.
    size = len(rows[0][0])
    a = [[0.0] * (size + 1) for i in range(size)]
    for x, y in rows:
        for i, v in enumerate(x):
            for j, u in enumerate(x):
                a[i][j] += v * u
            a[i][-1] += v * y
    for i in range(1, size):
        a[i][i] += 0.1
    for i in range(size):
        pivot = max(range(i, size), key=lambda j: abs(a[j][i]))
        a[i], a[pivot] = a[pivot], a[i]
        a[i] = [v / a[i][i] for v in a[i]]
        for j in range(size):
            if j != i:
                a[j] = [v - a[j][i] * w for v, w in zip(a[j], a[i])]
    return [row[-1] for row in a]


def predict(weights, x):
    return min(1.0, max(0.0, sum(w * v for w, v in zip(weights, x))))


def forecast(data, latest):
    if len(data) < MINIMUM or any(latest - i not in data for i in (0, 1, 6)):
        return []
    out = []
    for step in (3, 6, 12):
        pairs = [
            (t, features(data, t), data[t + step])
            for t in sorted(data)
            if t - 1 in data
            and t - 6 in data
            and t + step in data
            and t + step <= latest
        ]
        if len(pairs) < 1800:
            continue
        test = pairs[int(len(pairs) * 0.8) :]
        model = fit([(x, y) for t, x, y in pairs if t + step < test[0][0]])
        error = sum(abs(predict(model, x) - y) for _, x, y in test)
        baseline = sum(abs(x[1] - y) for _, x, y in test)
        if error + 1e-7 < baseline:
            out.append(
                dict(
                    minutes=step * 5,
                    congestion=round(100 * predict(model, features(data, latest))),
                    mae=round(error * 100 / len(test), 1),
                )
            )
    return out


def attach(snapshot):
    if os.getenv("ALLOW_HISTORY") != "true" or not live_store.credentials():
        return
    if snapshot["provider"] not in ("TomTom", "HERE") or snapshot.get("issue"):
        return
    t = int(snapshot["timestamp"] // BIN)
    commands, ids = [], []
    for f in snapshot["flows"][:12]:
        if f["closed"] or f["free"] <= 0 or f["timestamp"] // BIN != t:
            continue
        ids.append(f["id"])
        name = f"rr:speed:{snapshot['provider']}:{f['id']}"
        # One entry per interval, kept for at most 14 days.
        commands.extend(
            [
                ["HSETNX", name, str(t), max(0.0, 1 - f["speed"] / f["free"])],
                ["EXPIRE", name, WINDOW * 300],
                ["HGETALL", name],
            ]
        )
    if not ids:
        return
    results = live_store.execute(commands)
    cleanup, stats = [], []
    for road, name_cmd, raw in zip(ids, commands[::3], results[2::3]):
        values = raw if isinstance(raw, dict) else dict(zip(raw[::2], raw[1::2]))
        expired = [k for k in values if int(k) <= t - WINDOW]
        if expired:
            cleanup.append(["HDEL", name_cmd[1], *expired])
        data = {int(k): float(v) for k, v in values.items() if t - WINDOW < int(k) <= t}
        stats.append(
            dict(
                id=road, bins=len(data), minimum=MINIMUM, predictions=forecast(data, t)
            )
        )
    if cleanup:
        live_store.execute(cleanup)
    snapshot["learning"] = stats
