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
  mode: "demo",
  source: "RoadRadar demo",
  flows: new Map(),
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
const events = [
  [
    "Accident",
    "Jayadev Vihar flyover",
    85.82405,
    20.29538,
    "High",
    14,
    "Two vehicles involved. One lane is obstructed.",
  ],
  [
    "Construction",
    "Rasulgarh Square",
    85.86,
    20.2952,
    "Moderate",
    9,
    "Road repairs near the junction. Allow extra time.",
  ],
  [
    "Traffic jam",
    "Rajmahal Square",
    85.83883,
    20.2648,
    "High",
    12,
    "Traffic is queuing on the approach to the flyover.",
  ],
  [
    "Construction",
    "Fire Station Square",
    85.7993,
    20.2797,
    "Moderate",
    6,
    "Maintenance in the left lane.",
  ],
  [
    "Breakdown",
    "Satya Nagar",
    85.85044,
    20.2764,
    "Moderate",
    7,
    "A stalled car is slowing traffic at the junction.",
  ],
  [
    "Road closure",
    "Patia",
    85.8261,
    20.349,
    "High",
    22,
    "Temporary closure for resurfacing. Use another route.",
  ],
  [
    "Waterlogging",
    "Old Town",
    85.831,
    20.237,
    "Moderate",
    11,
    "Standing water along the kerb.",
  ],
  [
    "Diversion",
    "Chandrasekharpur",
    85.8224,
    20.321,
    "Low",
    4,
    "Short diversion at the junction.",
  ],
  [
    "Public event",
    "Khandagiri",
    85.786,
    20.259,
    "Low",
    5,
    "Expect pedestrian traffic near the entrance.",
  ],
];
const hotspots = [
  [85.824, 20.2954, 680, 0.79],
  [85.8341, 20.297, 420, 0.45],
  [85.854, 20.295, 670, 0.64],
  [85.8401, 20.273, 1050, 0.62],
  [85.839, 20.265, 460, 0.8],
  [85.828, 20.26, 600, 0.48],
  [85.811, 20.288, 690, 0.5],
  [85.8183, 20.275, 570, 0.74],
  [85.791, 20.268, 620, 0.58],
  [85.862, 20.283, 520, 0.6],
  [85.8335, 20.287, 750, 0.4],
  [85.826, 20.352, 700, 0.8],
  [85.847, 20.253, 750, 0.47],
  [85.812, 20.32, 800, 0.55],
];
export const types = [...new Set([...events.map((e) => e[0]), "Weather"])];
let demoItems,
  closure = 0,
  stream,
  revision = 0,
  lastAlert = 0;
export const recorded = [];
export function demoFlow(r, time) {
  const [x, y] = along(r.path, r.length * 0.5).coord;
  let pressure = 0;
  for (const [a, b, radius, p] of hotspots) {
    const d = ((x - a) * 104000) ** 2 + ((y - b) * 111000) ** 2;
    if (d < radius * radius * 7)
      pressure = Math.max(
        pressure,
        p * Math.exp(-d / (radius * radius * 1.55)),
      );
  }
  const k =
    Math.sin((x + y) * 411 + Math.sin(time / 340000) * 0.4) * 0.066 +
    Math.cos(x * 203 - y * 135 + time / 480000) * 0.085;
  const free = r.limit || [12, 20, 30, 38, 48, 55, 72][r.rank],
    closed = r.id === closure,
    load = clamp(0.147 + k + pressure - (r.rank < 3 ? 0.13 : 0), 0.03, 0.94);
  return {
    id: r.id,
    free,
    closed,
    speed: closed ? 0 : Math.round(free * (1 - load)),
    confidence: 0,
    timestamp: time,
  };
}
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
function demo() {
  const updated = Date.now(),
    flows = new Map();
  for (const r of city.roads)
    if (r.rank >= 3) flows.set(r.id, demoFlow(r, updated));
  recorded.push({ time: updated, flows });
  if (recorded.length > 120) recorded.shift();
  set({
    mode: "demo",
    flows,
    incidents: demoItems,
    updated,
    source: "RoadRadar demo",
    incidentWarning: "",
    issue: "",
  });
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
export async function connect(live) {
  const rev = ++revision;
  stream?.close();
  set({
    replay: null,
    playing: false,
    gps: false,
    vehicle: null,
    follow: false,
    preview: false,
    routes: [],
    ri: 0,
  });
  if (!live) return demo();
  const empty = {
    flows: new Map(),
    incidents: [],
    updated: 0,
    source: "No traffic feed",
    incidentWarning: "",
  };
  set({
    ...empty,
    mode: "live",
    issue: api
      ? "Connecting…"
      : "No provider configured. Connect the API service to see observed traffic.",
  });
  if (!api) return;
  function receive(d) {
    if (revision !== rev || get().replay) return;
    if (!d.timestamp || Date.now() - d.timestamp > 300000 || d.issue)
      return set({
        ...empty,
        incidents: (d.incidents || []).filter(
          (i) =>
            i.source === "Community · verified" &&
            Date.now() - i.time < 21600000,
        ),
        issue: d.issue || "Observations expired.",
      });
    const flows = new Map(
      d.flows
        .filter(
          (f) =>
            f.free > 0 &&
            f.speed >= 0 &&
            Date.now() - f.timestamp < 300000 &&
            f.timestamp <= Date.now() + 30000 &&
            net.byId.has(f.id),
        )
        .map((f) => [f.id, f]),
    );
    set({
      source: d.provider,
      incidentWarning: d.incidentWarning || "",
      flows,
      updated: d.timestamp,
      incidents: d.incidents,
      issue: flows.size ? "" : "No flow observations available.",
    });
    alerts(flows);
  }
  try {
    const r = await fetch(api + "/traffic", {
      signal: AbortSignal.timeout(16000),
    });
    if (!r.ok) throw Error();
    receive(await r.json());
  } catch {
    if (rev === revision)
      set({ ...empty, issue: "Traffic service unavailable." });
  }
  if (rev !== revision) return;
  stream = new EventSource(api + "/stream");
  stream.onmessage = (e) => receive(JSON.parse(e.data));
  stream.onerror = () => {
    if (revision === rev && !get().replay)
      set({ ...empty, issue: "Feed interrupted. Reconnecting…" });
  };
}
export function startData() {
  demoItems = events.map(([kind, name, x, y, severity, delay, detail], i) => {
    const hit = net.nearest([x, y], 600, 3);
    if (kind === "Road closure") closure = hit.road?.id;
    return {
      kind,
      name,
      coord: hit.coord,
      severity,
      delay,
      detail,
      id: "demo-" + i,
      time: Date.now() - (5 + i * 4) * 60000,
      source: "Demo scenario",
    };
  });
  connect(import.meta.env?.VITE_START_LIVE === "true");
  setInterval(() => {
    daylight();
    const s = get();
    if (s.replay) return;
    if (s.mode === "demo" && !s.paused) demo();
    if (s.mode === "live" && s.updated && Date.now() - s.updated > 300000)
      set({
        issue: "Observations expired.",
        flows: new Map(),
        incidents: [],
        updated: 0,
      });
  }, 30000);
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
