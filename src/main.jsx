import { disconnect, candidates } from "./vehicles.js";
import React, { useState, useMemo, useEffect } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter/index.css";
import "maplibre-gl/dist/maplibre-gl.css";
import "./style.css";
import {
  Search,
  Settings,
  Maximize,
  Minimize,
  Plus,
  Minus,
  LocateFixed,
  RotateCcw,
  Layers,
  CarFront,
  TriangleAlert,
  Bookmark,
  Activity,
  History,
  Share2,
  ChevronDown,
  ChevronUp,
  Clock,
  Info,
  Globe,
  CornerUpRight,
  Gauge,
  Plane,
  TrainFront,
  Landmark,
  TreePine,
  GraduationCap,
  ShoppingBag,
  Goal,
  MapPin,
} from "lucide-react";
import {
  useS,
  get,
  set,
  open,
  panel,
  initCity,
  toast,
  theme,
  zone,
  summary,
  colors,
} from "./store.js";
import { clock, local, mx, meters, landmarks } from "./geo.js";
import { init, map, go, reset, toggle3D, adjust, locate } from "./map.js";
import {
  Icon,
  WeatherIcon,
  incidentIcon,
  incidentColor,
  inspect,
  t,
} from "./ui.jsx";
import { Sheets } from "./panels.jsx";
function full() {
  if (document.fullscreenElement)
    document
      .exitFullscreen()
      .catch(() => toast("Could not leave full screen."));
  else if (document.documentElement.requestFullscreen)
    document.documentElement
      .requestFullscreen()
      .catch(() => toast("Full screen is blocked in this window."));
  else toast("Use your browser’s full-screen command.");
}
function Header() {
  const s = useS(),
    [now, tick] = useState(Date.now()),
    [wide, fs] = useState(false);
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 1000);
    const handler = () => fs(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", handler);
    return () => {
      clearInterval(id);
      document.removeEventListener("fullscreenchange", handler);
    };
  }, []);
  const live =
    s.mode === "live" &&
    !s.issue &&
    !s.replay &&
    s.flows.size > 0 &&
    now - s.updated < 300000;
  return (
    <div className="top">
      <div className="tools">
        <button
          className="brand glass"
          onClick={() => {
            reset();
            panel();
          }}
          title="RoadRadar · Reset map"
        >
          <img src="/radar.svg" alt="" />
          <span>
            Road<em>Radar</em>
          </span>
        </button>
        <div className="search glass">
          <button className="search-open" onClick={() => open("search")}>
            <Search />
            <span>
              {innerWidth < 710 && s.lang === "en"
                ? "Search places"
                : t("Search city, road or landmark")}
            </span>
            <kbd>/</kbd>
          </button>
          <i className="divider" />
          <Icon
            title={t("Directions")}
            action={() => open("routes")}
            cls="directions"
          >
            <CornerUpRight />
          </Icon>
        </div>
      </div>
      <div className="tools status-tools">
        <div className="glass status">
          <button
            className={"status-tag " + (live ? "live" : "")}
            title="Traffic data source"
            onClick={() => open("sources")}
          >
            <i />
            {s.replay ? "Replay" : live ? "LIVE" : "Offline"}
          </button>
          <i className="divider" />
          <span className="time">{clock(now, false, zone())}</span>
          <i className="divider" />
          <button
            title="Local weather"
            className="weather"
            onClick={() => open("weather")}
          >
            <WeatherIcon code={s.weather?.code} />
            {s.weather ? s.weather.temp + "°C" : s.weatherError ? "N/A" : "…"}
          </button>
        </div>
        <div className="glass controls">
          <Icon
            title={t("Settings")}
            action={() => open("settings")}
            active={s.panel === "settings"}
          >
            <Settings />
          </Icon>
          <i className="divider" />
          <Icon title={wide ? "Exit full screen" : "Full screen"} action={full}>
            {wide ? <Minimize /> : <Maximize />}
          </Icon>
        </div>
      </div>
    </div>
  );
}
/** @type {Array<[string, string, import("lucide-react").LucideIcon]>} */
const nav = [
  ["traffic", "Traffic", Activity],
  ["incidents", "Incidents", TriangleAlert],
  ["vehicles", "Vehicles", CarFront],
  ["replay", "Replay", History],
  ["saved", "Saved", Bookmark],
];
function Controls() {
  const s = useS();
  return (
    <>
      <div className="rail">
        <div className="glass compass">
          <Icon
            title="Point north · right-click and drag map to rotate"
            action={() => adjust({ bearing: 0 })}
          >
            <span style={{ transform: "rotate(" + -s.bearing + "deg)" }}>
              <b>N</b>
              <svg viewBox="0 0 22 34" fill="none">
                <path d="M11 1 20 20 11 16 2 20Z" fill="#f44750" />
                <path d="M11 33 2 20 11 16 20 20Z" fill="#8292ac" />
              </svg>
            </span>
          </Icon>
        </div>
        <div className="glass group">
          <Icon title="Zoom in" action={() => adjust({ zoom: s.zoom + 1 })}>
            <Plus />
          </Icon>
          <Icon title="Zoom out" action={() => adjust({ zoom: s.zoom - 1 })}>
            <Minus />
          </Icon>
        </div>
        <div className="glass group">
          <Icon
            title={t("Current location")}
            action={() => locate()}
            active={!!s.location}
          >
            <LocateFixed />
          </Icon>
          <Icon title="Reset camera" action={reset}>
            <RotateCcw />
          </Icon>
        </div>
        <div className="glass group">
          <Icon
            title={s.pitch < 10 ? "3D city view" : "2D map"}
            action={toggle3D}
            active={s.pitch >= 10}
          >
            <strong>{s.pitch < 10 ? "3D" : "2D"}</strong>
          </Icon>
          <Icon
            title={t("Map layers")}
            action={() => open("layers")}
            active={s.panel === "layers"}
          >
            <Layers />
          </Icon>
          <Icon
            title="Toggle satellite imagery"
            action={() => theme(s.theme === "hybrid" ? "standard" : "hybrid")}
            active={s.theme === "hybrid"}
          >
            <Globe />
          </Icon>
        </div>
        <div className="glass group share">
          <Icon title={t("Share map")} action={() => open("share")}>
            <Share2 />
          </Icon>
        </div>
      </div>
      <nav className="glass dock" aria-label="Map tools">
        {nav.map(([p, label, I]) => (
          <button
            key={p}
            className={
              p === s.panel || (!s.panel && p === "traffic" && s.showFlow)
                ? "selected"
                : ""
            }
            onClick={() => open(p)}
          >
            <span>
              <I />
              {p === "vehicles" && s.broadcasting && (
                <b aria-label="Sharing location">●</b>
              )}
              {p === "incidents" && s.incidents.length > 0 && (
                <b>{s.incidents.length}</b>
              )}
            </span>
            {t(label)}
          </button>
        ))}
      </nav>
    </>
  );
}
const poiIcons = {
  airport: Plane,
  station: TrainFront,
  stadium: Goal,
  park: TreePine,
  university: GraduationCap,
  temple: Landmark,
  museum: Landmark,
  mall: ShoppingBag,
};
function xy(c) {
  const p = map.project(c);
  return { left: p.x, top: p.y };
}
function Markers() {
  const s = useS(),
    w = s.weather,
    r = s.routes[s.ri];
  const fit = (c) => {
    const { left, top } = xy(c);
    return (
      left > -100 &&
      left < innerWidth + 100 &&
      top > -80 &&
      top < innerHeight + 80
    );
  };
  const focus =
    s.panel === "place"
      ? s.selected.coord
      : s.panel === "report"
        ? s.reportCoord
        : null;
  return (
    <div className="markers">
      {local(s.center) &&
        s.labels &&
        s.zoom >= 12.4 &&
        s.zoom < 16.5 &&
        s.theme !== "satellite" &&
        landmarks
          .filter((p) => poiIcons[p.kind] && fit(p.coord))
          .map((p) => {
            const I = poiIcons[p.kind];
            if (
              s.zoom < 13.5 &&
              !["airport", "station", "park", "stadium", "university"].includes(
                p.kind,
              )
            )
              return null;
            return (
              <button
                key={p.name}
                className={"poi " + p.kind}
                style={xy(p.coord)}
                onClick={() => go(p)}
                title={p.name}
              >
                <I />
                {(s.zoom >= 14 ||
                  ["park", "airport", "stadium"].includes(p.kind)) && (
                  <span>
                    {p.kind === "airport" ? "Biju Patnaik Airport" : p.name}
                  </span>
                )}
              </button>
            );
          })}
      {local(s.center) &&
        s.labels &&
        s.zoom >= 12.1 &&
        s.zoom < 15 &&
        [
          [85.81026, 20.2863, "16"],
          [85.8707, 20.3028, "16"],
          [85.8645, 20.267, "316"],
          [85.8436, 20.252, "316"],
        ].map(([x, y, n]) => (
          <span key={x} className="shield" style={xy([x, y])}>
            NH {n}
          </span>
        ))}
      {s.showEvents &&
        s.zoom > 9 &&
        !s.replay &&
        s.incidents
          .filter((x) => fit(x.coord))
          .map((x) => {
            const I = incidentIcon(x.kind);
            return (
              <button
                key={x.id}
                aria-label={x.kind + " · " + x.name}
                className="incident-pin"
                style={{ ...xy(x.coord), background: incidentColor(x) }}
                onClick={() => inspect(x)}
              >
                <I />
                <span>
                  {x.kind} · {x.name}
                </span>
              </button>
            );
          })}
      {s.location && <span className="location" style={xy(s.location)} />}
      {s.weatherLayer && w && fit(w.coord) && (
        <button
          onClick={() => panel("weather")}
          className="weather-pin glass"
          style={xy(w.coord)}
        >
          <WeatherIcon code={w.code} />
          {w.temp}°C · {w.wind} km/h · {w.rain} mm · {w.visibility.toFixed(1)}{" "}
          km visibility
        </button>
      )}
      {focus && (
        <MapPin className="focus-pin" style={xy(focus)} fill="#2663ff" />
      )}
      {r &&
        [r.path[0], r.path.at(-1)].map((p, j) => (
          <span className="route-pin" key={j} style={xy(p)}>
            {j ? "B" : "A"}
          </span>
        ))}
    </div>
  );
}
function arc(b) {
  const xy = (v) => [
    41 + 32 * Math.cos(((142 + 256 * v) * Math.PI) / 180),
    41 + 32 * Math.sin(((142 + 256 * v) * Math.PI) / 180),
  ];
  return (
    "M" +
    xy(0).join(" ") +
    " A32 32 0 " +
    (b > 0.703 ? 1 : 0) +
    " 1 " +
    xy(b).join(" ")
  );
}
function HUD() {
  const s = useS(),
    a = useMemo(() => summary(s.flows), [s.flows]),
    out = !local(s.center),
    k = a.load;
  const len = (360 * mx(s.center[1])) / 512 / 2 ** s.zoom,
    base = 10 ** Math.floor(Math.log10(len * 96)),
    scale =
      ((len * 96) / base >= 5 ? 5 : (len * 96) / base >= 2 ? 2 : 1) * base;
  return (
    <>
      <button className="glass legend" onClick={() => panel("traffic")}>
        <span className="between">
          <b>{t("Traffic flow")}</b>
          <Info />
        </span>
        <span className="spectrum">
          {colors.map((c) => (
            <i key={c} style={{ background: c }} />
          ))}
        </span>
        <span className="between fine">
          <span>{t("Fast")}</span>
          <span>{t("Slow")}</span>
          <span>{t("Closed")}</span>
        </span>
        <span className="updated">
          <Clock />
          {s.updated
            ? (s.replay ? "Replay " : t("Updated") + " ") +
              clock(s.updated, true) +
              " IST"
            : "No observations"}
        </span>
      </button>
      <div className={"glass stats " + (s.stats ? "" : "min")}>
        <button
          className="between stats-title"
          onClick={() => set({ stats: !s.stats })}
        >
          <Activity />
          {t("Traffic overview")}
          {s.stats ? <ChevronDown /> : <ChevronUp />}
        </button>
        {s.stats &&
          (!out && a.n ? (
            <button className="stats-main" onClick={() => panel("traffic")}>
              <span className="meter">
                <svg viewBox="0 0 82 82">
                  <path d={arc(1)} stroke="var(--line)" />
                  <path
                    d={arc(Math.max(0.005, k / 100))}
                    stroke={
                      k >= 50 ? "#f54749" : k >= 25 ? "#ff951e" : "#13bd79"
                    }
                  />
                </svg>
                <b>{k}%</b>
                <small>{t("Congestion")}</small>
              </span>
              <span className="measures">
                <span>
                  <Gauge />
                  <span>
                    <strong>{a.avg}</strong> km/h
                    <small>{t("Avg. speed")}</small>
                  </span>
                </span>
                <span>
                  <TriangleAlert />
                  <span>
                    <strong>
                      {s.replay || (!s.incidentProvider && !s.incidents.length)
                        ? "–"
                        : s.incidents.length}
                    </strong>
                    <small>{t("Incidents")}</small>
                  </span>
                </span>
              </span>
            </button>
          ) : (
            <div className="no-flow">
              <small>
                {out
                  ? "Traffic coverage is limited to Bhubaneswar."
                  : s.issue || "No traffic observations."}
              </small>
              <button
                className="link"
                onClick={() => (out ? reset() : panel("sources"))}
              >
                {out ? "Return to Bhubaneswar" : "View sources"}
              </button>
            </div>
          ))}
      </div>
      <div className="credits">
        <span className="scale" style={{ width: scale / len }}>
          {meters(scale)}
        </span>
        <span>
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
          >
            © OpenStreetMap
          </a>
          {(out || s.zoom < 11.6) && (
            <>
              {" "}
              ·{" "}
              <a
                href="https://openfreemap.org"
                target="_blank"
                rel="noreferrer"
              >
                OpenFreeMap
              </a>{" "}
              · © OpenMapTiles
            </>
          )}
          {["satellite", "hybrid", "compare"].includes(s.theme) && (
            <>
              {" "}
              ·{" "}
              <a
                href={
                  import.meta.env.VITE_SATELLITE_CREDIT_URL ||
                  "https://maps.eox.at"
                }
                target="_blank"
                rel="noreferrer"
              >
                {import.meta.env.VITE_SATELLITE_ATTRIBUTION ||
                  "Sentinel-2 © EOX 2016"}
              </a>
            </>
          )}
          {s.source === "TomTom" && " · © TomTom"}
          {s.theme === "terrain" && " · Mapzen terrain"} ·{" "}
          <button onClick={() => open("sources")}>Sources</button>
        </span>
      </div>
      {s.reportPin && (
        <div className="toast">
          Tap the map to place the report.{" "}
          <button onClick={() => panel("report")}>Cancel</button>
        </div>
      )}
      {s.replay && s.panel !== "replay" && (
        <button className="toast" onClick={() => panel("replay")}>
          Replay · {clock(s.replay)} · Controls
        </button>
      )}
    </>
  );
}
function GpsControl({ device }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const fixes = candidates(),
    fix = fixes[0];
  const label = device
    ? !fix
      ? "Waiting for GPS"
      : fix.speed == null
        ? "My GPS"
        : Math.round(fix.speed) + " km/h"
    : "Fleet GPS · " + fixes.length;
  return (
    <div className="source-hint glass">
      <button title="View GPS readings" onClick={() => panel("vehicles")}>
        {label}
      </button>
      <button
        aria-label="Stop GPS tracking"
        onClick={() => {
          disconnect();
          toast("GPS disconnected.");
        }}
      >
        Stop
      </button>
    </div>
  );
}
function App() {
  const s = useS();
  return (
    <main
      className={
        (s.dark ? "dark " : "") +
        (s.panel ? "has-sheet " : "") +
        (s.preview ? "preview " : "") +
        (["layers", "settings", "share", "weather", "sources"].includes(s.panel)
          ? "on-right"
          : "")
      }
      lang={s.lang}
    >
      <div id="map" className={s.theme === "light" ? "light-map" : ""} />
      <div
        id="comparison"
        style={{ clipPath: "inset(0 " + (100 - s.split) + "% 0 0)" }}
      />
      {s.ready ? (
        <>
          <Markers />
          {s.theme === "compare" && (
            <>
              <div className="split-line" style={{ left: s.split + "%" }} />
              <input
                className="split"
                type="range"
                aria-label="Compare satellite imagery"
                min="2"
                max="98"
                value={s.split}
                onChange={(e) => set({ split: +e.target.value })}
              />
            </>
          )}
          <Header />
          {s.gps && <GpsControl device={s.gpsKind === "device"} />}
          <Controls />
          <HUD />
          {s.panel && <Sheets key={s.panel} />}
        </>
      ) : (
        <div className="loading">
          <img src="/radar.svg" alt="" />
          {s.error || "Loading RoadRadar…"}
          {s.error && <button onClick={() => location.reload()}>Retry</button>}
        </div>
      )}
      {s.notice && (
        <div className="toast" role="status">
          {s.notice}
        </div>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")).render(<App />);
initCity()
  .then(init)
  .catch((e) => {
    console.error(e);
    set({ error: "Map loading failed. Check your connection." });
  });
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") panel();
  if (
    e.key === "/" &&
    !(
      e.target instanceof Element &&
      e.target.closest("input,select,textarea,[contenteditable]")
    )
  ) {
    e.preventDefault();
    panel("search");
  }
});
if (import.meta.env.PROD && "serviceWorker" in navigator)
  window.addEventListener("load", () =>
    navigator.serviceWorker
      .register("/sw.js")
      .catch(() => console.warn("Offline mode unavailable")),
  );
