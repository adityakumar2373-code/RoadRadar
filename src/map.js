import { flowUrl, syncFlow } from "./flowTiles.js";
import ml from "maplibre-gl";
import { SoftwareMap } from "./software.js";
import {
  style,
  fc,
  feature,
  flowData,
  journeys,
  satelliteSource,
} from "./style.js";
import {
  HOME,
  local,
  dist,
  along,
  mx,
  lerp,
  heading,
  readBin,
  rank,
  length,
} from "./geo.js";
import {
  useS,
  get,
  set,
  city,
  net,
  panel,
  store,
  homeZoom,
  startData,
  routingFlows,
  weather,
  toast,
} from "./store.js";
import { fleet, hitCar } from "./vehicles.js";
export let map;
let world,
  compare,
  restoreZoom = 0,
  seq = 0,
  key = "",
  worker,
  revision = 0;
const cache = new Map();
export const box = () => {
  if (get().software) return map.box();
  const b = map.getBounds();
  return {
    minX: b.getWest(),
    minY: b.getSouth(),
    maxX: b.getEast(),
    maxY: b.getNorth(),
  };
};
export const view = (
  center,
  zoom = map.getZoom(),
  pitch = map.getPitch(),
  bearing = map.getBearing(),
  duration = 900,
) =>
  map.stop().flyTo({ center, zoom, pitch, bearing, duration, essential: true });
