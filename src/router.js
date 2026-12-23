import { Network, dist } from "./geo.js";
export const modes = [
  "car",
  "motorcycle",
  "bus",
  "truck",
  "bicycle",
  "walking",
];
const cap = {
  car: 110,
  motorcycle: 75,
  truck: 58,
  bus: 55,
  bicycle: 16,
  walking: 4.7,
};
export function allowed(r, m) {
  const tag = r.tags,
    k = r.kind.replace("_link", "");
  if (["private", "no"].includes(tag.access)) return false;
  if (m === "walking")
    return tag.foot !== "no" && !["motorway", "trunk"].includes(k);
  if (m === "bicycle")
    return tag.bicycle !== "no" && !["motorway", "trunk", "steps"].includes(k);
  if (!r.rank || tag.motor_vehicle === "no" || tag[m] === "no") return false;
  if (m === "truck" && (tag.hgv === "no" || r.kind === "living_street"))
    return false;
  if (m === "motorcycle" && k === "motorway") return false;
  return !(m === "bus" && tag.service === "driveway");
}
function speed(r, f, m) {
  const normal = Math.min(
    cap[m],
    r.limit || 120,
    f?.free || [5, 14, 24, 37, 45, 53, 72][r.rank],
  );
  return [
    normal,
    m === "walking" || m === "bicycle" || !f
      ? normal
      : Math.min(normal, Math.max(1, f.speed)),
  ];
}
class Heap {
  data = [];
  add(t) {
    let i = this.data.length;
    this.data.push(t);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.data[p].weight <= t.weight) break;
      this.data[i] = this.data[p];
      i = p;
    }
    this.data[i] = t;
  }
  pop() {
    const d = this.data,
      first = d[0],
      last = d.pop();
    if (d.length) {
      let i = 0;
      while (i * 2 + 1 < d.length) {
        let n = i * 2 + 1;
        if (n + 1 < d.length && d[n + 1].weight < d[n].weight) n++;
        if (d[n].weight >= last.weight) break;
        d[i] = d[n];
        i = n;
      }
      d[i] = last;
    }
    return first;
  }
}
export class Router {
  nodes = new Map();
  constructor(roads) {
    this.index = new Network(roads);
    for (const road of roads) {
      let last;
      for (const coord of road.path) {
        let v = this.nodes.get(coord.join());
        if (!v) {
          v = { coord, next: [] };
          this.nodes.set(coord.join(), v);
        }
        if (last && last !== v) {
          const d = dist(last.coord, coord);
          last.next.push({ to: v, road, d });
          v.next.push({ to: last, road, d: road.one ? -d : d });
        }
        last = v;
      }
    }
  }
  snap(p, m) {
    const e = 0.008;
    let best = 850,
      v;
    for (const r of this.index.visible({
      minX: p[0] - e,
      maxX: p[0] + e,
      minY: p[1] - e,
      maxY: p[1] + e,
    })) {
      if (!allowed(r, m)) continue;
      for (const q of r.path) {
        const d = dist(p, q) + (r.rank === 1 ? 23 : 0);
        if (d < best) {
          v = this.nodes.get(q.join());
          best = d;
        }
      }
    }
    return v;
  }
  path(a, b, m, flows, choice, avoid) {
    const q = new Heap(),
      seen = new Map();
    q.add({ v: a, prev: null, weight: 0 });
    seen.set(a, 0);
    while (q.data.length) {
      const t = q.pop();
      if (t.weight !== seen.get(t.v)) continue;
      if (t.v === b) {
        const path = [],
          ids = [];
        let meters = 0,
          seconds = 0,
          delay = 0,
          covered = 0,
          toll = false;
        for (let p = t; p; p = p.prev) {
          path.push(p.v.coord);
          if (!p.e) break;
          const { road: r, d } = p.e,
            id = r.id,
            [normal, current] = speed(r, flows.get(id), m),
            len = Math.abs(d);
          if (ids.at(-1) !== id) ids.push(id);
          meters += len;
          seconds += (len * 3.6) / current;
          const f = flows.get(id);
          if (f?.speed > 0 && !["walking", "bicycle"].includes(m)) {
            covered += len;
            delay += Math.max(0, len * 3.6 * (1 / f.speed - 1 / f.free));
          }
          toll = toll || r.tags.toll === "yes";
        }
        return {
          name: ["Fastest", "Shortest", "Least congested", "Alternative"][
            choice
          ],
          path: path.reverse(),
          ids: ids.reverse(),
          meters,
          seconds,
          delay: covered ? delay : null,
          coverage: covered / meters,
          toll,
          provider: "OpenStreetMap",
        };
      }
      for (const e of t.v.next) {
        const r = e.road,
          f = flows.get(r.id);
        if (
          (e.d < 0 &&
            m !== "walking" &&
            !(m === "bicycle" && r.tags["oneway:bicycle"] === "no")) ||
          !allowed(r, m) ||
          f?.closed
        )
          continue;
        const [normal, current] = speed(r, f, m),
          d = Math.abs(e.d),
          time = (d * 3.6) / current;
        const cost =
            choice === 1
              ? d
              : choice === 2
                ? time + 4 * (time - (d * 3.6) / normal)
                : time,
          weight = t.weight + cost * (avoid?.has(r.id) ? 1.8 : 1);
        if (weight >= (seen.get(e.to) ?? Infinity)) continue;
        seen.set(e.to, weight);
        q.add({ v: e.to, weight, prev: t, e });
      }
    }
    return null;
  }
  routes(a, b, m, flows) {
    const x = this.snap(a, m),
      y = this.snap(b, m);
    if (!x || !y || x === y) return [];
    const choices = [];
    for (let k = 0; k < 4; k++) {
      if (k === 2 && (!flows.size || m === "walking" || m === "bicycle"))
        continue;
      if (k === 3 && choices.length > 2) break;
      const route = this.path(
        x,
        y,
        m,
        flows,
        k,
        k === 3 ? new Set(choices[0]?.ids) : undefined,
      );
      if (!route) break;
      if (k === 2 && route.coverage < 0.9999) continue;
      const same = choices.find((t) => t.ids.join() === route.ids.join());
      if (!same) choices.push(route);
      else if (k < 3) same.name += " · " + route.name;
    }
    return choices;
  }
}
