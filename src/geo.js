import RBush from "rbush";
export const HOME = [85.837, 20.282],
  rad = Math.PI / 180,
  mx = (y) => 111320 * Math.cos(y * rad),
  clamp = (n, a, b) => Math.min(b, Math.max(n, a));
export const dist = (a, b) =>
  Math.hypot((b[0] - a[0]) * mx(a[1]), (b[1] - a[1]) * 111320);
export const length = (p) =>
  p.reduce((n, v, i) => n + (i ? dist(p[i - 1], v) : 0), 0);
export const heading = (a, b) =>
  Math.atan2((b[0] - a[0]) * Math.cos(a[1] * rad), b[1] - a[1]) / rad;
export const lerp = (a, b, u) => a.map((n, i) => n + (b[i] - n) * u);
export const move = (a, h, d) => [
  a[0] + (Math.sin(h * rad) * d) / mx(a[1]),
  a[1] + (Math.cos(h * rad) * d) / 111320,
];
export const compass = (a) =>
  [
    "North",
    "North-east",
    "East",
    "South-east",
    "South",
    "South-west",
    "West",
    "North-west",
  ][Math.round(((a % 360) + 720) / 45) % 8];
export const fmt = (s) =>
  s.replaceAll("_", " ").replace(/^[a-z]/, (c) => c.toUpperCase());
export const meters = (n) =>
  n >= 1000 ? (n / 1000).toFixed(1) + " km" : Math.round(n) + " m";
export const clock = (n, sec = false, zone = "Asia/Kolkata") =>
  new Date(n).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: sec ? "2-digit" : undefined,
    timeZone: zone,
  });
export function along(path, s) {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i],
      d = dist(a, b);
    if (s <= d || i === path.length - 1)
      return {
        coord: lerp(a, b, clamp(s / (d || 1), 0, 1)),
        angle: heading(a, b),
      };
    s -= d;
  }
}
export function project(a, b, p) {
  const x = (b[0] - a[0]) * mx(a[1]),
    y = (b[1] - a[1]) * 111320;
  const t = clamp(
    (x * (p[0] - a[0]) * mx(a[1]) + y * (p[1] - a[1]) * 111320) /
      (x * x + y * y || 1),
    0,
    1,
  );
  const q = lerp(a, b, t);
  return { q, d: dist(q, p), t };
}
/** @param {readonly number[]} coord */
export const local = ([x, y]) =>
  x >= 85.74 && x < 85.927 && y >= 20.183 && y < 20.388;
export const rank = (k) =>
  ({
    motorway: 6,
    trunk: 6,
    primary: 5,
    secondary: 4,
    tertiary: 3,
    unclassified: 2,
    residential: 2,
    living_street: 2,
    service: 1,
  })[k.replace("_link", "")] || 0;
export const named = (r) =>
  r.name ||
  r.ref ||
  fmt(r.kind) + (["service", "residential"].includes(r.kind) ? " road" : "");
