import { routingFlows, get, city, net, colors, level, ratio } from "./store.js";
import { landmarks, local, along } from "./geo.js";
export const satellite =
    import.meta.env?.VITE_SATELLITE_URL ||
    "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg",
  dem =
    "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png",
  satZoom = +(import.meta.env?.VITE_SATELLITE_MAXZOOM || 14);
/** @type {import("maplibre-gl").RasterSourceSpecification} */
export const satelliteSource = {
  type: "raster",
  tileSize: 256,
  tiles: [satellite],
  maxzoom: satZoom,
};
export const palette = (d) =>
  d
    ? {
        bg: "#192339",
        street: "#33425a",
        case: "#182339",
        park: "#18463d",
        woods: "#19413a",
        water: "#183553",
        text: "#b0c4dc",
        rail: "#65748c",
        biz: "#27354b",
        uni: "#34364e",
        apron: "#323c53",
        building: "#526078",
        halo: "#132034",
      }
    : {
        bg: "#e9ecf1",
        street: "#ffffff",
        case: "#d4dae2",
        park: "#bbe5c5",
        woods: "#addcbf",
        water: "#9dd4fa",
        text: "#53647d",
        rail: "#a5afbd",
        biz: "#e1e5ef",
        uni: "#e6e3f3",
        apron: "#d9dfe9",
        building: "#ced5e0",
        halo: "#fff",
      };
const parks =
  "park recreation_ground grass playground golf_course sports_centre pitch orchard garden stadium grassland scrub village_green greenfield nature_reserve".split(
    " ",
  );
export const linear = [
  "rail",
  "river",
  "canal",
  "stream",
  "drain",
  "runway",
  "taxiway",
];
export function landColor(k, p) {
  return [
    "water",
    "wetland",
    "reservoir",
    "swimming_pool",
    "aquaculture",
    "canal",
    "drain",
    "stream",
    "river",
  ].includes(k)
    ? p.water
    : parks.includes(k)
      ? p.park
      : ["wood", "forest"].includes(k)
        ? p.woods
        : ["aerodrome", "apron", "taxiway", "runway"].includes(k)
          ? p.apron
          : ["university", "school", "college", "hospital"].includes(k)
            ? p.uni
            : p.biz;
}
export const feature = (coordinates, properties = {}, type = "LineString") => ({
  type: "Feature",
  geometry: { type, coordinates },
  properties,
});
export const fc = (features = []) => ({ type: "FeatureCollection", features });
const z = (...s) => ["interpolate", ["linear"], ["zoom"], ...s],
  prop = (k) => ["get", k],
  eq = (k, v) => ["==", prop(k), v],
  has = (k, v) => ["in", prop(k), ["literal", v]];
export const components = (s) =>
  [
    ...s.routes.map((r, i) => ({ path: r.path, selected: i === s.ri })),
    ...(s.panel === "road" ? [{ path: s.selected.path, selected: true }] : []),
  ].sort((a, b) => a.selected - b.selected);
export const journeys = (s) =>
  fc(components(s).map((r) => feature(r.path, { selected: r.selected })));
