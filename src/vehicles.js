import {
  get,
  set,
  api,
  toast,
  useS,
  panel,
  net,
  city,
  night,
} from "./store.js";
import { move, rad, mx, lerp, dist } from "./geo.js";
import { startTrip, extendTrip } from "./trip.js";
import { sizes, paints, mesh } from "./models.js";
const shapes = new Map();
function tint(c, k) {
  const a = parseInt(c.slice(1), 16);
  return (
    "rgb(" +
    [a >> 16, (a >> 8) & 255, a & 255].map((x) => Math.round(x * k)).join(",") +
    ")"
  );
}
export function drawModel(g, car, x, y, scale, angle, pitch, dim = false) {
  if (!shapes.has(car.type)) shapes.set(car.type, mesh(car.type));
  const a = angle * rad,
    p = pitch * rad,
    cs = Math.cos(a),
    sn = Math.sin(a),
    cp = Math.cos(p),
    sp = Math.sin(p);
  const project = ([u, v, h]) => {
    const z = v * cs - u * sn;
    return [
      x + (u * cs + v * sn) * scale,
      y - (z * cp + h * sp) * scale,
      -z * sp + h * cp,
    ];
  };
  const faces = shapes
    .get(car.type)
    .map((f) => {
      const pts = f.points.map(project),
        depth = pts.reduce((s, p) => s + p[2], 0) / pts.length;
      return { pts, depth, color: f.color };
    })
    .sort((a, b) => a.depth - b.depth);
  for (const f of faces) {
    const [o, b, c] = f.pts;
    const color =
      f.color === "paint"
        ? paints[car.color]
        : f.color === "tail"
          ? car.braking
            ? "#ff3026"
            : "#c72832"
          : f.color === "head"
            ? "#fff5c9"
            : f.color;
    const light =
      0.72 +
      (0.28 *
        Math.abs(
          (b[0] - o[0]) * (c[1] - b[1]) - (b[1] - o[1]) * (c[0] - b[0]),
        )) /
        (Math.hypot(...b.map((v, i) => v - o[i])) *
          Math.hypot(...c.map((v, i) => v - b[i])) || 1);
    g.beginPath();
    for (const q of f.pts) g.lineTo(q[0], q[1]);
    g.closePath();
    g.fillStyle = tint(color, light * (dim ? 0.83 : 1));
    g.fill();
  }
}
function compact(g, car, w, l) {
  const body =
    car.type === 7
      ? "#f4c220"
      : car.type === 9
        ? "#3080df"
        : car.type === 10
          ? "#efb220"
          : car.type === 15
            ? "#ed4350"
            : paints[car.color];
  function rect(x, y, w, h, r, c) {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fillStyle = c;
    g.fill();
  }
  rect(-w / 2 - 0.8, -l / 2 - 0.75, w + 1.6, l + 1.5, w * 0.28, "#263349bf");
  rect(-w / 2, -l / 2, w, l, w * 0.25, body);
  rect(-w * 0.43, -l * 0.33, w * 0.86, l * 0.66, w * 0.19, "#253750");
  rect(-w * 0.37, -l * 0.15, w * 0.74, l * 0.37, w * 0.14, body);
  rect(-w * 0.34, -l * 0.43, w * 0.68, l * 0.061, 1, "#ffffffad");
  for (const j of [-1, 1])
    rect(w * j * 0.298 - w * 0.1, l * 0.37, w * 0.22, l * 0.073, 1, "#ff4f45");
}
let map,
  visible = [],
  gpsFixes = [],
  token = "",
  gpsTimer = 0;

const picked = [];
let watcher = null,
  session = 0;
let totals = startTrip();
export const tripStats = () => totals;
const current = (c) =>
  c?.authorized === true &&
  Number.isFinite(c.timestamp) &&
  Date.now() - c.timestamp >= -5000 &&
  Date.now() - c.timestamp < 30000;
export function candidates() {
  return get().gps && !get().replay ? gpsFixes.filter(current) : [];
}
export function choose(car) {
  if (!current(car) || !candidates().some((f) => f.id === car.id))
    return toast("This GPS fix has expired.");
  set({ vehicle: car, follow: false, street: false });
  panel("vehicle");
}
export function hitCar(p) {
  if (!get().showCars) return false;
  const hit = picked.find((t) => Math.hypot(t.x - p.x, t.y - p.y) <= t.r);
  if (!hit) return false;
  choose(hit.car);
  return true;
}

let writer = "",
  reader = "",
  shareTimer,
  shareEnd;
