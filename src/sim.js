import {
  along,
  heading,
  dist,
  move,
  project,
  Network,
  clamp,
  rad,
} from "./geo.js";
import { sizes } from "./models.js";
const diff = (a, b) => ((((a - b) % 360) + 540) % 360) - 180;
const choices = [
  0, 1, 1, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 0, 2, 1, 5, 1,
  0, 7, 1, 3, 5, 6, 4,
];
export class Simulation {
  pool = [];
  lanes = new Map();
  outgoing = new Map();
  signals = new Map();
  active = [];
  flows = new Map();
  count = 0;
  time = 0;
  refresh = 0;
  seed = 76553;
  constructor(roads, objects) {
    this.index = new Network(roads);
    for (const road of roads) {
      if (
        road.rank < 2 ||
        ["no", "private"].includes(road.tags.access) ||
        road.tags.motor_vehicle === "no" ||
        road.length < 2
      )
        continue;
      for (const rev of road.one ? [false] : [false, true]) {
        const path = rev ? road.path.slice().reverse() : road.path;
        const lane = {
          road,
          rev,
          path,
          start: path[0].join(),
          end: path.at(-1).join(),
        };
        this.lanes.set(road.id * (rev ? -1 : 1), lane);
        const list = this.outgoing.get(lane.start) || [];
        list.push(lane);
        this.outgoing.set(lane.start, list);
      }
    }
    const known = objects
      .filter((x) => x[0] === "traffic_signals")
      .map((x) => [x[1], x[2]]);
    for (const [key, list] of this.outgoing) {
      const coord = list[0].path[0];
      if (list.some((l) => l.road.tags.junction === "roundabout")) continue;
      if (
        list.filter((l) => l.road.rank >= 3).length >= 3 ||
        known.some((c) => dist(coord, c) < 20)
      )
        this.signals.set(key, {
          coord,
          offset: Math.floor(this.random() * 32),
        });
    }
  }
  random() {
    this.seed = (1664525 * this.seed + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }
  update(view, flows) {
    this.view = view;
    if (flows) this.flows = flows;
    this.refresh = 0;
  }
  position(l, at, slot) {
    const r = l.road,
      a = along(l.path, at);
    const angle = heading(
      along(l.path, at - 3).coord,
      along(l.path, at + 3).coord,
    );
    const n = r.lanes || (r.one ? 1 : 2);
    let offset = r.one
      ? (slot - (n - 1) / 2) * 3.15
      : n > 1
        ? -1.58 - 3.15 * slot
        : -0.9;
    offset *= Math.min(1, 0.55 + Math.min(at, Math.max(0, r.length - at)) / 15);
    return { coord: move(a.coord, angle + 90, offset), angle };
  }
  match(p, b, pad = 0) {
    return (
      p[0] > b.minX - pad &&
      p[0] < b.maxX + pad &&
      p[1] > b.minY - pad &&
      p[1] < b.maxY + pad
    );
  }
  populate() {
    const v = this.view,
      z = v.zoom,
      b = v.box;
    this.active = this.active.filter((a) => {
      const keep =
        this.flows.has(a.car.road) &&
        !this.flows.get(a.car.road).closed &&
        a.inactive < 12 &&
        (a.car.id === v.selected ||
          (z >= 12 && this.match(a.car.coord, b, z < 15 ? 0.001 : 0.0004)));
      if (!keep && this.pool.length < 200) this.pool.push(a);
      return keep;
    });
    if (z < 12) {
      this.active = this.active.filter((a) => a.car.id === v.selected);
      return;
    }
    const options = this.index
      .visible(b)
      .filter(
        (r) =>
          this.lanes.has(r.id) &&
          r.length > 18 &&
          this.flows.has(r.id) &&
          !this.flows.get(r.id).closed &&
          r.rank >= (z < 14 ? 4 : 3),
      );
    if (!options.length) return;
    const density =
      options.reduce((v, r) => {
        const f = this.flows.get(r.id);
        return v + 1 - Math.min(1, f.speed / f.free);
      }, 0) / options.length;
    const goal = Math.min(
      v.cap,
      Math.round(
        (z < 14 ? 22 : z < 15 ? 40 : z < 16 ? 72 : z < 18 ? 140 : 96) *
          (0.67 + density),
      ),
    );
    if (this.active.length > goal)
      this.active = this.active
        .sort(
          (a, b) =>
            Number(b.car.id === v.selected) - Number(a.car.id === v.selected),
        )
        .slice(0, goal);
    const rand = () => this.random(),
      gap =
        z < 14
          ? 650
          : z < 15
            ? 210
            : z < 16
              ? 100
              : z < 17
                ? 45
                : z < 18
                  ? 18
                  : 7;
    for (let k = 0; k < goal * 5 && this.active.length < goal; k++) {
      const r = options[Math.floor(rand() * options.length)],
        f = this.flows.get(r.id);
      if (rand() < (0.65 * f.speed) / f.free) continue;
      const l = this.lanes.get(r.id * (!r.one && rand() < 0.5 ? -1 : 1));
      let s = rand() * r.length;
      if (z >= 16 && k % 2 === 0) {
        let min = Infinity,
          total = 0;
        for (let i = 1; i < l.path.length; i++) {
          const a = l.path[i - 1],
            b = l.path[i],
            d = dist(a, b),
            p = project(a, b, v.center);
          if (p.d < min) {
            s = total + p.t * d;
            min = p.d;
          }
          total += d;
        }
        s = clamp(
          s + (rand() - 0.5) * Math.min(r.length, 600),
          2,
          r.length - 2,
        );
      }
      const n = (r.one ? r.lanes : Math.floor(r.lanes / 2)) || 1,
        slot = Math.floor(rand() * n);
      const { coord, angle } = this.position(l, s, slot);
      if (!this.match(coord, b)) continue;
      const type = choices[this.count % choices.length],
        length = sizes[type][1];
      if (
        this.active.some(
          (a) =>
            dist(a.car.coord, coord) <
            Math.max(
              gap,
              (length + a.length) / 2 + 3 + (f.speed / f.free) * 10,
            ),
        )
      )
        continue;
      const slotObject = this.pool.pop() || { car: {} };
      const speed = Math.min(type === 16 ? 15 : 120, f.speed),
        car = Object.assign(slotObject.car, {
          alt: 0,
          id: "SIM-" + String(++this.count).padStart(4, "0"),
          type,
          coord,
          angle,
          speed,
          road: r.id,
          braking: false,
          color: Math.floor(rand() * 10),
          timestamp: Date.now(),
        });
      this.active.push(
        Object.assign(slotObject, {
          car,
          lane: l,
          at: s,
          pace: 0.88 + rand() * 0.19,
          speed: speed / 3.6,
          length,
          slot,
          inactive: 0,
        }),
      );
    }
  }
  next(a) {
    let best,
      cost = Infinity;
    for (const l of this.outgoing.get(a.lane.end) || []) {
      if (
        l.road.id === a.lane.road.id ||
        !this.flows.has(l.road.id) ||
        this.flows.get(l.road.id).closed
      )
        continue;
      const v =
        Math.abs(diff(along(l.path, 0).angle, a.car.angle)) +
        this.random() * 55 -
        (l.road.name && l.road.name === a.lane.road.name ? 28 : 0) -
        4 * l.road.rank;
      if (v < cost) {
        best = l;
        cost = v;
      }
    }
    return best;
  }
  tick(dt) {
    if (!this.view) return;
    this.time += dt;
    this.refresh -= dt;
    if (this.refresh <= 0) {
      this.populate();
      this.refresh = 1.6;
    }
    const grid = new Map(),
      gx = (p) => Math.floor(p[0] * 2500),
      gy = (p) => Math.floor(p[1] * 2500);
    for (const a of this.active) {
      const k = gx(a.car.coord) + ":" + gy(a.car.coord);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(a);
    }
    for (const a of this.active) {
      const r = a.lane.road,
        car = a.car,
        f = this.flows.get(r.id),
        p = car.coord;
      if (!f || f.closed) {
        a.inactive = 14;
        a.speed = car.speed = 0;
        continue;
      }
      const remaining = r.length - a.at,
        signal = this.signals.get(a.lane.end);
      let target =
        (Math.min(car.type === 16 ? 16 : 100, r.limit || 120, f.speed) *
          a.pace) /
        3.6;
      if (f.speed / f.free < 0.22)
        target *= Math.sin(this.time * 0.45 + r.id) > 0.4 ? 0 : 1.3;
      let space = 1e4,
        leader = 0;
      if (signal && remaining > 2 + a.length / 2 && this.red(signal, car.angle))
        space = Math.max(0, remaining - 3 - a.length / 2);
      for (let x = gx(p) - 1; x <= gx(p) + 1; x++)
        for (let y = gy(p) - 1; y <= gy(p) + 1; y++)
          for (const b of grid.get(x + ":" + y) || []) {
            if (
              b === a ||
              (+r.tags.layer || 0) !== (+b.lane.road.tags.layer || 0)
            )
              continue;
            const d = dist(p, b.car.coord);
            if (d > 38) continue;
            const ang = diff(heading(p, b.car.coord), car.angle) * rad,
              side = Math.abs(Math.sin(ang) * d),
              forward = Math.cos(ang) * d;
            if (forward <= 0 || side > 2.2) continue;
            const delta = Math.abs(diff(car.angle, b.car.angle));
            if (delta > 145 || (delta > 35 && a.car.id < b.car.id && d > 7))
              continue;
            const gap = forward - (a.length + b.length) / 2 - 1.9;
            if (gap < space) {
              space = gap;
              leader = delta < 35 ? b.speed : 0;
            }
          }
      target = Math.min(
        target,
        Math.max(
          0,
          Math.min(
            leader + space / 1.5,
            Math.sqrt(leader ** 2 + Math.max(0, 6 * space)),
          ),
        ),
      );
      let speed = Math.max(
        0,
        Math.min(
          a.speed + dt * 2.25,
          Math.max(a.speed - dt * 4.5, target),
          Math.max(0, space) / dt,
        ),
      );
      car.braking = speed < a.speed - 0.01 || speed < 0.18;
      a.at += speed * dt;
      if (a.at >= r.length) {
        const l = this.next(a);
        if (l) {
          a.lane = l;
          a.at -= r.length;
          a.slot = Math.min(
            a.slot,
            Math.max(
              0,
              (l.road.one ? l.road.lanes : Math.floor(l.road.lanes / 2)) - 1,
            ),
          );
        } else {
          a.at = r.length;
          speed = 0;
          a.inactive += dt;
        }
      }
      const pos = this.position(a.lane, a.at, a.slot);
      a.speed = speed;
      car.speed = speed * 3.6;
      car.coord = pos.coord;
      car.angle += diff(pos.angle, car.angle) * Math.min(1, dt * 8);
      car.road = a.lane.road.id;
      car.timestamp = Date.now();
      car.alt = a.lane.road.tags.bridge
        ? Math.min(6, a.at * 0.09, (a.lane.road.length - a.at) * 0.09)
        : 0;
    }
  }
  red(s, a) {
    return (
      (this.time + s.offset) % 34 >= 17 === Math.abs(Math.cos(a * rad)) > 0.7
    );
  }
}
