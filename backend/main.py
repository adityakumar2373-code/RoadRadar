"""RoadRadar API. No simulation inputs enter the API or training database."""

import asyncio, os, secrets, json, logging, hmac, hashlib, uuid, math
from typing import Literal, Annotated
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, Request, Depends
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.responses import StreamingResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, Field, ConfigDict, StrictBool, model_validator
from sqlalchemy import text
from redis.asyncio import Redis
from . import db, providers, analytics
from .db import now

logging.getLogger("httpx").setLevel(logging.WARNING)
log = logging.getLogger("roadradar")
interval = max(60, min(300, int(os.getenv("TRAFFIC_INTERVAL", "180"))))
redis_url = os.getenv("REDIS_URL")
cache = None
snapshot = {}
rate = {}
gps = {}
gate = asyncio.Lock()


def empty(message):
    return dict(
        provider="Unavailable", timestamp=0, flows=[], incidents=[], issue=message
    )


async def refresh_loop():
    global snapshot
    upkeep = 0
    while True:
        try:
            if cache and (saved := await cache.get("rr:current")):
                snapshot = json.loads(saved)
            elif not cache or await cache.set("rr:collect", "1", ex=interval, nx=True):
                try:
                    snapshot = await asyncio.wait_for(providers.refresh(), timeout=33)
                except Exception:
                    snapshot = empty(
                        "Provider unavailable. Check provider access and quota."
                    )
                    log.warning(
                        "Observation request failed. Credentials and requests omitted."
                    )
                if cache:
                    await cache.set("rr:current", json.dumps(snapshot), ex=interval - 2)
                await asyncio.to_thread(db.record, snapshot)
            if now() > upkeep:
                await asyncio.to_thread(db.prune)
                upkeep = now() + 3600000
        except Exception:
            log.error("Traffic collection or persistence failed.")
        await asyncio.sleep(5 if cache else interval)


async def training_loop():
    """Opt-in, bounded CPU work. Run in one collector process only."""
    while db.history and os.getenv("TRAIN_ROADS", "").strip():
        try:
            roads = await asyncio.to_thread(analytics.training_roads)
        except Exception:
            log.error("Could not query training candidates. Retrying in 10 minutes.")
            await asyncio.sleep(600)
            continue
        for road in roads:
            try:
                result = await asyncio.to_thread(analytics.train, road)
                log.info(
                    "Training check for OSM way %s accepted %s models",
                    road,
                    len(result),
                )
            except ImportError:
                log.error("Install backend/ml-requirements.txt to enable training.")
                return
            except Exception:
                log.error("Training failed for OSM way %s.", road)
        await asyncio.sleep(86400)


@asynccontextmanager
async def lifespan(app):
    global cache, snapshot
    db.migrate()
    if redis_url:
        cache = Redis.from_url(redis_url, decode_responses=True, socket_timeout=3)
        await cache.ping()
    snapshot = empty("Waiting for traffic provider.")
    task = asyncio.create_task(refresh_loop())
    trainer = asyncio.create_task(training_loop())
    try:
        yield
    finally:
        task.cancel()
        trainer.cancel()
        await asyncio.gather(task, trainer, return_exceptions=True)
        if cache:
            await cache.aclose()
        gps.clear()
        if clear_timer:
            clear_timer.cancel()


app = FastAPI(title="RoadRadar services", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        v.strip()
        for v in os.getenv(
            "ALLOWED_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173,http://127.0.0.1:4173",
        ).split(",")
    ],
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.exception_handler(RequestValidationError)
async def validation_error(request, exc):
    return JSONResponse(
        status_code=422,
        content={"detail": "Invalid input. Check field types and bounds."},
    )


@app.middleware("http")
async def no_store(request, call_next):
    r = await call_next(request)
    r.headers["Cache-Control"] = "no-store"
    r.headers["X-Content-Type-Options"] = "nosniff"
    return r


bearer = HTTPBearer(auto_error=False)


def auth(role):
    def require(c: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]):
        token = os.getenv(role, "")
        if len(token) < 24:
            raise HTTPException(503, "Service not configured")
        if not c or not secrets.compare_digest(c.credentials.encode(), token.encode()):
            raise HTTPException(403, "Access denied")
        if any(
            os.getenv(r) == token
            for r in ("MODERATOR_TOKEN", "GPS_READ_TOKEN", "GPS_WRITE_TOKEN")
            if r != role
        ):
            raise HTTPException(503, "Separate tokens required")
        return token

    return require


@app.get("/health")
def health():
    return dict(
        ok=bool(db.query("SELECT 1")),
        provider=snapshot.get("provider"),
        history=db.history,
        interval=interval,
    )


