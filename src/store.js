import { create } from "zustand";
import {
  readBin,
  place,
  road,
  Network,
  named,
  HOME,
  dist,
  local,
  along,
  clamp,
} from "./geo.js";
export function read(k, d) {
  try {
    return JSON.parse(localStorage.getItem("rr-" + k)) ?? d;
  } catch {
    return d;
  }
}
export function save(k, v) {
  try {
    localStorage.setItem("rr-" + k, JSON.stringify(v));
  } catch {
    toast("Browser storage unavailable.");
  }
}
const hash = new URLSearchParams(location.hash.slice(1)),
  param = (k, d, min, max) => {
    let n = Number.parseFloat(hash.get(k));
    return n >= min && n <= max ? n : d;
  };
export const homeZoom = () => (innerWidth < 650 ? 12.7 : 13.05);
export const api = (import.meta.env?.VITE_API_URL || "").replace(/\/$/, "");
export const useS = create(() => ({
  ready: false,
  error: "",
  panel: null,
  notice: "",
  /** @type {[number, number]} */
  center: [param("x", HOME[0], -180, 180), param("y", HOME[1], -84, 84)],
  zoom: param("z", homeZoom(), 2, 20),
  bearing: param("b", 0, -180, 180),
  pitch: param("p", 0, 0, 76),
  theme: read("theme", "standard"),
  dark: read("dark", false),
  auto: read("auto", false),
  lang: read("lang", "en"),
  split: 50,
  buildings: true,
  labels: true,
  showFlow: true,
  showEvents: true,
  showCars: true,
  weatherLayer: false,
  weather: null,
  weatherError: false,
  location: null,
  stats: true,
  selected: null,
  reportPin: false,
  reportCoord: null,
  recents: read("recents", []),
  favs: read("favs", []),
  saved: read("saved", []),
  alerts: read("alerts", []),
  drafts: read("drafts", []),
  mode: "live",
  source: "No traffic feed",
  incidentProvider: "",
  incidentTime: 0,
  incidentWarning: "Waiting for an incident feed.",
  gpsKind: "",
  sharing: false,
  broadcasting: false,
  learning: null,
  learningError: false,
  flows: new Map(),
  closures: new Set(),
  incidents: [],
  updated: 0,
  issue: "",
  gps: false,
  vehicle: null,
  follow: false,
  street: false,
  paused: false,
  rate: 1,
  quality: read("quality", "Auto"),
  carCount: 0,
  start: null,
  end: null,
  travel: "car",
  routes: [],
  ri: 0,
  preview: false,
  progress: 0,
  replay: null,
  playing: false,
  software: false,
}));
export const get = useS.getState,
  set = useS.setState;
export function store(k, v) {
  save(k, v);
  set({ [k]: v });
}
let timer;
export function toast(notice, t = 3500) {
  clearTimeout(timer);
  set({ notice });
  timer = setTimeout(() => set({ notice: "" }), t);
}
export function panel(name = null, selected) {
  set({
    panel: name,
    reportPin: false,
    playing: false,
    ...(selected ? { selected } : {}),
    ...(name !== "vehicle"
      ? { vehicle: null, follow: false, street: false }
      : {}),
    ...(name !== "routes" ? { preview: false } : {}),
  });
}
export const open = (k) => panel(get().panel === k ? null : k);
export function theme(k) {
  store("theme", k);
  if (["light", "standard", "dark"].includes(k)) {
    store("auto", false);
    store("dark", k === "dark");
  }
}
export let city, net;
export async function initCity() {
  city = await readBin("city");
  city.roads = city.roads.map(road);
  city.places = city.places.map(place);
  city.roadNames = city.roads
    .filter((r) => r.name || r.ref)
    .sort((a, b) => b.length - a.length)
    .map((r) => ({
      name: named(r) + (r.name && r.ref ? " · " + r.ref : ""),
      kind: "road",
      coord: along(r.path, r.length / 2).coord,
    }));
  net = new Network(city.roads);
}
export const colors = [
    "#12bc79",
    "#ffc125",
    "#ff8526",
    "#f54749",
    "#b32443",
    "#222737",
  ],
  levels = ["Free flow", "Moderate", "Slow", "Heavy", "Severe", "Closed"];
export const ratio = (f) => (f.closed ? 0 : clamp(f.speed / f.free, 0, 1));
export function level(f) {
  const k = ratio(f);
  return f.closed
    ? 5
    : k >= 0.8
      ? 0
      : k >= 0.59
        ? 1
        : k >= 0.4
          ? 2
          : k >= 0.22
            ? 3
            : 4;
}
export const types = [
  "Accident",
  "Construction",
  "Traffic jam",
  "Breakdown",
  "Road closure",
  "Waterlogging",
  "Diversion",
  "Public event",
  "Weather",
];
let revision = 0,
  lastAlert = 0,
  stream,
  refreshTimer;
