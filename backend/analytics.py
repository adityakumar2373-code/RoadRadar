"""Optional forecasts. Only training from opt-in stored provider observations is supported."""

import json, math, statistics, os
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
from . import db

folder = Path(os.getenv("MODEL_DIR") or ".models")
ZONE = ZoneInfo("Asia/Kolkata")


MIN_BINS = 2016
BIN_MS = 300000
WINDOW_MS = 30 * 86400000


def training_roads():
    config = os.getenv("TRAIN_ROADS", "").strip()
    if not db.history:
        return []
    if config.lower() != "auto":
        return list(
            dict.fromkeys(
                int(i.strip()) for i in config.split(",") if i.strip().isdigit()
            )
        )[:10]
    stamp = db.now()
    # Both database engines use integer division for integer timestamps.
    return [
        row["road"]
        for row in db.query(
            """
        SELECT road, COUNT(DISTINCT ts / 300000) AS bins FROM observations
        WHERE ts>=:cut AND ts<=:stamp
        GROUP BY road
        HAVING COUNT(DISTINCT provider)=1 AND MIN(provider) IN ('HERE','TomTom')
          AND MAX(ts)>:recent AND COUNT(DISTINCT ts / 300000)>=:minimum
        ORDER BY bins DESC, road ASC LIMIT 10
    """,
            cut=stamp - WINDOW_MS,
            stamp=stamp,
            recent=stamp - BIN_MS,
            minimum=MIN_BINS,
        )
    ]


def readiness(road):
    if not db.history:
        return {"enabled": False}
    stamp = db.now()
    row = db.query(
        """
        SELECT COUNT(DISTINCT ts / 300000) AS bins,
        COUNT(DISTINCT provider) AS sources, MAX(ts) AS latest
        FROM observations WHERE road=:road AND ts>=:cut AND ts<=:stamp
    """,
        road=road,
        cut=stamp - WINDOW_MS,
        stamp=stamp,
    )[0]
    if row["sources"] > 1:
        reason = (
            "Different providers in the training window. A single source is required."
        )
    elif row["bins"] < MIN_BINS:
        reason = "Collecting observations. Missing intervals are skipped."
    elif stamp - row["latest"] >= BIN_MS:
        reason = "Waiting for a fresh speed observation."
    else:
        reason = (
            "History minimum met. Forecasts require a model that beats the baseline."
        )
    return dict(enabled=True, bins=row["bins"], minimum=MIN_BINS, reason=reason)


def profiles(rows):
    if len(rows) < 24:
        return None
    groups = defaultdict(list)
    loads = [100 * (1 - min(1, x["speed"] / x["free"])) for x in rows]
    for row, v in zip(rows, loads):
        groups[datetime.fromtimestamp(row["ts"] / 1000, ZONE).hour].append(v)
    if len(groups) < 6:
        return None
    peak = max(groups, key=lambda h: statistics.mean(groups[h]))
    change = statistics.mean(loads[-6:]) - statistics.mean(loads[-12:-6])
    return dict(
        peak=f"{peak:02d}:00",
        trend=(
            "Rising congestion"
            if change > 5
            else "Easing congestion" if change < -5 else "Stable congestion"
        ),
        anomaly=loads[-1]
        > statistics.mean(loads[:-1]) + max(15, 2.5 * statistics.pstdev(loads[:-1])),
    )


def frame(rows):
    import pandas as pd
    import numpy as np

    df = pd.DataFrame(rows)
    # Preserve actual time gaps. Never backfill the training target.
    idx = pd.to_datetime(df.ts, unit="ms", utc=True).dt.tz_convert("Asia/Kolkata")
    y = (
        pd.Series((100 * (1 - df.speed / df.free)).clip(0, 100).values, index=idx)
        .resample("5min")
        .mean()
    )
    phase = 2 * np.pi * y.index.hour / 24 + 2 * np.pi * y.index.minute / 1440
    return pd.DataFrame(
        dict(
            load=y,
            lag=y.shift(1),
            lag30=y.shift(6),
            hour_sin=np.sin(phase),
            hour_cos=np.cos(phase),
            weekday=y.index.dayofweek,
        )
    )


def train(road):
    if not db.history:
        raise ValueError("Observation retention is disabled.")
    rows = db.series(road, 24 * 30)
    if (
        len(rows) < MIN_BINS
        or {r["provider"] for r in rows} not in ({"HERE"}, {"TomTom"})
        or not 0 <= db.now() - rows[-1]["ts"] < 300000
    ):
        return []
    df = frame(rows)
    if (
        df["load"].count() < MIN_BINS
        or (df.index[-1] - df.index[0]).total_seconds() < 604500
    ):
        return []
    from xgboost import XGBRegressor
    from sklearn.metrics import mean_absolute_error

    folder.mkdir(parents=True, exist_ok=True)
    results = []
    for horizon in (15, 30, 60):
        step = horizon // 5
        clean = df.assign(target=df["load"].shift(-step)).dropna()
        if len(clean) < 1800:
            continue
        cut = int(0.8 * len(clean))
        before = clean.iloc[: cut - step]
        after = clean.iloc[cut:]
        model = XGBRegressor(
            n_estimators=90, max_depth=4, learning_rate=0.06, n_jobs=2, random_state=41
        )
        model.fit(before[df.columns], before.target)
        predicted = model.predict(after[df.columns]).clip(0, 100)
        score = float(mean_absolute_error(after.target, predicted))
        if score >= mean_absolute_error(after.target, after["load"]):
            continue
        model.get_booster().set_attr(
            mae=str(round(score, 2)),
            trained=str(db.now()),
            provider=rows[-1]["provider"],
        )
        path = folder / f"{road}-{horizon}.json"
        tmp = path.with_suffix(".tmp.json")
        model.save_model(tmp)
        tmp.replace(path)
        results.append(dict(minutes=horizon, mae=round(score, 2)))
    return results


def forecast(road, rows):
    if (
        not db.history
        or not rows
        or not 0 <= db.now() - rows[-1]["ts"] < 300000
        or {r["provider"] for r in rows[-100:]} not in ({"HERE"}, {"TomTom"})
    ):
        return []
    result = []
    for h in (15, 30, 60):
        path = folder / f"{road}-{h}.json"
        if not path.exists():
            continue
        try:
            from xgboost import XGBRegressor

            model = XGBRegressor(n_jobs=1)
            model.load_model(path)
            info = model.get_booster().attributes()
            if (
                db.now() - int(info["trained"]) > 7 * 86400000
                or info["provider"] != rows[-1]["provider"]
            ):
                continue
            X = frame(rows[-100:]).iloc[[-1]]
            if X.isna().any().any():
                continue
            y = float(model.predict(X)[0])
            if math.isfinite(y):
                result.append(
                    dict(
                        minutes=h,
                        congestion=round(max(0, min(100, y))),
                        mae=float(info["mae"]),
                    )
                )
        except (ValueError, ImportError, KeyError, RuntimeError, OSError):
            continue
    return result


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("road", type=int, help="OSM way ID")
    print(json.dumps(train(parser.parse_args().road)))