def current():
    d = snapshot.copy()
    if not d or now() - d.get("timestamp", 0) > 300000:
        d.update(flows=[], timestamp=0, issue=d.get("issue") or "Expired observations.")
    if now() - d.get("incidentTime", 0) >= 300000:
        d.update(
            incidents=[],
            incidentProvider="",
            incidentWarning=d.get("incidentWarning") or "No current incident feed.",
        )
    else:
        d["incidents"] = [
            i for i in d.get("incidents", []) if not i.get("end") or i["end"] > now()
        ]
    verified = db.query(
        "SELECT id,ts,lon,lat,kind,public_note,severity FROM reports WHERE status='verified' AND ts>=:cut ORDER BY ts DESC LIMIT 200",
        cut=now() - 21600000,
    )
    extra = [
        dict(
            id=r["id"],
            time=r["ts"],
            coord=[r["lon"], r["lat"]],
            name="Bhubaneswar",
            kind=r["kind"],
            source="Community · verified",
            severity=r["severity"],
            delay=None,
            detail=r["public_note"],
        )
        for r in verified
    ]
    d["incidents"] = d.get("incidents", []) + extra
    return d


app.get("/traffic")(current)


@app.get("/stream")
async def stream(request: Request):
    async def events():
        last = None
        while not await request.is_disconnected():
            d = await asyncio.to_thread(current)
            key = (
                d["timestamp"],
                d.get("issue"),
                d.get("incidentTime"),
                d.get("incidentWarning"),
                [i["id"] for i in d["incidents"]],
            )
            if key != last:
                yield "data: " + json.dumps(d, separators=(",", ":")) + "\n\n"
            else:
                yield ": heartbeat\n\n"
            last = key
            await asyncio.sleep(12)

    return StreamingResponse(
        events(), media_type="text/event-stream", headers={"X-Accel-Buffering": "no"}
    )


@app.get("/history/{road}")
def history(road: int, hours: Literal["1", "6", "24", "168"] = "1"):
    rows = db.series(road, int(hours))
    return dict(
        samples=rows,
        trends=analytics.profiles(rows),
        readiness=analytics.readiness(road),
        predictions=analytics.forecast(road, rows),
    )


@app.get("/timeline")
def timeline(hours: Literal["1", "6", "24", "168"] = "1"):
    rows = (
        db.query(
            "SELECT DISTINCT ts FROM observations WHERE ts>=:cut ORDER BY ts",
            cut=now() - int(hours) * 3600000,
        )
        if db.history
        else []
    )
    return {"times": [r["ts"] for r in rows]}


@app.get("/snapshot")
def replay(at: int):
    if not db.history:
        return {"flows": []}
    return {
        "flows": db.query(
            "SELECT road AS id,speed,free,confidence,closed,ts AS timestamp,provider FROM observations WHERE ts=:at",
            at=at,
        )
    }


class StrictModel(BaseModel):
    model_config = ConfigDict(
        extra="forbid", allow_inf_nan=False, str_strip_whitespace=True
    )


class Report(StrictModel):
    kind: Literal[
        "Accident",
        "Construction",
        "Traffic jam",
        "Breakdown",
        "Road closure",
        "Waterlogging",
        "Diversion",
        "Public event",
        "Weather",
    ]
    coord: tuple[
        Annotated[float, Field(ge=85.74, le=85.927)],
        Annotated[float, Field(ge=20.183, le=20.388)],
    ]
    detail: str = Field(default="", max_length=280)


class Decision(StrictModel):
    status: Literal["verified", "rejected"]
    public_note: str = Field(min_length=3, max_length=180)
    severity: Literal["Low", "Moderate", "High"]


def add_report(r):
    x, y = r.coord
    with db.db.begin() as c:
        params = dict(x=x, y=y, cut=now() - 3600000, kind=r.kind)
        q = "SELECT lon,lat FROM reports WHERE status!='rejected' AND ts>=:cut AND kind=:kind"
        if c.dialect.name == "postgresql":
            c.execute(text("LOCK TABLE reports IN SHARE ROW EXCLUSIVE MODE"))
            q += " AND ST_DWithin(location,ST_SetSRID(ST_MakePoint(:x,:y),4326)::geography,145)"
        else:
            c.execute(text("BEGIN IMMEDIATE"))
        if any(
            math.hypot((a - x) * 104400, (b - y) * 111320) < 140
            for a, b in c.execute(text(q), params)
        ):
            raise HTTPException(409, "Similar report nearby")
        c.execute(
            text(
                "INSERT INTO reports (id,ts,lon,lat,kind,detail,status,public_note,severity) VALUES(:id,:ts,:x,:y,:kind,:detail,'pending','','')"
            ),
            dict(
                id=str(uuid.uuid4()), ts=now(), x=x, y=y, kind=r.kind, detail=r.detail
            ),
        )
    return {"status": "pending"}