export function summary(flows) {
  let sum = 0,
    speed = 0,
    slow = 0,
    n = flows.size;
  for (const f of flows.values()) {
    sum += 1 - ratio(f);
    speed += f.speed;
    slow += level(f) >= 2 ? 1 : 0;
  }
  return {
    avg: Math.round(speed / (n || 1)),
    load: Math.round((100 * sum) / (n || 1)),
    dense: Math.round((100 * slow) / (n || 1)),
    n,
  };
}
function alerts(flows) {
  if (Date.now() - lastAlert < 300000) return;
  for (const a of get().alerts) {
    const f = flows.get(a.road);
    if (!f || 100 * (1 - ratio(f)) < a.threshold) continue;
    lastAlert = Date.now();
    const body = a.name + " · " + levels[level(f)] + " · " + f.speed + " km/h";
    toast(body);
    if ("Notification" in window && Notification.permission === "granted")
      navigator.serviceWorker?.ready
        .then((reg) =>
          reg.showNotification("RoadRadar traffic alert", {
            body,
            tag: "traffic",
            icon: "/radar.svg",
          }),
        )
        .catch(() => {});
    break;
  }
}

export const isFresh = (t, ms = 300000) =>
  Number.isFinite(t) && Date.now() - t < ms && t <= Date.now() + 30000;
const noTraffic = () => ({
  learning: null,
  learningError: false,
  flows: new Map(),
  closures: new Set(),
  incidents: [],
  updated: 0,
  source: "Unavailable",
  incidentWarning: "Incident feed unavailable.",
  incidentProvider: "",
  incidentTime: 0,
});
export function closureIds(incidents) {
  const ids = new Set();
  for (const i of incidents) {
    if (
      i.kind !== "Road closure" ||
      !["HERE", "TomTom"].includes(i.source) ||
      !Array.isArray(i.closedWays)
    )
      continue;
    for (const id of i.closedWays) if (net.byId.get(id)?.one) ids.add(id);
  }
  return ids;
}
// Keep closure reports out of speed aggregates and forecast observations.
export function routingFlows({ flows, closures }) {
  if (!closures?.size) return flows;
  const result = new Map(flows);
  for (const id of closures) result.set(id, { id, closed: true });
  return result;
}
export function feedState(d) {
  const current = isFresh(d.timestamp);
  const provider = ["TomTom", "HERE"].includes(d.provider) ? d.provider : null;
  const flows = new Map();
  if (current && provider && !d.issue)
    for (const f of d.flows || []) {
      if (
        net.byId.has(f.id) &&
        isFresh(f.timestamp) &&
        Number.isFinite(f.speed) &&
        f.speed >= 0 &&
        f.speed < 250 &&
        Number.isFinite(f.free) &&
        f.free > 0 &&
        f.free < 250
      ) {
        flows.set(f.id, { ...f, speed: f.closed ? 0 : f.speed });
      }
    }
  const incidentTime = d.incidentTime ?? d.timestamp;
  const incidentProvider =
    isFresh(incidentTime) && ["TomTom", "HERE"].includes(d.incidentProvider)
      ? d.incidentProvider
      : "";
  const incidents = (d.incidents || []).filter(
    (i) =>
      Array.isArray(i.coord) &&
      i.coord.length === 2 &&
      i.coord.every(Number.isFinite) &&
      ((i.source === "Community · verified" && isFresh(i.time, 21600000)) ||
        (incidentProvider &&
          i.source === incidentProvider &&
          (!i.end || i.end > Date.now()))),
  );
  return {
    flows,
    closures: closureIds(incidents),
    incidents,
    sharing: !api && d.sharing === true,
    learning:
      current && Array.isArray(d.learning)
        ? d.learning.filter((r) => flows.has(r.id))
        : null,
    learningError: !!d.learningError,
    source: flows.size ? provider : "No traffic feed",
    updated: flows.size ? d.timestamp : 0,
    incidentProvider,
    incidentTime,
    incidentWarning: incidentProvider
      ? ""
      : d.incidentWarning || "Incident coverage unavailable.",
    issue: flows.size
      ? ""
      : d.issue ||
        (!current
          ? "Observations expired."
          : "No matched roads with fresh speeds."),
  };
}
export async function connect() {
  const rev = ++revision;
  stream?.close();
  clearTimeout(refreshTimer);
  set({
    ...noTraffic(),
    replay: null,
    playing: false,
    preview: false,
    routes: [],
    ri: 0,
    issue: "Connecting to traffic service…",
  });
  const receive = (d) => {
    if (revision !== rev || get().replay) return;
    const update = feedState(d);
    set(update);
    alerts(update.flows);
  };
  async function refresh() {
    try {
      const r = await fetch((api || "/api") + "/traffic", {
        signal: AbortSignal.timeout(30000),
        cache: "no-store",
      });
      if (!r.ok || !r.headers.get("content-type")?.includes("application/json"))
        throw Error();
      receive(await r.json());
    } catch {
      if (rev === revision && !get().replay)
        set({
          ...noTraffic(),
          issue: "Traffic service unavailable. Check the API configuration.",
        });
    }
    if (!api && rev === revision && typeof window !== "undefined")
      refreshTimer = setTimeout(refresh, 120000);
  }
  await refresh();
  if (!api || rev !== revision) return;
  stream = new EventSource(api + "/stream");
  stream.onmessage = (e) => {
    try {
      receive(JSON.parse(e.data));
    } catch {
      if (rev === revision && !get().replay)
        set({ ...noTraffic(), issue: "Invalid provider response." });
    }
  };
  stream.onerror = () => {
    if (rev === revision && !get().replay)
      set({ ...noTraffic(), issue: "Feed interrupted. Reconnecting…" });
  };
}
export function startData() {
  connect();
  const expire = () => {
    const s = get();
    if (s.replay) return;
    if (s.updated && !isFresh(s.updated))
      set({
        updated: 0,
        learning: null,
        flows: new Map(),
        source: "Unavailable",
        issue: "Speed observations expired.",
      });
    if (s.incidentProvider && !isFresh(s.incidentTime))
      set({
        incidentProvider: "",
        incidentWarning: "Incident coverage expired.",
      });
    const incidents = s.incidents.filter((i) =>
      i.source === "Community · verified"
        ? isFresh(i.time, 21600000)
        : isFresh(s.incidentTime) && (!i.end || i.end > Date.now()),
    );
    if (incidents.length !== s.incidents.length)
      set({ incidents, closures: closureIds(incidents) });
  };
  setInterval(expire, 5000);
  document.addEventListener("visibilitychange", expire);
  setInterval(daylight, 30000);
  weather();
  setInterval(() => weather(true), 600000);
}
export const zone = () =>
  get().weather?.zone ||
  (local(get().center)
    ? "Asia/Kolkata"
    : Intl.DateTimeFormat().resolvedOptions().timeZone);