export function flowData(s) {
  const lines = [],
    heat = [];
  for (const [id, f] of routingFlows(s)) {
    const r = net.byId.get(id);
    if (!r) continue;
    lines.push(feature(r.path, { id, color: colors[level(f)], r: r.rank }));
    if (s.theme === "heatmap")
      for (let n = 0; n < r.length; n += 90)
        heat.push(
          feature(along(r.path, n).coord, { value: 1 - ratio(f) }, "Point"),
        );
  }
  return [fc(lines), fc(heat)];
}
/** @returns {import("maplibre-gl").StyleSpecification} */
export function style(world) {
  const s = get(),
    p = palette(s.dark),
    sat = ["satellite", "hybrid"].includes(s.theme),
    pure = s.theme === "satellite",
    terrain = s.theme === "terrain";
  /** @type {import("maplibre-gl").StyleSpecification["sources"]} */
  const sources = {};
  /** @type {import("maplibre-gl").LayerSpecification[]} */
  const layers = [
    { id: "bg", type: "background", paint: { "background-color": p.bg } },
  ];
  const src = (id, data) =>
    (sources[id] = { type: "geojson", data, maxzoom: 18, tolerance: 0.42 });
  function add(
    id,
    type,
    source,
    paint,
    filter,
    minzoom = 0,
    layout = {},
    maxzoom = 24,
  ) {
    const [name, layer] = source.split(".");
    layers.push({
      id,
      type,
      source: name,
      ...(layer ? { "source-layer": layer } : {}),
      paint,
      layout,
      minzoom,
      maxzoom,
      ...(filter ? { filter } : {}),
    });
  }
  const line = (id, source, c, w, f, min = 0, more = {}) =>
    add(
      id,
      "line",
      source,
      { "line-color": c, "line-width": w, ...more },
      f,
      min,
      { "line-join": "round", "line-cap": "round" },
    );
  const label = (id, source, size, f, min, layout = {}, max = 24) =>
    add(
      id,
      "symbol",
      source,
      {
        "text-color": sat
          ? "#fff"
          : id === "city-label" && !s.dark
            ? "#243655"
            : p.text,
        "text-halo-color": sat ? "#172338" : p.halo,
        "text-halo-width": 1.7,
      },
      f,
      min,
      {
        "text-field": world
          ? ["coalesce", prop("name:en"), prop("name:latin"), prop("name"), ""]
          : prop("name"),
        "text-font": ["Noto Sans Regular"],
        "text-size": size,
        "text-padding": 8,
        ...layout,
      },
      max,
    );
  if (sat) {
    sources.satellite = satelliteSource;
    add("imagery", "raster", "satellite", {});
  }
  if (world) {
    sources.world = {
      type: "vector",
      url: "https://tiles.openfreemap.org/planet",
    };
    if (!sat) {
      add(
        "trees",
        "fill",
        "world.landcover",
        { "fill-color": p.park },
        has("class", ["wood", "grass", "forest"]),
      );
      add("parks", "fill", "world.park", { "fill-color": p.park });
      add("water", "fill", "world.water", { "fill-color": p.water });
      line("borders", "world.boundary", p.rail, 1, [
        "<=",
        prop("admin_level"),
        4,
      ]);
      line(
        "lanes",
        "world.transportation",
        p.street,
        z(9, 0.6, 15, 3, 19, 20),
        null,
        10,
      );
      line(
        "big",
        "world.transportation",
        s.dark ? p.case : "#facc78",
        z(5, 0.6, 11, 2.6, 15, 7, 19, 28),
        has("class", ["motorway", "trunk", "primary"]),
        5,
      );
    }
  } else {
    src(
      "roads",
      fc(
        city.roads.map((r) =>
          feature(r.path, {
            id: r.id,
            r: r.rank,
            name: r.name || r.ref,
            one: r.one,
            bridge: !!r.tags.bridge,
            tunnel: !!r.tags.tunnel,
            n: r.lanes || (r.one ? 1 : 2),
          }),
        ),
      ),
    );
    src(
      "land",
      fc(
        city.land.map(([k, path]) =>
          linear.includes(k)
            ? feature(path, { k })
            : feature([path], { k, color: landColor(k, p) }, "Polygon"),
        ),
      ),
    );
    src(
      "names",
      fc(
        [
          ...landmarks.filter((p) => local(p.coord)),
          ...city.places.filter(
            (p) => !["city", "suburb", "neighbourhood"].includes(p.kind),
          ),
        ].map((p, i) =>
          feature(
            p.coord,
            {
              name: p.kind === "locality" ? p.name.toUpperCase() : p.name,
              k: p.kind,
              i,
            },
            "Point",
          ),
        ),
      ),
    );
    src("blocks", fc());
    if (!sat) {
      add("polygons", "fill", "land", { "fill-color": prop("color") }, [
        "==",
        ["geometry-type"],
        "Polygon",
      ]);
      line(
        "stream",
        "land",
        p.water,
        z(11, 0.8, 14, 2, 17, 9),
        has("k", ["river", "canal", "drain", "stream"]),
      );
      line(
        "runway",
        "land",
        p.rail,
        z(11, 1, 14, 8, 17, 48),
        has("k", ["runway", "taxiway"]),
      );
      line("rail", "land", p.rail, z(11, 1.1, 14, 2.7, 18, 8), eq("k", "rail"));
      line(
        "railTies",
        "land",
        p.bg,
        z(11, 0.5, 14, 1.3, 18, 4),
        eq("k", "rail"),
        11,
        { "line-dasharray": [4, 3] },
      );
      for (const major of [false, true]) {
        const f = [major ? ">" : "<=", prop("r"), 2],
          width = (e) =>
            major
              ? z(
                  10,
                  1 + e,
                  13,
                  4.4 + e,
                  15,
                  8 + e,
                  17,
                  ["+", e, ["*", 5.7, prop("n")]],
                  20,
                  ["+", e, ["*", 46, prop("n")]],
                )
              : z(
                  11,
                  0.6 + e,
                  13,
                  1.75 + e,
                  15,
                  3.7 + e,
                  17,
                  10 + e,
                  19,
                  39 + e,
                  21,
                  149 + e,
                );
        line(
          "case" + major,
          "roads",
          p.case,
          width(major ? 1.8 : 0.75),
          f,
          major ? 10 : 12.45,
        );
        line(
          "street" + major,
          "roads",
          p.street,
          width(0),
          f,
          major ? 10 : 11.2,
        );
      }
      line(
        "asphalt",
        "roads",
        s.dark ? "#425372" : "#94a0b0",
        z(16, 2, 18, ["*", 11, prop("n")], 20, ["*", 46, prop("n")]),
        [">=", prop("r"), 3],
        16.65,
      );
      line(
        "dividers",
        "roads",
        "#fff9d2",
        z(17, 0.65, 20, 2),
        [">=", prop("r"), 3],
        17,
        { "line-dasharray": [6, 6] },
      );
      line("tunnels", "roads", p.rail, 1.6, eq("tunnel", true), 14, {
        "line-dasharray": [3, 3],
      });
    } else if (!pure)
      line("hybrid", "roads", "#ffffff99", z(12, 1.3, 17, 5), [
        ">=",
        prop("r"),
        3,
      ]);
  }
  if (terrain) {
    sources.dem = {
      type: "raster-dem",
      tileSize: 256,
      tiles: [dem],
      encoding: "terrarium",
      maxzoom: 14,
    };
    add("relief", "hillshade", "dem", { "hillshade-exaggeration": 0.65 });
  }
  const [flows, heat] = flowData(s);
  src("flows", flows);
  src("heat", heat);
  src("journeys", journeys(s));
  const width = (e) =>
    z(
      6,
      1 + e,
      11,
      2.4 + e,
      13,
      ["case", eq("r", 3), 3.5 + e, 4.7 + e],
      15,
      6 + e,
      18,
      10 + e,
      20,
      17 + e,
    );
  const filter = [
    "step",
    ["zoom"],
    [">=", prop("r"), 6],
    11,
    [">=", prop("r"), 4],
    12.45,
    true,
  ];
  line("casing", "flows", s.dark ? "#142139" : "white", width(1.9), filter, 7, {
    "line-opacity": z(14, 0.95, 17, 0.2, 18, 0),
  });
  line("traffic", "flows", prop("color"), width(0), filter, 7, {
    "line-opacity": z(14, 1, 16, 0.85, 18, 0.3),
  });
  for (const l of layers.slice(-2))
    l.layout.visibility =
      s.showFlow && s.theme !== "heatmap" ? "visible" : "none";
  if (s.theme === "heatmap")
    add("density", "heatmap", "heat", {
      "heatmap-weight": prop("value"),
      "heatmap-radius": z(10, 14, 15, 42),
      "heatmap-opacity": 0.68,
      "heatmap-color": [
        "interpolate",
        ["linear"],
        ["heatmap-density"],
        0,
        "rgba(45,123,255,0)",
        0.2,
        "#28d480",
        0.45,
        "#ffdb2c",
        0.7,
        "#ff8622",
        1,
        "#ed3254",
      ],
    });
  if (s.theme === "heatmap" && !s.showFlow)
    layers.at(-1).layout.visibility = "none";
  line("outline", "journeys", "white", 9);
  line(
    "route",
    "journeys",
    ["case", eq("selected", true), "#2763ff", "#92aff1"],
    6,
  );
  if (s.buildings)
    add(
      "buildings",
      "fill-extrusion",
      world ? "world.building" : "blocks",
      {
        "fill-extrusion-color": p.building,
        "fill-extrusion-opacity": sat ? 0.64 : 0.96,
        "fill-extrusion-base": world
          ? ["coalesce", prop("render_min_height"), 0]
          : prop("base"),
        "fill-extrusion-height": world
          ? ["coalesce", prop("render_height"), 9]
          : z(14.2, 0, 15.3, prop("height")),
      },
      null,
      14.2,
    );
  if (s.labels && !pure) {
    if (world) {
      label(
        "place",
        "world.place",
        z(3, 12, 10, 14, 14, 16),
        [
          "any",
          has("class", ["country", "state", "city"]),
          [">", ["zoom"], 10],
        ],
        0,
        { "text-font": ["Noto Sans Bold"], "text-padding": 25 },
      );
      label("road", "world.transportation_name", 12, null, 12, {
        "symbol-placement": "line",
      });
    } else {
      label(
        "city-label",
        "names",
        z(10, 18, 13, 26, 15, 31),
        eq("k", "city"),
        0,
        { "text-font": ["Noto Sans Bold"], "text-padding": 16 },
        14.7,
      );
      label(
        "areas",
        "names",
        z(12, 10.8, 14, 12.5, 17, 15),
        eq("k", "locality"),
        11.8,
        {
          "text-font": ["Noto Sans Bold"],
          "text-letter-spacing": 0.105,
          "text-padding": 13,
        },
        16.7,
      );
      label("other", "names", 12, [">", prop("i"), 45], 15, {
        "text-padding": 15,
      });
      label(
        "names",
        "roads",
        z(12, 10.7, 16, 13, 19, 16),
        ["!=", prop("name"), ""],
        12.1,
        {
          "symbol-placement": "line",
          "symbol-spacing": 420,
          "text-offset": [0, -0.78],
        },
      );
      label("directions", "roads", 16, eq("one", true), 15.5, {
        "symbol-placement": "line",
        "text-field": ">",
        "text-keep-upright": false,
        "symbol-spacing": 95,
      });
    }
  }
  return {
    version: 8,
    sources,
    layers,
    glyphs: location.origin + "/fonts/{fontstack}/{range}.pbf",
    light: {
      anchor: "map",
      color: s.dark ? "#b7caff" : "#fffdf9",
      intensity: s.dark ? 0.25 : 0.53,
      position: [1.2, 215, 38],
    },
    ...(terrain ? { terrain: { source: "dem", exaggeration: 1.4 } } : {}),
  };
}