export const reset = () => {
  set({ follow: false, preview: false });
  view(HOME, homeZoom(), 0, 0);
};
export const adjust = (c) => map.easeTo({ ...c, duration: 340 });
export function toggle3D() {
  const active = map.getPitch() < 10;
  if (active) restoreZoom = map.getZoom();
  view(
    map.getCenter().toArray(),
    active ? Math.max(16.4, map.getZoom()) : restoreZoom || map.getZoom(),
    active ? 58 : 0,
    active ? map.getBearing() - 20 : 0,
    1150,
  );
}
export function go(p) {
  store(
    "recents",
    [p, ...get().recents.filter((a) => a.name !== p.name)].slice(0, 8),
  );
  panel("place", p);
  view(
    p.coord,
    p.kind === "city" ? 13 : p.kind === "locality" ? 15 : 16.4,
    0,
    0,
  );
}
export function locate(cb) {
  if (!navigator.geolocation)
    return toast("Location unavailable on this device.");
  toast("Finding your location…", 10500);
  navigator.geolocation.getCurrentPosition(
    (p) => {
      const coord = [p.coords.longitude, p.coords.latitude];
      set({ location: coord });
      view(coord, 16, 0, 0);
      toast("Location found");
      if (typeof cb === "function")
        cb({ name: "My location", kind: "GPS", coord });
    },
    (e) =>
      toast(
        e.code === 1
          ? "Location permission denied. Search for a place or enable browser location."
          : "No location fix. Please try again.",
      ),
    { timeout: 10000, maximumAge: 30000 },
  );
}
async function blocks() {
  const s = get();
  if (
    s.software ||
    world ||
    map.getZoom() < 14.2 ||
    !s.buildings ||
    !map.getSource("blocks")
  )
    return;
  const b = box(),
    c = map.getCenter().toArray(),
    metric = (k) => {
      const [x, y] = k.split("-").map(Number);
      return dist(c, [x / 100 + 0.005, y / 100 + 0.005]);
    };
  const list = city.blocks
    .filter((k) => {
      const [x, y] = k.split("-").map(Number);
      return (
        x / 100 <= b.maxX &&
        (x + 1) / 100 >= b.minX &&
        y / 100 <= b.maxY &&
        (y + 1) / 100 >= b.minY
      );
    })
    .sort((a, b) => metric(a) - metric(b))
    .slice(0, 30);
  if (key === list.join()) return;
  key = list.join();
  const n = ++seq;
  const data = await Promise.all(
    list.map(async (k) => {
      if (!cache.has(k))
        try {
          cache.set(k, await readBin(k));
        } catch {
          return [];
        }
      return cache.get(k);
    }),
  );
  if (n === seq)
    map.getSource("blocks")?.setData(
      fc(
        data.flat().map(([path, h, k, base]) =>
          feature(
            [path],
            {
              height: Math.max(
                h ||
                  { apartments: 16, commercial: 13, office: 18, hotel: 18 }[
                    k
                  ] ||
                  7,
                base + 1,
              ),
              base,
            },
            "Polygon",
          ),
        ),
      ),
    );
}
function refresh() {
  key = "";
  seq++;
  if (get().software) map.redraw();
  else map.setStyle(style(world), { diff: false });
}
function comparison() {
  if (get().software) return;
  compare?.remove();
  compare = null;
  if (get().theme === "compare") {
    compare = new ml.Map({
      container: "comparison",
      center: get().center,
      zoom: get().zoom,
      pitch: get().pitch,
      bearing: get().bearing,
      interactive: false,
      attributionControl: false,
      style: {
        version: 8,
        sources: { sat: satelliteSource },
        layers: [{ id: "sat", type: "raster", source: "sat" }],
      },
    });
    compare.on("error", () =>
      toast("Imagery unavailable. Check your connection."),
    );
  }
}
export function init() {
  startData();
  const s = get();
  world = !local(s.center) || s.zoom < 11.6;
  try {
    if (!document.createElement("canvas").getContext("webgl2"))
      throw Error("Canvas fallback");
    map = new ml.Map({
      container: "map",
      style: style(world),
      transformRequest: (url, type) => ({
        url:
          type === "Glyphs" &&
          url.includes("/fonts/") &&
          !url.endsWith("/0-255.pbf")
            ? url.replace(
                location.origin + "/fonts/",
                "https://tiles.openfreemap.org/fonts/",
              )
            : url,
      }),
      center: s.center,
      zoom: s.zoom,
      pitch: s.pitch,
      bearing: s.bearing,
      maxPitch: 76,
      minZoom: 2,
      maxZoom: 20,
      attributionControl: false,
      canvasContextAttributes: { antialias: true },
      fadeDuration: 160,
    });
  } catch {
    set({ software: true });
    map = new SoftwareMap();
  }
  let loadTime = 0,
    weatherTimer;
  map.on("error", (e) => {
    if (Date.now() - loadTime > 18000) {
      loadTime = Date.now();
      toast(
        e.sourceId === "tomtom"
          ? "Some TomTom traffic tiles are unavailable."
          : "Some map layers could not load. Check the connection.",
      );
    }
    console.warn(e.error.message);
  });
  map.on("move", () => {
    const c = {
      center: map.getCenter().toArray(),
      pitch: map.getPitch(),
      bearing: map.getBearing(),
      zoom: map.getZoom(),
    };
    set(c);
    compare?.jumpTo(c);
  });
  map.on("dragstart", () => set({ follow: false, preview: false }));
  map.on("moveend", () => {
    const s = get(),
      w = !local(s.center) || s.zoom < 11.6;
    if (w !== world) {
      world = w;
      refresh();
    } else blocks();
    clearTimeout(weatherTimer);
    weatherTimer = setTimeout(() => weather(), 850);
  });
  map.on("style.load", () => {
    syncFlow(map, get());
    blocks();
    set({ ready: true });
  });
  map.on("click", (e) => {
    const coord = e.lngLat.toArray(),
      s = get();
    if (s.panel === "search") return panel();
    if (s.reportPin) {
      set({ reportCoord: coord });
      return panel("report");
    }
    if (hitCar(e.point)) return;
    if (local(coord)) {
      const pixel = 37550000 / 512 / 2 ** s.zoom,
        priority = s.showFlow
          ? net.nearest(coord, Math.min(85, Math.max(3, 4.6 * pixel)), 3)
          : null;
      const hit = priority?.road
        ? priority
        : net.nearest(coord, Math.min(85, Math.max(5, 7 * pixel)));
      if (hit.road) return panel("road", hit.road);
    } else if (!s.software) {
      const f = map
        .queryRenderedFeatures(e.point)
        .find(
          (f) =>
            f.sourceLayer?.startsWith("transportation") &&
            f.geometry.type === "LineString",
        );
      if (f) {
        const p = f.properties,
          path = f.geometry.coordinates;
        return panel("road", {
          id: -1,
          name: p["name:en"] || p.name || "",
          kind: p.class || "road",
          ref: p.ref,
          path,
          length: length(path),
          one: p.oneway,
          lanes: p.lanes,
          limit: p.maxspeed,
          tags: { fragment: true },
          rank: 0,
        });
      }
    }
    panel("place", {
      coord,
      name: coord
        .slice()
        .reverse()
        .map((n) => n.toFixed(5))
        .join(", "),
      kind: "Map pin",
    });
  });
  useS.subscribe((s, p) => {
    if (
      s.dark !== p.dark ||
      s.theme !== p.theme ||
      s.labels !== p.labels ||
      s.buildings !== p.buildings
    )
      refresh();
    if (s.theme !== p.theme) comparison();
    const routes =
      s.routes !== p.routes ||
      s.ri !== p.ri ||
      s.selected !== p.selected ||
      s.panel !== p.panel;
    const roadChange = s.flows !== p.flows || s.closures !== p.closures;
    if (s.software) {
      if (
        routes ||
        roadChange ||
        s.showFlow !== p.showFlow ||
        s.split !== p.split
      )
        map.redraw();
    } else if (map.getSource("flows")) {
      if (flowUrl(s) !== flowUrl(p)) syncFlow(map, s);
      if (roadChange) {
        const [f, h] = flowData(s);
        map.getSource("flows").setData(f);
        map.getSource("heat").setData(h);
      }
      if (s.showFlow !== p.showFlow)
        for (const k of ["traffic", "casing"])
          map.setLayoutProperty(
            k,
            "visibility",
            s.showFlow && s.theme !== "heatmap" ? "visible" : "none",
          );
      if (s.showFlow !== p.showFlow && map.getLayer("density"))
        map.setLayoutProperty(
          "density",
          "visibility",
          s.showFlow ? "visible" : "none",
        );
      if (routes) map.getSource("journeys").setData(journeys(s));
    }
    if (
      s.mode === "live" &&
      !s.replay &&
      roadChange &&
      s.routes.some((route) =>
        route.ids?.some((id) => {
          if (s.closures.has(id) !== p.closures.has(id)) return true;
          const a = p.flows.get(id),
            b = s.flows.get(id);
          return (
            a?.speed !== b?.speed ||
            a?.closed !== b?.closed ||
            a?.free !== b?.free
          );
        }),
      )
    ) {
      if (
        s.routes.some((route) =>
          route.ids?.some(
            (id) => s.closures.has(id) || s.flows.get(id)?.closed,
          ),
        )
      ) {
        set({ routes: [], ri: 0, preview: false });
        toast("Road closure reported. Checking alternatives…");
      }
      plan(true);
    }
  });
  comparison();
  fleet(map, box);
  if (get().software) set({ ready: true });
}
export function fit(r) {
  const b = new ml.LngLatBounds();
  for (const c of r.path) b.extend(c);
  const a = [b.getWest(), b.getSouth()],
    d = [b.getEast(), b.getNorth()],
    c = lerp(a, d, 0.5);
  const left = innerWidth > 710 ? Math.min(innerWidth * 0.43, 425) : 36,
    right = innerWidth > 710 ? 105 : 56,
    top = 105,
    bottom = innerWidth > 710 ? 132 : Math.min(460, innerHeight * 0.58);
  const k = Math.min(
    Math.max(110, innerWidth - left - right) /
      Math.max(2, (d[0] - a[0]) * mx(c[1])),
    Math.max(110, innerHeight - top - bottom) /
      Math.max(2, (d[1] - a[1]) * 111320),
  );
  view(
    [
      c[0] - (left - right) / 2 / k / mx(c[1]),
      c[1] + (top - bottom) / 2 / k / 111320,
    ],
    Math.min(17, Math.log2((k * mx(c[1]) * 360) / 512)),
    0,
    0,
    720,
  );
}
export async function plan(auto = false) {
  const {
    start: a,
    end: b,
    travel: mode,
    flows,
    closures,
    mode: requestMode,
    replay: requestTime,
  } = get();
  if (!a || !b) return toast("Choose a starting point and destination.");
  const id = ++revision;
  set({ preview: false });
  if (!auto) toast("Finding routes…", 22000);
  try {
    let routes;
    if (local(a.coord) && local(b.coord)) {
      if (!worker) {
        worker = new Worker(new URL("./route.worker.js", import.meta.url), {
          type: "module",
        });
        worker.postMessage({ roads: city.roads });
      }
      routes = await new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(Error("Route calculation timed out.")),
          22000,
        );
        worker.onmessage = ({ data: d }) => {
          if (d.id === id) {
            clearTimeout(timer);
            resolve(d.routes);
          }
        };
        worker.onerror = () => {
          clearTimeout(timer);
          reject(Error("Route worker unavailable."));
        };
        worker.postMessage({
          id,
          start: a.coord,
          end: b.coord,
          mode,
          flows: routingFlows({ flows, closures }),
        });
      });
    } else {
      if (mode !== "car")
        throw Error(
          "Worldwide routing uses a car profile. Six modes are available in Bhubaneswar.",
        );
      const r = await fetch(
        (import.meta.env.VITE_OSRM_URL || "https://router.project-osrm.org") +
          "/route/v1/driving/" +
          a.coord.join() +
          ";" +
          b.coord.join() +
          "?alternatives=true&geometries=geojson&overview=full",
        { signal: AbortSignal.timeout(12000) },
      );
      if (!r.ok) throw Error("Route service unavailable.");
      routes = (await r.json()).routes.map((r, i) => ({
        name: i ? "Alternative " + i : "Fastest",
        meters: r.distance,
        path: r.geometry.coordinates,
        seconds: r.duration,
        delay: 0,
        provider: "OSRM",
      }));
    }
    if (
      id !== revision ||
      a !== get().start ||
      b !== get().end ||
      mode !== get().travel ||
      get().mode !== requestMode ||
      get().replay !== requestTime
    )
      return;
    if (
      (get().flows !== flows || get().closures !== closures) &&
      local(a.coord) &&
      local(b.coord)
    )
      return plan(auto);
    set({ routes, ri: 0 });
    if (!routes.length)
      return toast(
        "No connected route found. Try endpoints near a public road.",
      );
    if (!auto) {
      fit(routes[0]);
      toast("");
    } else toast("Routes updated after a traffic change.");
  } catch (e) {
    if (id === revision) toast(e.message || "Route unavailable.");
  }
}
export function preview() {
  const s = get(),
    r = s.routes[s.ri];
  if (!r) return;
  set({ preview: true, progress: 0, follow: false });
  const duration = Math.min(75000, Math.max(14000, r.meters * 4.7)),
    start = performance.now() + 950;
  let h = along(r.path, 10).angle,
    last = 0;
  view(r.path[0], 17.3, 65, h, 920);
  const step = (now) => {
    if (!get().preview) return;
    if (now < start || now - last < (s.software ? 48 : 30)) {
      requestAnimationFrame(step);
      return;
    }
    last = now;
    const u = Math.min(1, (now - start) / duration),
      d = r.meters * u,
      p = along(r.path, d),
      a = heading(along(r.path, d - 6).coord, along(r.path, d + 40).coord);
    h += (((a - h + 540) % 360) - 180) * 0.125;
    map.jumpTo({ center: p.coord, bearing: h, pitch: 65, zoom: 17.35 });
    set({ progress: u });
    if (u < 1) requestAnimationFrame(step);
    else {
      set({ preview: false });
      fit(r);
    }
  };
  requestAnimationFrame(step);
}