export const night = () => {
  const h = +new Intl.DateTimeFormat("en-GB", {
    hour: "numeric",
    hourCycle: "h23",
    timeZone: zone(),
  }).format(new Date());
  return h >= 18 || h < 6;
};
export function daylight() {
  if (get().auto && get().dark !== night())
    set({ dark: night(), theme: "standard" });
}
let previous, controller;
useS.subscribe((s, p) => {
  if (s.weatherLayer && !p.weatherLayer) weather(true);
});
export async function weather(force = false) {
  const coord = get().center;
  if (
    !force &&
    previous &&
    dist(previous, coord) < (get().weatherLayer ? 700 : 9000)
  )
    return;
  if (previous && dist(previous, coord) > 9000)
    set({ weather: null, weatherError: false });
  previous = coord;
  controller?.abort();
  const c = (controller = new AbortController());
  try {
    const r = await fetch(
      (import.meta.env?.VITE_WEATHER_URL ||
        "https://api.open-meteo.com/v1/forecast") +
        "?latitude=" +
        coord[1].toFixed(2) +
        "&longitude=" +
        coord[0].toFixed(2) +
        "&timezone=auto&current=temperature_2m,weather_code,wind_speed_10m,visibility,precipitation",
      { signal: AbortSignal.any([c.signal, AbortSignal.timeout(10000)]) },
    );
    const d = await r.json(),
      o = d.current;
    if (
      !Number.isFinite(o.temperature_2m) ||
      ![o.wind_speed_10m, o.visibility, o.precipitation, o.weather_code].every(
        Number.isFinite,
      ) ||
      !o.time
    )
      throw Error();
    set({
      weather: {
        temp: Math.round(o.temperature_2m),
        code: o.weather_code,
        wind: o.wind_speed_10m,
        visibility: o.visibility / 1000,
        rain: o.precipitation,
        time: o.time,
        zone: d.timezone,
        coord,
      },
      weatherError: false,
    });
  } catch {
    if (!c.signal.aborted) set({ weather: null, weatherError: true });
  }
  daylight();
}
