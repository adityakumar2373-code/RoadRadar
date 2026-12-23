import React, { useEffect, useState, useRef } from "react";
import { Bell, Play, Pause, Trash2, Route, Clock, MapPin } from "lucide-react";
import {
  get,
  set,
  useS,
  panel,
  store,
  api,
  toast,
  net,
  connect,
  levels,
  colors,
  level,
  ratio,
} from "./store.js";
import { clock, named, along } from "./geo.js";
import { view } from "./map.js";
import { t, Icon, Sheet, Metrics } from "./ui.jsx";
const when = (ts) =>
  new Date(ts).toLocaleString("en-IN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
function Windows({ hours, setHours }) {
  return (
    <div className="actions">
      {[1, 6, 24, 168].map((v) => (
        <button
          key={v}
          className={hours === v ? "selected" : ""}
          onClick={() => setHours(v)}
        >
          {v === 168 ? "7d" : v + "h"}
        </button>
      ))}
    </div>
  );
}
async function request(path, signal) {
  const r = await fetch(api + path, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
  });
  if (!r.ok) throw Error();
  return r.json();
}
function useHistory(path, updated = 0) {
  const [result, update] = useState(null);
  useEffect(() => {
    update(null);
    if (!path) return;
    const c = new AbortController();
    request(path, c.signal)
      .then((d) => {
        if (!c.signal.aborted) update(d);
      })
      .catch(() => {
        if (!c.signal.aborted) update({ error: true });
      });
    return () => c.abort();
  }, [path, updated]);
  return result;
}
export function History({ road }) {
  const [hours, setHours] = useState(1),
    [idx, select] = useState(0),
    s = useS();
  const path =
    s.mode === "live" && api && road.id > 0
      ? "/history/" + road.id + "?hours=" + hours
      : null;
  const data = useHistory(path, s.updated),
    points = data?.samples || [],
    p = points[Math.min(idx, points.length - 1)],
    max = Math.max(
      10,
      ...points.map((o) => o.free),
      ...points.map((o) => o.speed),
    ),
    n = points.length,
    tr = data?.trends,
    progress = data?.readiness;
  const x = (i) =>
      5 +
      (290 * (points[i].ts - points[0].ts)) /
        Math.max(1, points[n - 1].ts - points[0].ts),
    y = (i) => 92 - (85 * points[i].speed) / max;
  return (
    <>
      <h3>Observed speed history</h3>
      <Windows
        hours={hours}
        setHours={(v) => {
          setHours(v);
          select(0);
        }}
      />
      {!s.replay && progress && (
        <div className="trip-summary">
          <b>Forecast readiness</b>
          {progress.enabled ? (
            <>
              <progress
                className="history-progress"
                aria-label="History collected"
                value={Math.min(progress.bins, progress.minimum)}
                max={progress.minimum}
              />
              <small>
                {progress.bins.toLocaleString()} of{" "}
                {progress.minimum.toLocaleString()} required five-minute
                intervals · last 30 days
              </small>
              {!data.predictions?.length && <p>{progress.reason}</p>}
            </>
          ) : (
            <p>Traffic history storage is disabled on the server.</p>
          )}
        </div>
      )}
      {p ? (
        <>
          <svg
            className="chart"
            viewBox="0 0 300 100"
            onPointerMove={(e) => {
              const b = e.currentTarget.getBoundingClientRect(),
                a = (300 * (e.clientX - b.left)) / b.width;
              let best = 0;
              for (let i = 1; i < n; i++)
                if (Math.abs(x(i) - a) < Math.abs(x(best) - a)) best = i;
              select(best);
            }}
          >
            {[7, 49, 92].map((y) => (
              <path key={y} d={"M0 " + y + "H300"} stroke="var(--line)" />
            ))}
            <path
              fill="none"
              stroke="var(--blue)"
              strokeWidth="2.4"
              d={points
                .map(
                  (o, i) =>
                    (!i || o.ts - points[i - 1].ts > 650000 ? "M" : "L") +
                    x(i) +
                    " " +
                    y(i),
                )
                .join(" ")}
            />
            <circle
              cx={x(Math.min(idx, n - 1))}
              cy={y(Math.min(idx, n - 1))}
              r="4"
              fill="var(--blue)"
            />
          </svg>
          <input
            type="range"
            aria-label="Observation"
            min="0"
            max={n - 1}
            value={idx}
            onChange={(e) => select(+e.target.value)}
          />
          <div className="between">
            <small>
              {when(p.ts)} IST · {p.provider}
            </small>
            <b>{p.speed} km/h</b>
          </div>
          {!s.replay && !progress && !data?.predictions?.length && (
            <p>
              Forecast unavailable. A validated model and recent observations
              are required.
            </p>
          )}
          {tr && (
            <p>
              {tr.trend} · Peak congestion around {tr.peak} IST.{" "}
              {tr.anomaly ? "Unusual congestion detected." : ""}
            </p>
          )}
          {!s.replay &&
            !!data.predictions?.length &&
            Date.now() - points.at(-1).ts < 300000 && (
              <>
                <h3>Predicted congestion</h3>
                <small>
                  Model estimates · mean absolute error in percentage points
                </small>
                {data.predictions.map((v) => (
                  <div key={v.minutes} className="color-key">
                    +{v.minutes} min <b>{v.congestion}%</b>
                    <small>MAE {v.mae}</small>
                  </div>
                ))}
              </>
            )}
        </>
      ) : (
        <p>
          {!path
            ? "History requires stored observations from a connected provider."
            : !data
              ? "Loading observations…"
              : data.error
                ? "History service unavailable."
                : "No observations stored for this period."}
        </p>
      )}
    </>
  );
}
export function Playback() {
  const s = useS(),
    [hours, setHours] = useState(1),
    [busy, wait] = useState(false),
    active = useRef(null);
  const timeline = useHistory(api ? "/timeline?hours=" + hours : null);
  const times = timeline?.times || [],
    idx = s.replay ? times.indexOf(s.replay) : times.length - 1;
  useEffect(() => () => active.current?.abort(), []);
  async function seek(i) {
    const time = times[i];
    if (!time) return;
    active.current?.abort();
    const a = (active.current = new AbortController());
    wait(true);
    try {
      const flows = new Map(
        (await request("/snapshot?at=" + time, a.signal)).flows.map((f) => [
          f.id,
          f,
        ]),
      );
      if (a.signal.aborted) return;
      if (!flows.size) throw Error("Empty snapshot");
      set({
        flows,
        replay: time,
        updated: time,
        incidents: [],
        closures: new Set(),
        issue: "",
        incidentProvider: "",
        incidentWarning: "Incident history unavailable.",
        incidentTime: 0,
        gps: false,
        routes: [],
        ri: 0,
        source: "Historical observations",
      });
    } catch {
      if (!a.signal.aborted) {
        set({ playing: false });
        toast("Snapshot unavailable.");
      }
    } finally {
      if (!a.signal.aborted) wait(false);
    }
  }
  useEffect(() => {
    if (!s.playing || busy) return;
    if (idx >= times.length - 1) {
      set({ playing: false });
      return;
    }
    const timer = setTimeout(() => seek(idx + 1), 1300);
    return () => clearTimeout(timer);
  }, [idx, busy, s.playing]);
  return (
    <Sheet title="Traffic replay">
      <p>Stored road observations only. No vehicle tracks are recorded. </p>{" "}
      {
        <Windows
          hours={hours}
          setHours={(v) => {
            set({ playing: false });
            setHours(v);
          }}
        />
      }
      {times.length > 1 ? (
        <>
          <div className="between">
            <b>{s.replay ? when(s.replay) + " IST" : "Now"}</b>
            <small>{times.length} snapshots</small>
          </div>
          <input
            type="range"
            aria-label="Replay time"
            min="0"
            max={times.length - 1}
            value={Math.max(idx, 0)}
            onChange={(e) => {
              set({ playing: false });
              seek(+e.target.value);
            }}
          />
          <div className="between">
            <small>{when(times[0])}</small>
            <small>{when(times.at(-1))}</small>
          </div>
          <button
            className="primary"
            disabled={busy}
            onClick={() => {
              if (s.playing) return set({ playing: false });
              if (idx < 0 || idx === times.length - 1) seek(0);
              set({ playing: true });
            }}
          >
            {s.playing ? <Pause /> : <Play />}
            {s.playing ? "Pause" : "Play timeline"}
          </button>
        </>
      ) : (
        <small>
          {!api
            ? "Connect the history service to play stored observations."
            : timeline?.error
              ? "Replay unavailable."
              : "At least two stored observations are needed."}
        </small>
      )}
      {s.replay && (
        <button
          className="link block"
          onClick={() => {
            active.current?.abort();
            wait(false);
            connect();
          }}
        >
          <Clock />
          Return to now
        </button>
      )}
    </Sheet>
  );
}
export function Alerts() {
  const s = useS(),
    [threshold, change] = useState(50),
    hit = net.nearest(s.center, 500, 3),
    r = hit.road;
  async function add() {
    const entry = { road: r.id, coord: hit.coord, name: named(r), threshold };
    store("alerts", [entry, ...s.alerts.filter((v) => v.road !== entry.road)]);
    if ("Notification" in window && Notification.permission === "default")
      try {
        await Notification.requestPermission();
      } catch {}
    toast("Alert saved on this device.");
  }
  return (
    <Sheet title="Traffic alerts">
      <p>
        Centre the map on a road. Alerts run while this app is open with a live
        traffic feed. In-app messages work without notification permission.
      </p>
      <div className="row">
        <MapPin />
        {r ? named(r) : "No major road near map centre"}
      </div>
      <div className="between">
        <b>Speed loss threshold</b>
        <b>{threshold}%</b>
      </div>
      <input
        aria-label="Speed loss threshold"
        type="range"
        min={10}
        max={90}
        step={5}
        value={threshold}
        onChange={(e) => change(+e.target.value)}
      />
      <button className="primary" disabled={!r} onClick={add}>
        <Bell />
        Save alert
      </button>
      <hr />
      {s.alerts.map((a) => (
        <div className="between" key={a.road}>
          <button className="row" onClick={() => view(a.coord, 16)}>
            {a.name} · {a.threshold}%
          </button>
          <Icon
            title="Remove alert"
            action={() =>
              store(
                "alerts",
                s.alerts.filter((v) => v !== a),
              )
            }
          >
            <Trash2 />
          </Icon>
        </div>
      ))}
    </Sheet>
  );
}
export function Insights() {
  const s = useS(),
    w = s.weather,
    ranking = useHistory(
      s.mode === "live" && api && !s.replay ? "/rankings" : null,
      s.updated,
    ),
    seen = new Set(),
    rows = [];
  for (const f of [...s.flows.values()].sort((a, b) => ratio(a) - ratio(b))) {
    const r = net.byId.get(f.id);
    if (!r || (!r.name && !r.ref) || seen.has(named(r))) continue;
    seen.add(named(r));
    rows.push([r, f]);
    if (rows.length === 8) break;
  }
  return (
    <Sheet title="Traffic insights">
      <div className="between">
        <b>Bhubaneswar</b>
        <small>{s.source}</small>
      </div>
      <p>
        Segments with the largest speed loss per road. Each road appears once.
      </p>
      {rows.map(([r, f]) => (
        <button
          key={r.id}
          className="row"
          onClick={() => {
            view(along(r.path, r.length / 2).coord, 16, 0, 0);
            panel("road", r);
          }}
        >
          <span
            className="symbol"
            style={{ background: colors[level(f)], color: "white" }}
          >
            <Route />
          </span>
          <div>
            <b>{named(r)}</b>
            <small>
              {levels[level(f)]} · {f.speed} km/h
            </small>
          </div>
          <b style={{ marginLeft: "auto" }}>
            {Math.round((1 - ratio(f)) * 100)}%
          </b>
        </button>
      ))}
      {!rows.length && <small>No observations to compare.</small>}
      <hr />
      <h3>City rankings</h3>
      {ranking?.cities?.length >= 2 ? (
        <>
          <small>
            HERE · distance-weighted speed loss within 10 km squares centred on
            each city. Coverage varies.
          </small>
          {ranking.cities
            .filter((c) => Date.now() - c.time < 300000)
            .map((c) => (
              <button
                key={c.name}
                className="row"
                onClick={() => {
                  panel();
                  view(c.coord, 12, 0, 0);
                }}
              >
                <div>
                  <b>{c.name}</b>
                  <small>
                    {c.km} km covered · {clock(c.time)} IST
                  </small>
                </div>
                <b style={{ marginLeft: "auto" }}>{c.congestion}%</b>
              </button>
            ))}
        </>
      ) : (
        <small>
          Rankings require current regional observations in at least two cities.
        </small>
      )}
      <hr />
      {w && !s.replay && (
        <p>
          {w.rain > 0 ? "Rain may extend stopping distances. " : ""}
          {w.visibility < 2 ? "Low visibility may slow vehicles. " : ""}
          Visibility {w.visibility.toFixed(1)} km · {w.rain} mm precipitation at
          the map centre.
        </p>
      )}
      <button className="primary" onClick={() => panel("routes")}>
        <Route />
        Compare routes
      </button>
    </Sheet>
  );
}