export const place = ([name, kind, x, y]) => ({ name, kind, coord: [x, y] });
export const road = ([id, kind, name, ref, one, lanes, limit, tags, path]) => ({
  id,
  kind,
  name,
  ref,
  one,
  lanes,
  limit,
  tags,
  path,
  length: length(path),
  rank: rank(kind),
});
export async function readBin(k) {
  const res = await fetch("/data/" + k + ".bin");
  if (!res.ok) throw Error("Map data unavailable");
  return new Response(
    res.body.pipeThrough(new DecompressionStream("gzip")),
  ).json();
}
export class Network {
  constructor(roads) {
    this.byId = new Map(roads.map((r) => [r.id, r]));
    this.tree = new RBush();
    this.tree.load(
      roads.map((r) => {
        const x = r.path.map((p) => p[0]),
          y = r.path.map((p) => p[1]);
        return {
          minX: Math.min(...x),
          maxX: Math.max(...x),
          minY: Math.min(...y),
          maxY: Math.max(...y),
          r,
        };
      }),
    );
  }
  visible(b) {
    return this.tree.search(b).map((i) => i.r);
  }
  nearest(c, radius = 50, min = 0) {
    const d = radius / 92000;
    let road = null,
      best = radius,
      coord = c;
    for (const r of this.visible({
      minX: c[0] - d,
      maxX: c[0] + d,
      minY: c[1] - d,
      maxY: c[1] + d,
    })) {
      if (r.rank < min) continue;
      for (let i = 1; i < r.path.length; i++) {
        const p = project(r.path[i - 1], r.path[i], c);
        if (p.d < best) {
          best = p.d;
          road = r;
          coord = p.q;
        }
      }
    }
    return { road, coord, d: best };
  }
}
export const landmarks = [
  ["Bhubaneswar", "city", 85.834, 20.2735],
  ["Biju Patnaik International Airport", "airport", 85.818, 20.2517],
  ["Bhubaneswar Railway Station", "station", 85.84356, 20.26678],
  ["KIIT University", "university", 85.8194, 20.3538],
  ["Kalinga Stadium", "stadium", 85.8237, 20.2886],
  ["Lingaraj Temple", "temple", 85.8344, 20.2384],
  ["Udayagiri Caves", "landmark", 85.7856, 20.2624],
  ["Ekamra Kanan", "park", 85.812, 20.303],
  ["Odisha State Museum", "museum", 85.84128, 20.2559],
  ["Biju Patnaik Park", "park", 85.8281, 20.2591],
  ["Utkal University", "university", 85.8412, 20.3037],
  ["Esplanade One", "mall", 85.8541, 20.2885],
  ["Chandaka Forest", "forest", 85.7902, 20.3148],
  ...[
    ["Jayadev Vihar", 85.8202, 20.2988],
    ["Saheed Nagar", 85.847, 20.2924],
    ["Nayapalli", 85.811, 20.284],
    ["Patia", 85.8266, 20.3451],
    ["Khandagiri", 85.7815, 20.2638],
    ["Baramunda", 85.795, 20.2783],
    ["Rasulgarh", 85.8607, 20.2971],
    ["Old Town", 85.833, 20.2407],
    ["Unit 8", 85.8112, 20.2738],
    ["Unit 4", 85.8314, 20.2814],
    ["Unit 9", 85.8405, 20.2876],
    ["Satya Nagar", 85.8532, 20.2755],
    ["Vani Vihar", 85.8446, 20.2995],
    ["Laxmisagar", 85.8562, 20.266],
    ["Jharpada", 85.8628, 20.283],
    ["Bapuji Nagar", 85.8331, 20.2597],
    ["Jagamara", 85.7958, 20.2547],
    ["Chandrasekharpur", 85.8164, 20.3213],
    ["Mancheswar", 85.848, 20.32],
    ["Bharatpur", 85.7832, 20.2885],
    ["Gajapati Nagar", 85.8313, 20.3057],
    ["Bomikhal", 85.8547, 20.2824],
    ["Forest Park", 85.8242, 20.2588],
    ["Badagada", 85.8521, 20.2533],
    ["Kesora", 85.877, 20.272],
    ["Palasuni", 85.8696, 20.3038],
    ["Pandara", 85.8747, 20.2871],
    ["Tankapani", 85.8695, 20.253],
    ["Pokhariput", 85.8022, 20.2408],
    ["Sundarpada", 85.8186, 20.2327],
    ["Kalinga Nagar", 85.769, 20.273],
    ["Dumduma", 85.784, 20.244],
    ["Kharavela Nagar", 85.838, 20.278],
    ["IRC Village", 85.8103, 20.2925],
    ["Kapil Prasad", 85.8279, 20.2261],
  ].map(([n, x, y]) => [n, "locality", x, y]),
  ["Nandankanan Zoological Park", "park", 85.8132, 20.3994],
  ["Cuttack", "city", 85.8828, 20.4625],
  ["Kolkata", "city", 88.3639, 22.5726],
  ["New Delhi", "city", 77.209, 28.6139],
  ["Mumbai", "city", 72.8777, 19.076],
  ["Hyderabad", "city", 78.4867, 17.385],
  ["Bengaluru", "city", 77.5946, 12.9716],
  ["Chennai", "city", 80.2707, 13.0827],
  ["Pune", "city", 73.8567, 18.5204],
  ["Puri", "city", 85.8312, 19.8135],
].map(place);
export function search(q, city) {
  const clean = (s) => s.toLowerCase().replace(/[\s.,_-]/g, ""),
    k = clean(q),
    a = q.trim().split(/[, ]+/).map(Number);
  if (a.length === 2 && Math.abs(a[0]) < 85 && Math.abs(a[1]) <= 180)
    return [{ name: q, kind: "coordinates", coord: a.reverse() }];
  const seen = new Set(),
    rows = [...landmarks, ...city.roadNames, ...city.places];
  const score = (p) =>
    clean(p.name) === k ? 0 : clean(p.name).startsWith(k) ? 1 : 2;
  return rows
    .filter((p) => {
      const n = clean(p.name);
      if (!n.includes(k) || seen.has(n)) return false;
      seen.add(n);
      return true;
    })
    .sort((a, b) => score(a) - score(b))
    .slice(0, 8);
}