@app.post("/reports", status_code=202)
async def report(r: Report, request: Request):
    key = (
        "rr:limit:"
        + hashlib.sha256(
            (str(now() // 3600000) + request.client.host).encode()
        ).hexdigest()
    )
    if cache:
        p = cache.pipeline()
        p.incr(key)
        p.expire(key, 3600)
        hits = (await p.execute())[0]
    else:
        for k in list(rate):
            if rate[k][1] < now():
                del rate[k]
        hits = rate.get(key, (0, 0))[0] + 1
        rate[key] = (hits, now() + 3600000)
    if hits > 6:
        raise HTTPException(429, "Report limit reached")
    return await asyncio.to_thread(add_report, r)


@app.get("/moderation", dependencies=[Depends(auth("MODERATOR_TOKEN"))])
def pending():
    return db.query(
        "SELECT id,kind,ts,lon,lat,detail FROM reports WHERE status='pending' ORDER BY ts LIMIT 200"
    )


@app.post("/moderation/{id}", dependencies=[Depends(auth("MODERATOR_TOKEN"))])
def review(id: uuid.UUID, r: Decision):
    with db.db.begin() as c:
        changed = c.execute(
            text(
                "UPDATE reports SET status=:status,public_note=:public_note,severity=:severity,detail='' WHERE id=:id AND status='pending' AND ts>=:cut"
            ),
            dict(id=str(id), **r.model_dump(), cut=now() - 21600000),
        )
        if changed.rowcount != 1:
            raise HTTPException(404, "No active pending report")
    return {"status": r.status}


class Fix(StrictModel):
    session: uuid.UUID
    consent: StrictBool
    type: int = Field(ge=0, le=16)
    coord: tuple[
        Annotated[float, Field(ge=-180, le=180)], Annotated[float, Field(ge=-84, le=84)]
    ]
    angle: float = Field(ge=0, lt=360)
    speed: float = Field(ge=0, le=230)
    timestamp: int

    @model_validator(mode="after")
    def validate_fix(self):
        if not self.consent or not 0 <= now() - self.timestamp < 30000:
            raise ValueError("Requires explicit consent and a fresh timestamp")
        return self


# The feed is held only in process memory. There are no traces in Redis or SQL.
clear_timer = None


def expire():
    global clear_timer
    if clear_timer:
        clear_timer.cancel()
    for sid, row in list(gps.items()):
        if now() - row["timestamp"] >= 30000:
            gps.pop(sid)
    clear_timer = (
        asyncio.get_running_loop().call_later(
            max(
                0.001,
                (min(r["timestamp"] for r in gps.values()) + 30000 - now()) / 1000,
            ),
            expire,
        )
        if gps
        else None
    )


@app.post("/gps")
async def put_fix(f: Fix, key: str = Depends(auth("GPS_WRITE_TOKEN"))):
    sid = hmac.new(key.encode(), f.session.bytes, "sha256").digest()
    expire()
    if len(gps) >= 1000 and sid not in gps:
        raise HTTPException(429, "Feed full")
    if sid in gps and gps[sid]["timestamp"] >= f.timestamp:
        raise HTTPException(409, "Out-of-order position")
    name = hmac.new(sid, str(now() // 900000).encode(), "sha256").hexdigest()[:12]
    gps[sid] = dict(
        id="GPS-" + name,
        color=1,
        authorized=True,
        **f.model_dump(exclude={"session", "consent"}),
    )
    expire()
    return {"accepted": True}


class Withdrawal(StrictModel):
    session: uuid.UUID


@app.delete("/gps")
async def revoke(f: Withdrawal, key: str = Depends(auth("GPS_WRITE_TOKEN"))):
    gps.pop(hmac.new(key.encode(), f.session.bytes, "sha256").digest(), None)
    return {"withdrawn": True}


@app.get("/gps", dependencies=[Depends(auth("GPS_READ_TOKEN"))])
async def vehicles():
    expire()
    return list(gps.values())


# One bounded refresh per interval, shared by all visitors in this process.
from . import rankings

rank_cache = []
next_refresh = 0


@app.get("/rankings")
async def compare_cities():
    global next_refresh, rank_cache
    async with gate:
        if now() >= next_refresh:
            next_refresh = now() + interval * 1000
            rank_cache = await rankings.compare()
        return {"cities": [v for v in rank_cache if now() - v["time"] < 300000]}
