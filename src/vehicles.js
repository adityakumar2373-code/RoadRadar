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
  cars = [],
  visible = [],
  signals = [],
  gpsFixes = [],
  token = "",
  gpsTimer = 0;
const picked = [];
export function choose(car) {
  if (car.id.startsWith("SIM-") || car.authorized) {
    set({ vehicle: car, follow: false, street: false });
    panel("vehicle");
  }
}
export function candidates() {
  return get().gps
    ? gpsFixes.filter((c) => Date.now() - c.timestamp < 30000)
    : picked.map((i) => i.car);
}
export function hitCar(p) {
  if (!get().showCars) return false;
  const hit = picked.find((t) => Math.hypot(t.x - p.x, t.y - p.y) <= t.r);
  if (!hit) return false;
  choose(hit.car);
  return true;
}
export function disconnect() {
  clearInterval(gpsTimer);
  token = "";
  gpsTimer = 0;
  gpsFixes = [];
  set({ gps: false, vehicle: null, follow: false, street: false });
}
export async function startGPS(access) {
  if (get().replay || get().mode !== "live")
    return toast("Select Live traffic in Data sources first.");
  if (!api || !access)
    return toast("An authorized GPS service and viewer token are required.");
  disconnect();
  token = access;
  set({ gps: true, showCars: true });
  const poll = async () => {
    const key = token;
    try {
      const response = await fetch(api + "/gps", {
        headers: { Authorization: "Bearer " + key },
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) throw Error();
      const fixes = await response.json();
      if (token !== key) return;
      gpsFixes = fixes
        .filter((c) => c.authorized && Date.now() - c.timestamp < 30000)
        .map((c) => ({ ...c, road: net.nearest(c.coord, 15).road?.id || 0 }));
      if (!gpsTimer) gpsTimer = setInterval(poll, 5000);
    } catch {
      if (token === key) {
        clearInterval(gpsTimer);
        gpsTimer = 0;
        gpsFixes = [];
        token = "";
        set({ vehicle: null, follow: false });
        toast("GPS feed unavailable or access denied. No positions displayed.");
      }
    }
  };
  await poll();
}
export function camera(street, follow = true) {
  const car = get().vehicle;
  if (!car) return;
  set({ showCars: true, street, follow: false });
  map
    .stop()
    .flyTo({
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
  const worker = new Worker(new URL("./cars.worker.js", import.meta.url), {
    type: "module",
  });
  let prev = new Map(),
    last = 0,
    lastFrame = 0,
    lastSet = 0,
    lastView = 0,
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
  function send(full = false) {
    const s = get();
    worker.postMessage({
      running: s.showCars && !s.gps && !document.hidden,
      rate: s.rate,
      paused: s.paused,
      flows: full ? s.flows : undefined,
      view: {
        box: box(),
        zoom: m.getZoom(),
        center: m.getCenter().toArray(),
        cap: s.quality === "High" ? 200 : s.quality === "Low" ? 45 : cap,
        selected: s.vehicle?.id,
      },
    });
    lastView = performance.now();
  }
  worker.postMessage({
    roads: city.roads.filter((r) => r.rank >= 3),
    objects: city.objects,
  });
  worker.onmessage = ({ data }) => {
    prev = new Map(cars.map((c) => [c.id, c]));
    cars = data.cars;
    signals = data.signals;
    last = performance.now();
  };
  const resize = () => {
    const d = Math.min(2, devicePixelRatio);
    canvas.width = innerWidth * d;
    canvas.height = innerHeight * d;
    g.setTransform(d, 0, 0, d, 0, 0);
  };
  resize();
  send(true);
  window.addEventListener("resize", resize);
  m.on("style.load", gpu);
  m.on("moveend", () => {
    if ((!get().follow && !get().preview) || performance.now() - lastView > 450)
      send();
    gpu();
  });
  document.addEventListener("visibilitychange", () => send());
  useS.subscribe((s, p) => {
    const data = s.flows !== p.flows;
    if (!s.gps && p.gps) {
      clearInterval(gpsTimer);
      token = "";
      gpsTimer = 0;
      gpsFixes = [];
    }
    if (s.mode !== p.mode || s.replay !== p.replay) {
      cars = [];
      prev.clear();
      picked.length = 0;
    }
    if (
      data ||
      s.paused !== p.paused ||
      s.rate !== p.rate ||
      s.quality !== p.quality ||
      s.showCars !== p.showCars ||
      s.gps !== p.gps ||
      s.vehicle?.id !== p.vehicle?.id
    )
      send(data);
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
    if (moving && time - lastView > 500) send();
    const px = (512 * 2 ** z) / (360 * mx(s.center[1])),
      u = Math.min(1, (time - last) / 67);
    const list = s.gps
      ? gpsFixes.filter((c) => Date.now() - c.timestamp < 30000)
      : cars;
    visible = [];
    picked.length = 0;
    g.clearRect(0, 0, innerWidth, innerHeight);
    if (z >= 16.4) {
      if (!s.gps && s.showCars)
        for (const [coord, red] of signals) {
          const p = m.project(coord);
          g.fillStyle = "#263245";
          g.beginPath();
          g.roundRect(p.x - 5, p.y - 19, 10, 20, 3);
          g.fill();
          for (let i = 0; i < 2; i++) {
            g.beginPath();
            g.arc(p.x, p.y - 14 + i * 9, 3, 0, Math.PI * 2);
            g.fillStyle =
              (red ? 0 : 1) === i ? (red ? "#ff4343" : "#28ec96") : "#667489";
            g.fill();
          }
        }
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
        if (!raw.authorized && !s.flows.has(raw.road)) continue;
        const old = prev.get(raw.id),
          car = old
            ? {
                ...raw,
                coord: lerp(old.coord, raw.coord, u),
                angle: old.angle + (raw.angle - old.angle) * u,
              }
            : raw;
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
          s.software &&
          z >= 16.5 &&
          visible.length >= (s.quality === "Low" ? 16 : moving ? 27 : 55)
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
        if (isNight && z >= 15) {
          g.fillStyle = "#ffeab05e";
          g.beginPath();
          g.moveTo(-w * 0.4, -l / 2);
          g.lineTo(-w, -l * 1.4);
          g.lineTo(w, -l * 1.4);
          g.lineTo(w * 0.4, -l / 2);
          g.fill();
        }
        if (z < 16.5) compact(g, car, w, l);
        g.restore();
        if (z >= 16.5 && !ready.has(car.type))
          drawModel(g, car, p.x, p.y, scale, a, pitch, isNight || s.dark);
        if (z >= 16.5 && (car.braking || isNight)) {
          g.save();
          g.translate(p.x, p.y);
          g.rotate(a * rad);
          g.fillStyle = car.braking ? "#ff2222" : "#cc4242";
          for (const j of [-1, 1]) g.fillRect(j * w * 0.3 - 1, l * 0.42, 3, 2);
          g.restore();
        }
      }
    if (ready.size && z >= 16.5) m.triggerRepaint();
    if (selected && s.follow && !m.isMoving()) {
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
        if (++missing > 9) {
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
