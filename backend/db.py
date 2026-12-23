"""Parameterised SQL shared by the API, history worker and model trainer."""

import os, time
from pathlib import Path
from dotenv import load_dotenv
from sqlalchemy import create_engine, text

base = Path(__file__).resolve().parent
load_dotenv(base.parent / ".env")
db = create_engine(
    os.getenv("DATABASE_URL") or "sqlite:///roadradar.sqlite", pool_pre_ping=True
)
history = os.getenv("ALLOW_HISTORY", "false").lower() == "true"


def now():
    return time.time_ns() // 1000000


def migrate():
    with db.begin() as c:
        for path in sorted((base / "migrations").glob("*.sql")):
            if "postgis" in path.name and c.dialect.name != "postgresql":
                continue
            for stmt in path.read_text().split(";"):
                if stmt.strip():
                    c.execute(text(stmt))


def query(sql, **args):
    with db.connect() as c:
        return [dict(row) for row in c.execute(text(sql), args).mappings()]


def record(d):
    if not history or not d.get("flows") or d["provider"] not in ("TomTom", "HERE"):
        return
    with db.begin() as c:
        c.execute(
            text(
                "INSERT INTO observations (ts,road,provider,speed,free,confidence,closed) VALUES (:timestamp,:id,:provider,:speed,:free,:confidence,:closed) ON CONFLICT (ts,road) DO NOTHING"
            ),
            [
                {**f, "provider": d["provider"], "closed": int(f["closed"])}
                for f in d["flows"]
            ],
        )


def prune():
    with db.begin() as c:
        c.execute(
            text("DELETE FROM reports WHERE ts<:limit"), {"limit": now() - 86400000}
        )
        c.execute(
            text("DELETE FROM observations WHERE ts<:limit"),
            {
                "limit": now()
                - 86400000 * max(1, int(os.getenv("RETENTION_DAYS", "14")))
            },
        )


def series(road, hours):
    if not history:
        return []
    return query(
        "SELECT ts,speed,free,provider,closed FROM observations WHERE road=:road AND ts>=:cut ORDER BY ts",
        road=road,
        cut=now() - 3600000 * hours,
    )


if __name__ == "__main__":
    migrate()
