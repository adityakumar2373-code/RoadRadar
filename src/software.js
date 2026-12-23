import { flowUrl } from "./flowTiles.js";
import RBush from "rbush";
import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";
import { get, city, net, set, toast, colors, level } from "./store.js";
import {
  rad,
  mx,
  dist,
  clamp,
  local,
  along,
  lerp,
  readBin,
  landmarks,
} from "./geo.js";
import {
  satellite,
  satZoom,
  dem,
  palette,
  landColor,
  linear,
  components,
} from "./style.js";
const tile = ([x, y], z) => [
  ((x + 180) / 360) * 2 ** z,
  ((1 - Math.asinh(Math.tan(y * rad)) / Math.PI) / 2) * 2 ** z,
];
const coord = (x, y, z) => [
  (x / 2 ** z) * 360 - 180,
  Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) / rad,
];
const tiles = new Map(),
  blocks = new Map();
let template,
  last = 0;
async function request(mode, x, y, z, dark, key, redraw) {
  try {
    let tpl =
      mode === "flow" ? flowUrl(get()) : mode === "sat" ? satellite : dem;
    if (mode === "world") {
      template ??= fetch("https://tiles.openfreemap.org/planet")
        .then((r) => r.json())
        .then((v) => v.tiles[0]);
      tpl = await template;
    }
    const url = tpl
      .replace("{z}", z)
      .replace("{x}", (x + 2 ** z) % 2 ** z)
      .replace("{y}", y);
    const r = await fetch(url);
    if (!r.ok) throw Error();
    const c = document.createElement("canvas"),
      g = c.getContext("2d"),
      p = palette(dark);
    if (mode === "world") {
      c.width = c.height = 512;
      const data = new VectorTile(
        new Pbf(new Uint8Array(await r.arrayBuffer())),
      );
      g.fillStyle = p.bg;
      g.fillRect(0, 0, 512, 512);
      for (const k of [
        "landcover",
        "park",
        "water",
        "boundary",
        "transportation",
        "place",
      ]) {
        const l = data.layers[k];
        if (!l) continue;
        for (let i = 0; i < l.length; i++) {
          const f = l.feature(i),
            kind = String(f.properties.class ?? ""),
            s = 512 / f.extent;
          if (
            (k === "place" &&
              !["city", "state", "country", "town", "suburb"].includes(kind)) ||
            (k === "landcover" && !["grass", "wood", "forest"].includes(kind))
          )
            continue;
          for (const a of f.loadGeometry()) {
            if (k === "place") {
              if (i > 16) continue;
              g.font = "600 15px sans-serif";
              g.textAlign = "center";
              g.fillStyle = p.text;
              g.fillText(
                String(f.properties["name:en"] || f.properties.name || ""),
                a[0].x * s,
                a[0].y * s,
              );
              continue;
            }
            g.beginPath();
            for (const t of a) g.lineTo(t.x * s, t.y * s);
            if (f.type === 3) {
              g.fillStyle = k === "water" ? p.water : p.park;
              g.fill();
            } else {
              const big = ["primary", "trunk", "motorway"].includes(kind);
              g.strokeStyle =
                k === "boundary" || kind === "rail"
                  ? p.rail
                  : big && !dark
                    ? "#f9c989"
                    : p.street;
              g.lineWidth = big ? 3.4 : 1.2;
              g.stroke();
            }
          }
        }
      }
    } else {
      const img = await createImageBitmap(await r.blob());
      c.width = c.height = mode === "flow" ? img.width : 256;
      g.drawImage(img, 0, 0, c.width, c.height);
      img.close();
      if (mode === "relief") {
        const pixels = g.getImageData(0, 0, 256, 256),
          a = pixels.data,
          h = (i) => a[i] * 256 + a[i + 1] + a[i + 2] / 256;
        for (let i = 0; i < a.length - 1024; i += 4) {
          const v = (h(i + 4) + h(i + 1024) - 2 * h(i)) * 5;
          a[i] = a[i + 1] = a[i + 2] = v > 0 ? 255 : 0;
          a[i + 3] = Math.min(112, Math.abs(v));
        }
        g.putImageData(pixels, 0, 0);
      }
    }
    tiles.set(key, c);
    redraw();
  } catch {
    template = null;
    setTimeout(() => tiles.delete(key), 20000);
    if (Date.now() - last > 20000) {
      last = Date.now();
      toast(
        mode === "flow"
          ? "Some TomTom traffic tiles are unavailable."
          : "Some map tiles could not load. Check your connection.",
      );
    }
  }
}
const angle = (a) => (((a % 360) + 540) % 360) - 180;
export class SoftwareMap {
  constructor() {
    this.canvas = document.createElement("canvas");
    this.canvas.style.cssText =
      "width:100%;height:100%;touch-action:none;cursor:grab";
    this.canvas.tabIndex = 0;
    this.canvas.ariaLabel = "Interactive map";
    document.querySelector("#map").replaceChildren(this.canvas);
    this.g = this.canvas.getContext("2d");
    this.events = {};
    const { center, zoom, pitch, bearing } = get();
    /** @type {{center: [number, number], zoom: number, pitch: number, bearing: number}} */
    this.cam = { center, zoom, pitch, bearing };
    this.land = new RBush();
    this.land.load(
      city.land.map(([k, path]) => {
        let minX = Infinity,
          minY = Infinity,
          maxX = -Infinity,
          maxY = -Infinity;
        for (const [x, y] of path) {
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);
        }
        return { minX, minY, maxX, maxY, k, path };
      }),
    );
    this.bind();
    const resize = () => {
      this.w = innerWidth;
      this.h = innerHeight;
      this.dpr = Math.min(2, devicePixelRatio);
      this.canvas.width = this.w * this.dpr;
      this.canvas.height = this.h * this.dpr;
      this.transform();
      this.redraw();
    };
    resize();
    window.addEventListener("resize", resize);
  }
  on(name, fn) {
    (this.events[name] ??= []).push(fn);
  }
  emit(name, e) {
    this.events[name]?.forEach((fn) => fn(e));
  }
  getZoom() {
    return this.cam.zoom;
  }
  getPitch() {
    return this.cam.pitch;
  }
  getBearing() {
    return this.cam.bearing;
  }
  getCenter() {
    return { toArray: () => this.cam.center };
  }
  transform() {
    const c = this.cam;
    this.m = mx(c.center[1]);
    this.k = (512 * 2 ** c.zoom) / (360 * this.m);
    this.co = Math.cos(c.bearing * rad);
    this.si = Math.sin(c.bearing * rad);
    this.cp = Math.cos(c.pitch * rad);
    this.sp = Math.sin(c.pitch * rad);
    this.focus = this.h * 1.32;
  }
  project(p, h = 0) {
    const x = (p[0] - this.cam.center[0]) * this.m * this.k,
      y = (this.cam.center[1] - p[1]) * 111320 * this.k;
    const a = x * this.co + y * this.si,
      b = y * this.co - x * this.si,
      t = h * this.k,
      f = this.focus / Math.max(1, this.focus - b * this.sp - t * this.cp);
    return {
      x: this.w / 2 + a * f,
      y: this.h / 2 + (b * this.cp - t * this.sp) * f,
      f,
    };
  }
  /** @param {readonly number[]} point */
  unproject([x, y]) {
    const u = x - this.w / 2,
      v = y - this.h / 2,
      b = v / Math.max(0.095, this.cp + (v * this.sp) / this.focus),
      a = u * (1 - (b * this.sp) / this.focus);
    return [
      this.cam.center[0] + (a * this.co - b * this.si) / this.k / this.m,
      this.cam.center[1] - (b * this.co + a * this.si) / this.k / 111320,
    ];
  }
  box() {
    const a = [
        [0, 0],
        [this.w, 0],
        [0, this.h],
        [this.w, this.h],
      ].map((p) => this.unproject(p)),
      x = a.map((p) => p[0]),
      y = a.map((p) => p[1]);
    return {
      minX: Math.min(...x),
      maxX: Math.max(...x),
      minY: Math.min(...y),
      maxY: Math.max(...y),
    };
  }
  stop() {
    cancelAnimationFrame(this.anim);
    this.anim = 0;
    return this;
  }
  isMoving() {
    return !!this.anim;
  }
  jumpTo(c, end = true) {
    const a = { ...this.cam, ...c };
    this.cam = {
      center: [angle(a.center[0]), clamp(a.center[1], -84, 84)],
      pitch: clamp(a.pitch, 0, 76),
      zoom: clamp(a.zoom, 2, 20),
      bearing: angle(a.bearing),
    };
    this.transform();
    this.redraw();
    this.emit("move");
    if (end) this.emit("moveend");
  }
  flyTo(c) {
    this.stop();
    const a = this.cam,
      b = { ...a, ...c },
      t = performance.now();
    const step = (now) => {
      const u = clamp((now - t) / Math.max(1, c.duration ?? 400), 0, 1),
        k = u * u * (3 - 2 * u);
      this.jumpTo(
        {
          center: lerp(a.center, b.center, k),
          zoom: a.zoom + (b.zoom - a.zoom) * k,
          pitch: a.pitch + (b.pitch - a.pitch) * k,
          bearing: a.bearing + angle(b.bearing - a.bearing) * k,
        },
        u === 1,
      );
      this.anim = u < 1 ? requestAnimationFrame(step) : 0;
    };
    this.anim = requestAnimationFrame(step);
  }
  easeTo(c) {
    this.flyTo(c);
  }
  bind() {
    const el = this.canvas,
      ptr = new Map();
    let moved = 0,
      click,
      tid;
    el.oncontextmenu = (e) => e.preventDefault();
    el.onpointerdown = (e) => {
      this.stop();
      el.setPointerCapture(e.pointerId);
      click = [e.clientX, e.clientY];
      ptr.set(e.pointerId, click);
      moved = ptr.size > 1 ? 10 : 0;
      el.style.cursor = "grabbing";
    };
    el.onpointermove = (e) => {
      const p = ptr.get(e.pointerId);
      if (!p) return;
      const q = [e.clientX, e.clientY],
        dx = q[0] - p[0],
        dy = q[1] - p[1];
      if (moved <= 4 && moved + Math.abs(dx) + Math.abs(dy) > 4)
        this.emit("dragstart");
      moved += Math.abs(dx) + Math.abs(dy);
      const a = this.unproject(p),
        b = this.unproject(q),
        c = this.cam.center;
      if (ptr.size > 1) {
        const h = [...ptr.entries()].find(([i]) => i !== e.pointerId)[1],
          d = (p) => Math.hypot(p[0] - h[0], p[1] - h[1]) || 1,
          ang = (p) => Math.atan2(p[1] - h[1], p[0] - h[0]) / rad;
        this.jumpTo(
          {
            zoom: this.cam.zoom + Math.log2(d(q) / d(p)),
            bearing: this.cam.bearing + ang(p) - ang(q),
            center: c.map((v, i) => v + (a[i] - b[i]) * 0.5),
          },
          false,
        );
      } else if (e.buttons === 2 || e.shiftKey)
        this.jumpTo(
          {
            bearing: this.cam.bearing - dx * 0.6,
            pitch: this.cam.pitch - dy * 0.45,
          },
          false,
        );
      else this.jumpTo({ center: c.map((v, i) => v + a[i] - b[i]) }, false);
      ptr.set(e.pointerId, q);
    };
    el.onpointerup = (e) => {
      el.style.cursor = "grab";
      ptr.delete(e.pointerId);
      this.emit("moveend");
      if (moved < 5 && e.button === 0)
        this.emit("click", {
          lngLat: { toArray: () => this.unproject(click) },
          point: { x: click[0], y: click[1] },
        });
    };
    el.onpointercancel = (e) => ptr.delete(e.pointerId);
    el.ondblclick = (e) =>
      this.easeTo({
        zoom: this.cam.zoom + 1,
        center: this.unproject([e.clientX, e.clientY]),
      });
    el.onwheel = (e) => {
      e.preventDefault();
      this.stop();
      const p = [e.clientX, e.clientY],
        a = this.unproject(p);
      this.jumpTo(
        { zoom: this.cam.zoom - clamp(e.deltaY * 0.003, -0.8, 0.8) },
        false,
      );
      const b = this.unproject(p);
      this.jumpTo(
        { center: this.cam.center.map((v, i) => v + a[i] - b[i]) },
        false,
      );
      clearTimeout(tid);
      tid = setTimeout(() => this.emit("moveend"), 130);
    };
    el.onkeydown = (e) => {
      const d = {
        ArrowUp: [0, -95],
        ArrowDown: [0, 95],
        ArrowRight: [95, 0],
        ArrowLeft: [-95, 0],
      }[e.key];
      if (d)
        this.easeTo({
          center: this.unproject([this.w / 2 + d[0], this.h / 2 + d[1]]),
        });
      if (["+", "=", "-"].includes(e.key))
        this.easeTo({ zoom: this.cam.zoom + (e.key === "-" ? -1 : 1) });
    };
  }
  redraw = () => {
    if (this.dirty) return;
    this.dirty = requestAnimationFrame(() => {
      this.dirty = 0;
      this.draw();
    });
  };
  visible(p, n = 20) {
    return p.x >= -n && p.y >= -n && p.x <= this.w + n && p.y <= this.h + n;
  }
  path(path, z = 0) {
    const g = this.g;
    for (let i = 0; i < path.length; i++) {
      const p = this.project(path[i], z);
      i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y);
    }
  }
  raster(mode) {
    const b = this.box(),
      g = this.g;
    let z = clamp(
      Math.round(this.cam.zoom) + (mode === "world" || mode === "flow" ? 0 : 1),
      1,
      mode === "flow" ? 16 : mode === "sat" ? satZoom : 14,
    );
    let a = tile([b.minX, b.maxY], z),
      c = tile([b.maxX, b.minY], z);
    while ((c[0] - a[0]) * (c[1] - a[1]) > 64 && z > 1) {
      z--;
      a = a.map((i) => i / 2);
      c = c.map((i) => i / 2);
    }
    const overlay = mode === "flow" ? flowUrl(get()) : "";
    if (overlay && z < 6) return;
    const nw = tile([68, 38], z),
      se = tile([98, 6], z);
    for (let x = Math.floor(a[0]); x <= c[0]; x++)
      for (let y = Math.floor(a[1]); y <= c[1]; y++) {
        if (y < 0 || y >= 2 ** z) continue;
        if (
          overlay &&
          (x < Math.floor(nw[0]) ||
            x > se[0] ||
            y < Math.floor(nw[1]) ||
            y > se[1])
        )
          continue;
        const k = [overlay || mode, z, x, y, get().dark].join("-");
        if (!tiles.has(k)) {
          if (tiles.size > 180) tiles.delete(tiles.keys().next().value);
          tiles.set(k, null);
          request(mode, x, y, z, get().dark, k, this.redraw);
        }
        const img = tiles.get(k);
        if (!img) continue;
        const n = this.cam.pitch > 5 ? 8 : 1;
        for (let i = 0; i < n; i++)
          for (let j = 0; j < n; j++) {
            const at = (i, j) => this.project(coord(x + i / n, y + j / n, z)),
              l = at(i, j),
              r = at(i + 1, j),
              u = at(i, j + 1),
              s = img.width / n;
            g.save();
            g.transform(
              (r.x - l.x) / s,
              (r.y - l.y) / s,
              (u.x - l.x) / s,
              (u.y - l.y) / s,
              l.x,
              l.y,
            );
            g.drawImage(img, i * s, j * s, s, s, 0, 0, s + 0.6, s + 0.6);
            g.restore();
          }
      }
  }
  draw() {
    const s = get(),
      g = this.g,
      z = this.cam.zoom,
      p = palette(s.dark),
      sat = ["satellite", "hybrid"].includes(s.theme),
      world = z < 11.6 || !local(this.cam.center),
      b = this.box();
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.lineJoin = "round";
    g.lineCap = "round";
    g.fillStyle = p.bg;
    g.fillRect(0, 0, this.w, this.h);
    const roads = net.visible(b);
    if (sat) this.raster("sat");
    else if (world) this.raster("world");
    if (!world && !sat) {
      for (const { k, path } of this.land.search(b)) {
        g.beginPath();
        this.path(path);
        if (linear.includes(k)) {
          g.lineWidth =
            k === "rail"
              ? clamp(this.k * 5, 2, 12)
              : k === "runway"
                ? this.k * 52
                : k === "taxiway"
                  ? this.k * 20
                  : Math.max(1, this.k * (k === "river" ? 18 : 6));
          g.strokeStyle = ["rail", "runway", "taxiway"].includes(k)
            ? p.rail
            : p.water;
          g.stroke();
          if (k === "rail") {
            g.strokeStyle = p.bg;
            g.lineWidth *= 0.54;
            g.setLineDash([5, 4]);
            g.stroke();
            g.setLineDash([]);
          }
        } else {
          g.fillStyle = landColor(k, p);
          g.fill();
        }
      }
      if (s.theme === "terrain") this.raster("relief");
      for (let j = 0; j < 3; j++) {
        if (!j && z < 12.4) continue;
        const w = [
          clamp(this.k * 4, 1.1, 70),
          clamp(this.k * 6, 1.85, 118),
          clamp(this.k * 8, 4, 155),
        ][j];
        g.beginPath();
        for (const r of roads)
          if (clamp(r.rank - 1, 0, 2) === j) this.path(r.path);
        g.strokeStyle = p.case;
        g.lineWidth = w + (j === 2 ? 1.9 : 0.88);
        g.stroke();
        g.strokeStyle = p.street;
        g.lineWidth = w;
        g.stroke();
      }
    } else if (s.theme === "hybrid") {
      g.strokeStyle = "#ffffffa0";
      g.lineWidth = 1.4;
      g.beginPath();
      for (const r of roads) if (r.rank >= 3) this.path(r.path);
      g.stroke();
    }
    if (!world && z >= 14.2 && s.buildings) this.build(b, s.dark, sat);
    if (z >= 6 && flowUrl(s)) this.raster("flow");
    if (z >= 6) this.flow(roads, s, z);
    if (!world && s.labels && s.theme !== "satellite")
      this.names(roads, s, sat);
    if (s.theme === "compare") {
      g.save();
      g.beginPath();
      g.rect(0, 0, (this.w * s.split) / 100, this.h);
      g.clip();
      this.raster("sat");
      g.restore();
    }
  }
  build(b, dark, sat) {
    const g = this.g;
    for (const k of city.blocks) {
      const [x, y] = k.split("-").map(Number);
      if (
        x / 100 > b.maxX ||
        (x + 1) / 100 < b.minX ||
        y / 100 > b.maxY ||
        (y + 1) / 100 < b.minY
      )
        continue;
      if (!blocks.has(k)) {
        blocks.set(k, []);
        readBin(k)
          .then((v) => {
            blocks.set(k, v);
            this.redraw();
          })
          .catch(() => {});
        continue;
      }
      for (const [path, h, kind, base] of blocks.get(k)) {
        if (!this.visible(this.project(path[0]), 100)) continue;
        const height =
          h ||
          { apartments: 16, commercial: 13, office: 18, hotel: 18 }[kind] ||
          7;
        if (this.cam.pitch > 4) {
          g.save();
          g.translate(5, -2);
          g.beginPath();
          this.path(path, base);
          g.fillStyle = "#15223538";
          g.fill();
          g.restore();
          for (let i = 1; i < path.length; i++) {
            const a = this.project(path[i - 1], base),
              b = this.project(path[i], base),
              r = this.project(path[i], height),
              l = this.project(path[i - 1], height);
            g.beginPath();
            g.moveTo(a.x, a.y);
            g.lineTo(b.x, b.y);
            g.lineTo(r.x, r.y);
            g.lineTo(l.x, l.y);
            g.fillStyle = dark
              ? b.x > a.x
                ? "#26374c"
                : "#344560"
              : b.x > a.x
                ? "#a6b1c4"
                : "#bcc8d5";
            g.fill();
          }
        }
        g.beginPath();
        this.path(path, height);
        g.fillStyle = dark ? "#41516a" : sat ? "#e6ebf180" : "#d8dfe9";
        g.fill();
        g.strokeStyle = dark ? "#50627c" : "#c1ccda";
        g.lineWidth = 0.7;
        g.stroke();
      }
    }
  }
  flow(roads, s, z) {
    const g = this.g,
      rows = roads
        .filter(
          (r) =>
            (s.flows.has(r.id) || s.closures.has(r.id)) &&
            r.rank >= (z < 11 ? 6 : z < 12.5 ? 4 : 3),
        )
        .sort((a, b) => +!!a.tags.bridge - +!!b.tags.bridge || a.rank - b.rank);
    g.save();
    if (z >= 16.6)
      for (const r of rows) {
        const w = Math.max(4, this.k * 3.45 * (r.lanes || (r.one ? 1 : 2)));
        g.beginPath();
        this.path(r.path);
        g.strokeStyle = s.dark ? "#435068" : "#8795a6";
        g.lineWidth = w + 1.5;
        g.stroke();
        if (r.lanes > 1 || !r.one) {
          g.strokeStyle = r.one ? "#ffffff" : "#fff6b4";
          g.setLineDash([this.k * 2.6, this.k * 3.2]);
          g.lineWidth = Math.max(0.7, this.k * 0.14);
          g.stroke();
          g.setLineDash([]);
        }
      }
    if (s.theme === "heatmap" && s.showFlow) {
      g.globalAlpha = 0.44;
      for (const r of rows) {
        const l = s.closures.has(r.id) ? 5 : level(s.flows.get(r.id));
        if (!l) continue;
        for (let n = 0; n < r.length; n += Math.max(50, 26 / this.k)) {
          const { x, y } = this.project(along(r.path, n).coord);
          if (!this.visible({ x, y }, 50)) continue;
          const gr = g.createRadialGradient(x, y, 0, x, y, 52);
          gr.addColorStop(0, colors[l]);
          gr.addColorStop(1, colors[l] + "00");
          g.fillStyle = gr;
          g.fillRect(x - 52, y - 52, 104, 104);
        }
      }
    } else if (s.showFlow) {
      const w = clamp(4.65 * 1.24 ** (z - 13), 1.1, 12);
      for (const border of [true, false]) {
        if (border && z > 16.5) continue;
        g.globalAlpha = z > 16.5 ? 0.28 : z > 15 ? 0.8 : 1;
        for (const r of rows) {
          g.strokeStyle = border
            ? s.dark
              ? "#12213c"
              : "#fff"
            : colors[s.closures.has(r.id) ? 5 : level(s.flows.get(r.id))];
          g.lineWidth =
            (r.rank === 3 ? 0.72 : r.rank >= 6 ? 1.14 : 1) * w +
            (border ? 1.9 : 0);
          g.beginPath();
          this.path(r.path);
          g.stroke();
        }
      }
    }
    g.globalAlpha = 1;
    if (z >= 15 && s.labels)
      for (const r of roads)
        if (r.one && r.rank > 1 && r.length > 32) {
          for (let i = 22; i < r.length; i += Math.max(24, 117 / this.k)) {
            const a = along(r.path, i),
              p = this.project(a.coord);
            if (!this.visible(p)) continue;
            g.save();
            g.translate(p.x, p.y);
            g.rotate((a.angle - this.cam.bearing) * rad);
            g.beginPath();
            g.moveTo(-2.4, 1.5);
            g.lineTo(0, -1.5);
            g.lineTo(2.4, 1.5);
            g.lineWidth = 1.6;
            g.strokeStyle = s.showFlow || z >= 16.6 ? "white" : "#758299";
            g.stroke();
            g.restore();
          }
        }
    for (const r of components(s)) {
      g.beginPath();
      this.path(r.path);
      g.strokeStyle = "white";
      g.lineWidth = 9;
      g.stroke();
      g.strokeStyle = r.selected ? "#2763ff" : "#92aff1";
      g.lineWidth = 6;
      g.stroke();
    }
    g.restore();
  }
  names(roads, s, sat) {
    const z = this.cam.zoom,
      p = palette(s.dark),
      halo = sat ? "#132039" : p.halo,
      ink = sat ? "white" : p.text,
      g = this.g,
      placed = [];
    const text = (
      name,
      x,
      y,
      size,
      color = ink,
      weight = 500,
      rotate = 0,
      pad = 6,
    ) => {
      if (!this.visible({ x, y })) return;
      g.font = weight + " " + size + 'px "Inter Variable",sans-serif';
      g.textAlign = "center";
      g.textBaseline = "middle";
      const len = g.measureText(name).width,
        hw =
          (Math.abs(Math.cos(rotate)) * len +
            Math.abs(Math.sin(rotate)) * size) /
            2 +
          pad,
        hh =
          (Math.abs(Math.sin(rotate)) * len +
            Math.abs(Math.cos(rotate)) * size) /
            2 +
          pad;
      if (
        placed.some(
          ([l, t, r, b]) =>
            l < x + hw && r > x - hw && t < y + hh && b > y - hh,
        )
      )
        return;
      placed.push([x - hw, y - hh, x + hw, y + hh]);
      g.save();
      g.translate(x, y);
      g.rotate(rotate);
      g.strokeStyle = halo;
      g.lineWidth = size > 20 ? 4 : 3;
      g.strokeText(name, 0, 0);
      g.fillStyle = color;
      g.fillText(name, 0, 0);
      g.restore();
      return true;
    };
    for (const v of landmarks) {
      const a = this.project(v.coord);
      if (!local(v.coord)) continue;
      if (v.kind === "city" && z < 14.7)
        text(
          v.name,
          a.x,
          a.y,
          clamp(25 + (z - 13) * 4, 18, 32),
          sat || s.dark ? "white" : "#243655",
          710,
          0,
          15,
        );
      if (v.kind === "locality" && z < 16.5) {
        g.letterSpacing = "1.35px";
        text(
          v.name.toUpperCase(),
          a.x,
          a.y,
          clamp(11.6 + z - 13, 10.5, 15),
          ink,
          640,
          0,
          12,
        );
        g.letterSpacing = "0px";
      }
    }
    const used = new Set();
    for (const r of roads) {
      if (
        !r.name ||
        used.has(r.name) ||
        (r.rank < 3 && z < 15) ||
        r.length * this.k < 100 ||
        (r.name === "Service Road" && z < 15)
      )
        continue;
      const mid = Math.floor((r.path.length - 1) / 2),
        a = this.project(r.path[mid]),
        b = this.project(r.path[mid + 1]);
      let rot = Math.atan2(b.y - a.y, b.x - a.x);
      if (Math.abs(rot) > Math.PI / 2) rot += Math.PI;
      if (
        text(
          r.name,
          (a.x + b.x) / 2 + Math.sin(rot) * 11,
          (a.y + b.y) / 2 - Math.cos(rot) * 11,
          clamp(11.5 + z - 13, 11, 14),
          ink,
          520,
          rot,
          10,
        )
      )
        used.add(r.name);
    }
    if (z >= 15 && !s.preview && !s.follow)
      for (const p of city.places) {
        const a = this.project(p.coord);
        if (p.name.length < 36) text(p.name, a.x, a.y, 12, ink, 510, 0, 12);
      }
  }
}