export async function copyViewer() {
  if (!reader)
    return toast("Waiting for a fresh GPS fix with accuracy within 100 m.");
  try {
    await navigator.clipboard.writeText(reader);
    toast("Viewer code copied. Send privately to a trusted person.");
  } catch {
    toast("Allow clipboard access to copy the code.");
  }
}
const send = (secret, method, value = undefined) =>
  fetch("/api/gps", {
    method,
    redirect: "error",
    cache: "no-store",
    keepalive: method === "DELETE",
    headers: {
      Authorization: "Bearer " + secret,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(value),
    signal: AbortSignal.timeout(8000),
  });
export function stopSharing() {
  clearTimeout(shareTimer);
  clearTimeout(shareEnd);
  const secret = writer;
  writer = reader = "";
  if (secret) {
    set({ broadcasting: false });
    send(secret, "DELETE").catch(() => {});
  }
}
export function sharePosition() {
  if (writer || !get().sharing || get().gpsKind !== "device" || get().replay)
    return;
  const secret = Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
  writer = secret;
  set({ broadcasting: true });
  shareEnd = setTimeout(stopSharing, 3600000);
  let previous = 0;
  async function publish() {
    if (writer !== secret) return;
    const fix = candidates()[0];
    if (fix?.device && fix.timestamp > previous && fix.accuracy <= 100) {
      try {
        const res = await send(secret, "POST", {
          consent: true,
          lng: fix.coord[0],
          lat: fix.coord[1],
          speed: fix.speed,
          type: fix.type,
          accuracy: fix.accuracy,
          angle: fix.headingKnown ? fix.angle : null,
          timestamp: fix.timestamp,
        });
        if (!res.ok) throw Error();
        const data = await res.json();
        if (writer !== secret) {
          send(secret, "DELETE").catch(() => {});
          return;
        }
        if (!/^[a-f0-9]{64}$/.test(data.viewer)) throw Error();
        reader = data.viewer;
        previous = fix.timestamp;
      } catch {
        if (writer === secret) {
          stopSharing();
          toast("GPS sharing failed. Sharing stopped.");
        }
        return;
      }
    }
    if (writer === secret) shareTimer = setTimeout(publish, 4000);
  }
  publish();
}
function clearFeed() {
  stopSharing();
  session++;
  totals = startTrip();
  clearInterval(gpsTimer);
  if (watcher !== null) navigator.geolocation.clearWatch(watcher);
  watcher = null;
  gpsTimer = 0;
  gpsFixes = [];
  visible = [];
  map?.triggerRepaint?.();
  picked.length = 0;
  token = "";
}
export function disconnect() {
  clearFeed();
  set({
    gps: false,
    gpsKind: "",
    vehicle: null,
    carCount: 0,
    follow: false,
    street: false,
  });
  if (get().panel === "vehicle") panel("vehicles");
}
function fixRoad(c) {
  if (c.accuracy > 50) return { ...c, road: 0 };
  const near = net.nearest(c.coord, 20);
  return { ...c, road: near.road?.id || 0 };
}
export function startDevice(type) {
  if (get().replay) return toast("Return to now before using GPS.");
  if (!map) return toast("Please wait for the map to load.");
  if (!navigator.geolocation)
    return toast("Location is unavailable in this browser.");
  disconnect();
  const run = session;
  set({ gps: true, gpsKind: "device", showCars: true });
  let first = true;
  const fail = () => {
    if (session !== run) return;
    disconnect();
    toast("No location fix. Check location permission and GPS reception.");
  };
  try {
    watcher = navigator.geolocation.watchPosition(
      ({ coords: c, timestamp }) => {
        if (run !== session) return;
        const point = fixRoad({
          id: "My device",
          type,
          authorized: true,
          device: true,
          color: 0,
          angle: Number.isFinite(c.heading) ? c.heading : 0,
          headingKnown: Number.isFinite(c.heading),
          speed:
            Number.isFinite(c.speed) && c.speed >= 0 ? c.speed * 3.6 : null,
          accuracy: c.accuracy,
          coord: [c.longitude, c.latitude],
          timestamp,
        });
        if (!current(point) || timestamp <= gpsFixes[0]?.timestamp) return;
        totals = extendTrip(totals, gpsFixes[0], point);
        gpsFixes = [point];
        if (first) {
          first = false;
          map.flyTo({
            center: point.coord,
            zoom: 16.3,
            pitch: 0,
            duration: 650,
          });
          toast("Receiving this device’s location.");
        }
      },
      fail,
      { enableHighAccuracy: true, maximumAge: 0, timeout: 25000 },
    );
  } catch {
    fail();
  }
}
export async function startGPS(access) {
  if (get().replay) return toast("Return to now before using GPS.");
  if ((!api && !get().sharing) || !access)
    return toast("A secure fleet API and viewer token are required.");
  if (
    api &&
    !/^https:\/\//i.test(api) &&
    !/^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(api) &&
    !/^\/(?!\/)/.test(api)
  )
    return toast("Fleet access requires HTTPS.");
  disconnect();
  const run = session;
  token = access;
  set({ gps: true, gpsKind: "fleet", showCars: true });
  async function poll() {
    if (run !== session) return;
    try {
      const res = await fetch((api || "/api") + "/gps", {
        headers: { Authorization: "Bearer " + token },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) throw Error();
      const fixes = await res.json();
      if (run !== session) return;
      gpsFixes = fixes
        .filter(
          (c) =>
            current(c) &&
            /^GPS-[a-f0-9]{12}$/.test(c.id) &&
            Number.isInteger(c.type) &&
            sizes[c.type] &&
            ((!api && c.speed === null) ||
              (Number.isFinite(c.speed) && c.speed >= 0 && c.speed <= 230)) &&
            Number.isFinite(c.angle) &&
            Array.isArray(c.coord) &&
            c.coord.length === 2 &&
            c.coord.every(Number.isFinite) &&
            Math.abs(c.coord[0]) <= 180 &&
            Math.abs(c.coord[1]) <= 84 &&
            c.angle >= 0 &&
            c.angle < 360,
        )
        .map(fixRoad);
      if (!gpsTimer) gpsTimer = setInterval(poll, 5000);
    } catch {
      if (run === session) {
        disconnect();
        toast("GPS feed unavailable or access denied. No positions displayed.");
      }
    }
  }
  await poll();
}
export function camera(street, follow = true) {
  const car = get().vehicle;
  if (!car) return;
  set({ showCars: true, street, follow: false });
  map.stop().flyTo({
    center: car.coord,
    zoom: street ? 19.6 : 18.35,
    pitch: street ? 75 : 57,
    bearing: car.angle,
    duration: 760,
  });
  setTimeout(() => {
    if (get().vehicle?.id === car.id) set({ follow, street });
  }, 805);
}
export function fleet(m, box) {
  map = m;
  const canvas = document.createElement("canvas"),
    g = canvas.getContext("2d");
  canvas.style.cssText =
    "position:absolute;inset:0;pointer-events:none;width:100%;height:100%";
  document.querySelector("#map").append(canvas);
  let lastFrame = 0,
    lastSet = 0,
    missing = 0,
    cap = innerWidth < 720 ? 70 : 155,
    isNight = night();
  const ready = new Set();
  let loading = false;
  async function gpu() {
    if (
      get().software ||
      m.getZoom() < 16.5 ||
      m.getLayer("fleet3d") ||
      loading
    )
      return;
    loading = true;
    try {
      const { vehicleLayer } = await import("./gpu.js");
      if (!m.getLayer("fleet3d") && m.getStyle())
        m.addLayer(
          vehicleLayer(
            () => visible,
            ready,
            () => isNight,
          ),
        );
    } catch {
      ready.clear();
    } finally {
      loading = false;
    }
  }
  const resize = () => {
    const d = Math.min(2, devicePixelRatio);
    canvas.width = innerWidth * d;
    canvas.height = innerHeight * d;
    g.setTransform(d, 0, 0, d, 0, 0);
  };
  resize();

  window.addEventListener("resize", resize);
  m.on("style.load", gpu);
  m.on("moveend", gpu);
  window.addEventListener("pagehide", disconnect);
  useS.subscribe((s, p) => {
    if (!s.gps && p.gps) clearFeed();
    if (s.gps && (!s.showCars || s.replay)) disconnect();
  });
  setInterval(() => {
    isNight = night();
  }, 60000);
  const draw = (time) => {
    requestAnimationFrame(draw);
    const s = get(),
      z = m.getZoom(),
      pitch = m.getPitch(),
      moving = s.follow || s.preview,
      elapsed = time - lastFrame;
    if (
      document.hidden ||
      elapsed <
        (s.quality === "Low" || (s.software && moving)
          ? 32
          : !moving && z < 15
            ? 31
            : 15)
    )
      return;
    if (s.quality === "Auto" && z >= 16 && elapsed > 60 && elapsed < 300)
      cap = Math.max(42, cap - 2);
    lastFrame = time;
    const px = (512 * 2 ** z) / (360 * mx(s.center[1]));
    const list = candidates();
    const hadCars = visible.length > 0;
    visible = [];
    picked.length = 0;
    g.clearRect(0, 0, innerWidth, innerHeight);
    if (hadCars && ready.size && !list.length) m.triggerRepaint();
    if (z >= 16.4) {
      if (z > 17 || pitch > 30)
        for (const [kind, x, y] of city.objects) {
          if (kind === "traffic_signals") continue;
          const p = m.project([x, y]);
          if (p.x < 0 || p.y < 0 || p.x > innerWidth || p.y > innerHeight)
            continue;
          const h = Math.min(40, px * 4.7 * Math.sin(pitch * rad));
          g.fillStyle = "#546577";
          g.fillRect(p.x - 1, p.y - h, 2, h);
          if (kind === "toll_booth") {
            g.fillStyle = "#2668db";
            g.fillRect(p.x - 7, p.y - h, 14, 8);
          } else {
            g.beginPath();
            g.arc(
              p.x,
              p.y - h,
              kind === "tree" ? Math.max(4, px * 1.6) : 2.4,
              0,
              Math.PI * 2,
            );
            g.fillStyle =
              kind === "tree" ? "#439d70" : isNight ? "#ffeaa4" : "#7b90a3";
            g.fill();
          }
        }
    }
    let selected = null;
    if (s.showCars)
      for (const raw of list) {
        const car = raw;
        const active = s.vehicle?.id === car.id;
        if (active) selected = car;
        const p = s.software
          ? m.project(car.coord, car.alt)
          : m.project(car.coord);
        if (
          p.x < -35 ||
          p.y < -35 ||
          p.x > innerWidth + 35 ||
          p.y > innerHeight + 35
        )
          continue;
        const [width, length] = sizes[car.type],
          scale = Math.max((z < 14 ? 14.5 : 16) / length, px * (p.f || 1));
        const w = Math.max(7.3, width * scale),
          l = Math.min(175, length * scale),
          a = car.angle - m.getBearing();
        if (
          !active &&
          (visible.length >= cap ||
            (s.software &&
              z >= 16.5 &&
              visible.length >= (s.quality === "Low" ? 16 : moving ? 27 : 55)))
        )
          continue;
        if (
          !active &&
          picked.some(
            (t) =>
              Math.hypot(t.x - p.x, t.y - p.y) <
              (z < 17 ? l * 1.25 : Math.max(w * 1.25, l * 0.56)),
          )
        )
          continue;
        visible.push(car);
        picked.push({ x: p.x, y: p.y, r: Math.max(12, l * 0.54), car });
        g.save();
        g.translate(p.x, p.y);
        g.rotate(a * rad);
        if (active) {
          g.strokeStyle = "#2764ff";
          g.fillStyle = "#337cff2a";
          g.lineWidth = 2.5;
          g.beginPath();
          g.arc(0, 0, l * 0.67 + 4, 0, Math.PI * 2);
          g.fill();
          g.stroke();
        }
        g.fillStyle = "#101c3129";
        g.beginPath();
        g.roundRect(-w / 2 + 1, -l / 2 + 2, w + 1, l + 1, 3);
        g.fill();
        if (z < 16.5) compact(g, car, w, l);
        g.restore();
        if (z >= 16.5 && !ready.has(car.type))
          drawModel(g, car, p.x, p.y, scale, a, pitch, isNight || s.dark);
      }
    if (ready.size && z >= 16.5) m.triggerRepaint();
    if (
      selected &&
      s.follow &&
      !m.isMoving() &&
      (dist(m.getCenter().toArray(), selected.coord) > 0.5 ||
        Math.abs(((selected.angle - m.getBearing() + 540) % 360) - 180) > 0.5)
    ) {
      const b = m.getBearing(),
        heading =
          b +
          (((selected.angle - b + 540) % 360) - 180) *
            Math.min(1, elapsed * 0.003);
      m.jumpTo({
        center: s.street ? move(selected.coord, heading, 5) : selected.coord,
        bearing: heading,
      });
    }
    if (time - lastSet > 250) {
      lastSet = time;
      if (s.vehicle && !selected) {
        if (++missing >= 1) {
          panel();
          toast("Vehicle left coverage. Tracking stopped.");
          missing = 0;
        }
      } else missing = 0;
      if (s.carCount !== visible.length || selected)
        set({
          carCount: visible.length,
          ...(selected ? { vehicle: selected } : {}),
        });
    }
  };
  requestAnimationFrame(draw);
}
