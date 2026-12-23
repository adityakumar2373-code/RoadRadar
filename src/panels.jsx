import React, { useState } from "react";
import {
  Settings,
  Layers,
  MapPin,
  CarFront,
  Languages,
  CloudSun,
  TrafficCone,
  Building2,
  RotateCcw,
  Moon,
  Bell,
  Share2,
  Info,
  ChartColumn,
  Sun,
  Box,
  Check,
  Copy,
  RefreshCw,
  Route,
  Bookmark,
  Locate,
  Plus,
  Trash2,
  Wind,
  Eye,
  CloudRain,
  TriangleAlert,
} from "lucide-react";
import {
  get,
  set,
  useS,
  panel,
  store,
  api,
  connect,
  theme,
  weather,
  daylight,
  toast,
  types,
  summary,
  level,
  colors,
  levels,
  net,
} from "./store.js";
import { dist, clock, local, named, along, fmt, meters } from "./geo.js";
import { adjust, toggle3D, reset, view } from "./map.js";
import {
  t,
  Sheet,
  Icon,
  Toggle,
  Finder,
  EventRow,
  incidentColor,
  incidentIcon,
  Metrics,
  WeatherIcon,
} from "./ui.jsx";
import { Routes, Fleet } from "./travel.jsx";
import { History, Playback, Alerts, Insights } from "./history.jsx";
/** @type {Array<[keyof ReturnType<typeof get>, string, import("lucide-react").LucideIcon]>} */
const layerOptions = [
  ["showFlow", "Traffic flow", TrafficCone],
  ["showCars", "Vehicles", CarFront],
  ["showEvents", "Incidents", MapPin],
  ["labels", "Map labels", Languages],
  ["buildings", "3D buildings", Building2],
  ["weatherLayer", "Weather", CloudSun],
];
/** @type {Array<[string, import("lucide-react").LucideIcon, string]>} */
const settingsLinks = [
  ["layers", Layers, "Map layers"],
  ["alerts", Bell, "Traffic alerts"],
  ["share", Share2, "Share map"],
  ["insights", ChartColumn, "Traffic insights"],
  ["sources", Info, "Data sources"],
];
function LayerPanel() {
  const s = useS();
  return (
    <Sheet right title="Map layers">
      <h3>{t("Map type")}</h3>
      <div className="tiles">
        {[
          "standard",
          "satellite",
          "hybrid",
          "light",
          "dark",
          "terrain",
          "heatmap",
          "compare",
        ].map((k) => (
          <button
            key={k}
            onClick={() => theme(k)}
            className={s.theme === k ? "chosen" : ""}
          >
            <span className={"tile " + k}>
              <i />
              {s.theme === k && <Check />}
            </span>
            {fmt(k)}
          </button>
        ))}
      </div>
      {["satellite", "hybrid", "compare"].includes(s.theme) && (
        <p>
          {import.meta.env.VITE_SATELLITE_ATTRIBUTION ||
            "Sentinel-2 cloudless 2016 mosaic · EOX"}
          . Background imagery only.
        </p>
      )}
      <hr />
      {layerOptions.map(([k, label, I]) => (
        <Toggle key={k} value={s[k]} change={() => set({ [k]: !s[k] })}>
          <I />
          {t(label)}
        </Toggle>
      ))}
      <hr />
      <div className="between">
        <b>Camera tilt</b>
        <span>{Math.round(s.pitch)}°</span>
      </div>
      <input
        type="range"
        aria-label="Camera tilt"
        min="0"
        max="76"
        value={s.pitch}
        onChange={(e) => adjust({ pitch: +e.target.value })}
      />
      <div className="actions">
        <button onClick={() => adjust({ bearing: s.bearing - 30 })}>
          Rotate left
        </button>
        <button onClick={() => adjust({ bearing: s.bearing + 30 })}>
          Rotate right
        </button>
      </div>
      <button
        className="primary"
        onClick={() => {
          toggle3D();
          panel();
        }}
      >
        {s.pitch < 10 ? "Explore 3D city" : "Return to 2D"}
      </button>
      <button
        className="link block"
        onClick={() => {
          reset();
          panel();
        }}
      >
        Reset camera
      </button>
    </Sheet>
  );
}
function SettingsPanel() {
  const s = useS();
  return (
    <Sheet right title="Settings">
      <Toggle value={s.dark} change={() => theme(s.dark ? "light" : "dark")}>
        <Moon />
        {t("Dark mode")}
      </Toggle>
      <Toggle
        value={s.auto}
        change={() => {
          store("auto", !s.auto);
          daylight();
        }}
      >
        <Sun />
        Match local day and night
      </Toggle>
      <hr />
      <label className="toggle">
        <Languages />
        {t("Language")}
        <select value={s.lang} onChange={(e) => store("lang", e.target.value)}>
          <option value="en">English</option>
          <option value="hi">हिन्दी</option>
          <option value="or">ଓଡ଼ିଆ</option>
        </select>
      </label>
      <label className="toggle">
        <Box />
        Rendering
        <select
          value={s.quality}
          onChange={(e) => store("quality", e.target.value)}
        >
          {["Auto", "High", "Low"].map((q) => (
            <option key={q}>{q}</option>
          ))}
        </select>
      </label>
      <hr />
      {settingsLinks.map(([p, I, n]) => (
        <button key={p} className="toggle" onClick={() => panel(p)}>
          <I />
          {t(n)}
        </button>
      ))}
      <hr />
      <small>
        RoadRadar 1.0 · {s.software ? "Canvas rendering" : "MapLibre WebGL"}
      </small>
    </Sheet>
  );
}
function Sources() {
  const s = useS();
  return (
    <Sheet right title="Data sources">
      <h3>Observed traffic</h3>
      <p>
        {s.issue || s.source + " · " + s.flows.size + " covered road segments."}
      </p>
      <p>{s.incidentWarning || "Incident reports · " + s.incidentProvider}</p>
      <Metrics
        items={[
          ["Speed update", s.updated ? clock(s.updated, true) + " IST" : "–"],
          [
            "Incident update",
            s.incidentProvider ? clock(s.incidentTime, true) + " IST" : "–",
          ],
          ["Closure matches", s.incidentProvider ? s.closures.size : "–"],
          ["Device GPS", s.gpsKind === "device" ? "Enabled" : "Off"],
        ]}
      />
      <small>
        {api
          ? "Connected service configured. Road history depends on retention settings."
          : "See Traffic for forecast readiness. Replay requires the persistent service."}
      </small>
      <small>
        TomTom map colours show relative traffic speeds where available in India
        at zoom 6 or closer. Only matched speed samples contribute to
        statistics. Vehicles require current GPS fixes. Weather and satellite
        imagery do not supply traffic.
      </small>
      <button className="primary" onClick={() => connect()}>
        <RefreshCw />
        {s.replay ? "Return to now" : "Reconnect"}
      </button>
      <button className="link" onClick={() => panel("vehicles")}>
        Vehicle feed settings
      </button>
      <hr />
      <h3>Map and buildings</h3>
      <p>
        ©{" "}
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
        >
          OpenStreetMap contributors
        </a>{" "}
        · ODbL. Local{" "}
        <a href="/data/city.bin" download>
          city extract
        </a>{" "}
        from Geofabrik, December 2026. Heights use mapped values, levels or
        estimates by building type.
      </p>
      <small>
        Global tiles by{" "}
        <a href="https://openfreemap.org" target="_blank" rel="noreferrer">
          OpenFreeMap
        </a>{" "}
        · © OpenMapTiles. Geocoding by Photon. Terrain from Mapzen / AWS.
      </small>
      <h3>Imagery and weather</h3>
      <p>
        {import.meta.env.VITE_SATELLITE_ATTRIBUTION || (
          <>
            Sentinel-2 cloudless by{" "}
            <a href="https://s2maps.eu" target="_blank" rel="noreferrer">
              EOX IT Services GmbH
            </a>{" "}
            (modified Copernicus Sentinel data 2016) ·{" "}
            <a
              href="https://creativecommons.org/licenses/by/4.0/"
              target="_blank"
              rel="noreferrer"
            >
              CC BY 4.0
            </a>
          </>
        )}
        . Mosaic dates vary. No live satellite video.
      </p>
      <small>
        Weather by{" "}
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
          Open-Meteo
        </a>{" "}
        · CC BY 4.0.{" "}
        {s.software
          ? "Canvas mode is active because WebGL is unavailable."
          : "MapLibre GL JS · Three.js"}
      </small>
    </Sheet>
  );
}
function Predictions({ road = null }) {
  const s = useS();
  if (api || s.replay) return null;
  const rows = s.learning?.filter((r) => !road || road.id === r.id);
  return (
    <>
      <h3>AI traffic predictions</h3>
      {!rows?.length ? (
        <small>
          {s.learningError
            ? "History storage unavailable."
            : !s.updated
              ? "Waiting for current speeds."
              : road
                ? "No stored model for this segment."
                : "Forecasts need licensed speed history. Connect Redis and enable ALLOW_HISTORY to collect samples."}
        </small>
      ) : (
        <>
          <small>
            Predicted speed loss vs free flow · 15, 30 and 60 minutes. Each
            model needs 2,016 five-minute samples and must outperform unchanged
            traffic.
          </small>
          {rows.map((r) => (
            <div key={r.id}>
              <p>
                {named(net.byId.get(r.id))} · {r.id}
              </p>
              <progress
                className="history-progress"
                max={r.minimum}
                value={Math.min(r.bins, r.minimum)}
              />
              <small>
                {r.bins} samples ·{" "}
                {r.bins < r.minimum
                  ? "Collecting history"
                  : r.predictions.length
                    ? "Ridge regression · validation error in percentage points"
                    : "Waiting for sufficient patterns and validation"}
              </small>
              {r.predictions.map((v) => (
                <div key={v.minutes} className="between">
                  <b>+{v.minutes} min</b>
                  <strong>{v.congestion}%</strong>
                  <small>MAE {v.mae}</small>
                </div>
              ))}
            </div>
          ))}
        </>
      )}
    </>
  );
}
function Traffic() {
  const s = useS(),
    a = summary(s.flows);
  return (
    <Sheet title="Traffic flow">
      <div className="between">
        <b>Bhubaneswar</b>
        <small>{s.source}</small>
      </div>
      <Metrics
        items={[
          [t("Avg. speed"), a.n ? a.avg + " km/h" : "–"],
          [t("Congestion"), a.n ? a.load + "%" : "–"],
          ["Slow or worse", a.n ? a.dense + "% of segments" : "–"],
          ["Road segments", a.n.toLocaleString()],
        ]}
      />
      <small>
        These averages cover sampled Bhubaneswar segments only. TomTom map
        colours show relative speed separately. Uncoloured roads have no
        displayed reading. Congestion measures speed loss against free flow. No
        measured vehicle count is available.
      </small>
      <hr />
      <Predictions />
      <hr />
      <small>Speed sample thresholds</small>
      {levels.map((v, i) => (
        <div className="color-key" key={v}>
          <i style={{ background: colors[i] }} />
          {v}
          <small>
            {
              [
                "80–100%",
                "59–80%",
                "40–59%",
                "22–40%",
                "Below 22%",
                "No access",
              ][i]
            }
          </small>
        </div>
      ))}
      <hr />
      <Toggle value={s.showFlow} change={() => set({ showFlow: !s.showFlow })}>
        Traffic layer
      </Toggle>
      <Toggle
        value={s.theme === "heatmap"}
        change={() => theme(s.theme === "heatmap" ? "standard" : "heatmap")}
      >
        Congestion heatmap
      </Toggle>
      <div className="actions">
        <button onClick={() => panel("insights")}>
          <ChartColumn />
          Insights
        </button>
        <button onClick={() => panel("alerts")}>
          <Bell />
          Alerts
        </button>
      </div>
      <button className="link block" onClick={() => panel("sources")}>
        Manage data sources
      </button>
    </Sheet>
  );
}
function Report() {
  const s = useS(),
    [kind, change] = useState(types[0]),
    [detail, note] = useState(""),
    [busy, wait] = useState(false);
  const coord = s.reportCoord || s.center;
  const submit = async () => {
    if (!local(coord)) return toast("Reporting currently covers Bhubaneswar.");
    wait(true);
    try {
      if (!api) {
        if (
          s.drafts.some(
            (i) =>
              i.kind === kind &&
              dist(i.coord, coord) < 140 &&
              Date.now() - i.time < 3600000,
          )
        )
          return toast("A similar draft already exists nearby.");
        store("drafts", [
          { kind, detail, coord, time: Date.now(), id: crypto.randomUUID() },
          ...s.drafts,
        ]);
        toast("Draft saved locally. Nothing was published.");
      } else {
        const r = await fetch(api + "/reports", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind, coord, detail }),
        });
        if (!r.ok)
          return toast(
            r.status === 409
              ? "A similar incident was already reported."
              : "Report could not be submitted.",
          );
        toast("Report submitted for moderation.");
      }
      set({ reportCoord: null });
      panel("incidents");
    } catch {
      toast("Report service unavailable. Please retry.");
    } finally {
      wait(false);
    }
  };
  return (
    <Sheet title="Report incident" back="incidents">
      <label>
        Incident type
        <select value={kind} onChange={(e) => change(e.target.value)}>
          {types.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <h3>Location</h3>
      <button
        className="row"
        onClick={() => {
          panel();
          set({ reportPin: true });
        }}
      >
        <MapPin />
        {coord[1].toFixed(5)}, {coord[0].toFixed(5)}
        <em>Change pin</em>
      </button>
      <textarea
        rows={3}
        value={detail}
        maxLength={280}
        placeholder="Describe the road conditions. Leave out names, phone numbers and number plates."
        onChange={(e) => note(e.target.value)}
      />
      <p>
        {api
          ? "A moderator must verify the report before it appears on the map."
          : "The reporting service is offline. Save a private draft on this device."}
      </p>
      <button disabled={busy} className="primary" onClick={submit}>
        {api ? "Submit for review" : "Save local draft"}
      </button>
    </Sheet>
  );
}
function roadSheet(s, r) {
  const closure = s.closures.has(r.id),
    f = closure ? undefined : s.flows.get(r.id),
    d =
      f?.speed && !f.closed
        ? Math.max(0, Math.round(3.6 * r.length * (1 / f.speed - 1 / f.free)))
        : null;
  const coord = along(r.path, r.length / 2).coord,
    near = s.incidents.filter((i) => dist(i.coord, coord) < 1100);
  return (
    <Sheet title={named(r)}>
      <div className="between">
        <small>
          {fmt(r.kind)}
          {r.ref ? " · " + r.ref : ""}
        </small>
        {closure && <b>Reported closed</b>}
        {f && (
          <span className="color-key">
            <i style={{ background: colors[level(f)] }} />
            {levels[level(f)]}
          </span>
        )}
      </div>
      <Metrics
        items={[
          [
            s.replay ? "Recorded speed" : "Current speed",
            f ? f.speed + " km/h" : "Unavailable",
          ],
          ["Free flow", f ? f.free + " km/h" : "Unavailable"],
          [
            r.tags.fragment ? "Mapped fragment" : "Segment length",
            meters(r.length),
          ],
          [
            "Est. delay",
            d == null
              ? "–"
              : d >= 60
                ? Math.round(d / 60) + " min"
                : d + " sec",
          ],
          ["Speed limit", r.limit ? r.limit + " km/h" : "Unknown"],
          ["Lanes", r.lanes || "Unknown"],
          ["OSM way", r.id > 0 ? r.id : "Unknown"],
          [
            "Direction",
            r.one ? "One way" : r.tags.fragment ? "Unknown" : "Two way",
          ],
          [
            "Confidence",
            f?.confidence != null ? Math.round(f.confidence * 100) + "%" : "–",
          ],
        ]}
      />
      <small>
        {closure
          ? s.incidentProvider
          : r.tags.fragment
            ? "OpenFreeMap · traffic unavailable"
            : s.source}{" "}
        {f && "· " + clock(f.timestamp, true) + " IST"}
      </small>
      <div className="actions">
        <button onClick={() => view(coord, 17, 52)}>
          <Locate />
          Focus road
        </button>
        <button
          onClick={() => directions({ name: named(r), kind: "road", coord })}
        >
          <Route />
          {t("Directions")}
        </button>
      </div>
      <hr />
      {api ? <History road={r} /> : <Predictions road={r} />}
      <hr />
      <h3>Nearby incidents</h3>
      {!s.replay && near.length ? (
        near.map((i) => <EventRow key={i.id} item={i} />)
      ) : (
        <small>No nearby reports available.</small>
      )}
    </Sheet>
  );
}
function directions(p, start = false) {
  set({ [start ? "start" : "end"]: p, routes: [], ri: 0 });
  panel("routes");
}
export function Sheets() {
  const s = useS(),
    p = s.panel,
    w = s.weather,
    i =
      p === "incident"
        ? s.incidents.find((e) => e.id === s.selected?.id)
        : s.selected;
  if (p === "layers") return <LayerPanel />;
  if (p === "settings") return <SettingsPanel />;
  if (p === "search")
    return (
      <Sheet title="Search">
        <Finder />
      </Sheet>
    );
  if (p === "sources") return <Sources />;
  if (p === "traffic") return <Traffic />;
  if (p === "report") return <Report />;
  if (p === "road") return roadSheet(s, i);
  if (p === "vehicles" || p === "vehicle") return <Fleet />;
  if (p === "routes" || p === "saved") return <Routes />;
  if (p === "replay") return <Playback />;
  if (p === "alerts") return <Alerts />;
  if (p === "insights") return <Insights />;
  if (p === "share") {
    const url =
      location.origin +
      location.pathname +
      "#x=" +
      s.center[0].toFixed(6) +
      "&y=" +
      s.center[1].toFixed(6) +
      "&z=" +
      s.zoom.toFixed(2) +
      "&b=" +
      s.bearing.toFixed(1) +
      "&p=" +
      s.pitch.toFixed(1);
    return (
      <Sheet right title="Share map">
        <p>
          Share this camera position. Your saved places and vehicle details are
          excluded.
        </p>
        <input readOnly value={url} onFocus={(e) => e.target.select()} />
        <button
          className="primary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url);
              toast("Map link copied");
            } catch {
              toast("Select and copy the link above.");
            }
          }}
        >
          <Copy />
          Copy map link
        </button>
      </Sheet>
    );
  }
  if (p === "place") {
    const on = s.favs.some((x) => x.name === i.name);
    return (
      <Sheet title={i.name}>
        <p>
          {fmt(i.kind)} · {i.coord[1].toFixed(5)}, {i.coord[0].toFixed(5)}
        </p>
        <button className="primary" onClick={() => directions(i)}>
          <Route />
          {t("Directions")}
        </button>
        <div className="actions">
          <button
            onClick={() =>
              store(
                "favs",
                on ? s.favs.filter((x) => x.name !== i.name) : [i, ...s.favs],
              )
            }
          >
            <Bookmark fill={on ? "currentColor" : "none"} />
            {t(on ? "Saved" : "Save")}
          </button>
          <button onClick={() => directions(i, true)}>Start here</button>
        </div>
        <button
          className="link block"
          onClick={() => {
            set({ reportCoord: i.coord });
            panel("report");
          }}
        >
          Report incident here
        </button>
      </Sheet>
    );
  }
  if (p === "weather")
    return (
      <Sheet
        right
        title={t("Weather") + (local(s.center) ? " · Bhubaneswar" : "")}
      >
        {w ? (
          <>
            <div className="weather-big">
              <WeatherIcon code={w.code} />
              {w.temp}°C
            </div>
            <Metrics
              items={[
                ["Wind", w.wind + " km/h"],
                ["Precipitation", w.rain + " mm"],
                ["Visibility", w.visibility.toFixed(1) + " km"],
                ["Fog", [45, 48].includes(w.code) ? "Reported" : "No fog code"],
              ]}
            />
            <p>
              {w.code >= 95
                ? "Thunderstorm conditions. Avoid exposed roads."
                : w.visibility < 1 || [45, 48].includes(w.code)
                  ? "Fog or low visibility. Slow down and use low beams."
                  : w.rain >= 4
                    ? "Heavy precipitation. Allow more braking distance."
                    : "No local driving advisory triggered."}
            </p>
            <small>
              Open-Meteo · {w.time.replace("T", " ")} · Model conditions. Local
              advisories are not official warnings.
            </small>
          </>
        ) : (
          <p>
            {s.weatherError
              ? "Weather service unavailable."
              : "Requesting weather…"}
          </p>
        )}
        <button
          className="primary"
          onClick={() => {
            set({ weatherError: false });
            weather(true);
            toast("Refreshing weather");
          }}
        >
          <RefreshCw />
          Refresh
        </button>
      </Sheet>
    );
  if (p === "incidents")
    return (
      <Sheet title="Incidents">
        <div className="between">
          <b>
            {s.replay
              ? "No incident replay"
              : !s.incidentProvider && !s.incidents.length
                ? "No confirmed reports available"
                : s.incidents.length + " reports in Bhubaneswar"}
          </b>
          <small>
            {s.incidentProvider ||
              (s.incidents.length ? "Community" : "Unavailable")}
          </small>
        </div>
        <button
          className="primary"
          onClick={() => {
            set({ reportCoord: s.center });
            panel("report");
          }}
        >
          <Plus />
          {t("Report incident")}
        </button>
        {s.incidentWarning && <small>{s.incidentWarning}</small>}
        <Toggle
          value={s.showEvents}
          change={() => set({ showEvents: !s.showEvents })}
        >
          Show on map
        </Toggle>
        {!s.replay && s.incidents.map((i) => <EventRow key={i.id} item={i} />)}
        {!!s.drafts.length && (
          <>
            <hr />
            <h3>Private drafts</h3>
            {s.drafts.map((i) => (
              <div key={i.id} className="between">
                <p>
                  {i.kind} · {i.coord[1].toFixed(4)}, {i.coord[0].toFixed(4)}
                  <small>{i.detail}</small>
                </p>
                <button
                  className="link"
                  onClick={() =>
                    store(
                      "drafts",
                      s.drafts.filter((v) => v.id !== i.id),
                    )
                  }
                >
                  Discard
                </button>
              </div>
            ))}
          </>
        )}
      </Sheet>
    );
  if (p === "incident") {
    if (!i)
      return (
        <Sheet title="Incident" back="incidents">
          <p>This report is no longer in the current feed.</p>
        </Sheet>
      );
    const I = incidentIcon(i.kind);
    return (
      <Sheet title={i.kind} back="incidents">
        <div className="row">
          <span
            className="symbol"
            style={{ background: incidentColor(i), color: "white" }}
          >
            <I />
          </span>
          <b>{i.name}</b>
        </div>
        <p>{i.detail}</p>
        {i.kind === "Road closure" && (
          <p>
            {i.closedWays?.some((id) => s.closures.has(id))
              ? "Matched road segments are excluded from local routes."
              : "Location only. The router cannot verify the affected road."}
          </p>
        )}
        <Metrics
          items={[
            ["Severity", i.severity],
            ["Delay", i.delay == null ? "Unknown" : i.delay + " min"],
            [
              i.source === "Community · verified" ? "Reported" : "Start time",
              i.time ? clock(i.time) + " IST" : "Unknown",
            ],
            ["Source", i.source],
          ]}
        />
        <button
          className="primary"
          onClick={() => directions({ ...i, kind: "incident" })}
        >
          Plan route nearby
        </button>
      </Sheet>
    );
  }
  return null;
}
