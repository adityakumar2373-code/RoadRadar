import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import { HOME, search, landmarks, dist, road } from "../src/geo.js";
import { Router, modes } from "../src/router.js";
import { Simulation } from "../src/sim.js";
import { categories } from "../src/models.js";
globalThis.location = { hash: "", origin: "http://localhost" };
globalThis.innerWidth = 1280;
globalThis.fetch = async (url) => new Response(readFileSync("public" + url));
const bindings = await import("../src/store.js");
await bindings.initCity();
const { city, net, level, get, set, connect } = await import("../src/store.js");
const { style } = await import("../src/style.js");
// Local fixtures for routing and legacy simulation unit tests only.
const flows = new Map(
    city.roads
      .filter((r) => r.rank >= 3)
      .map((r) => [
        r.id,
        { id: r.id, free: 45, speed: 25, closed: false, timestamp: Date.now() },
      ]),
  ),
  router = new Router(city.roads);
test("local extract, geocoding and road index", () => {
  assert.ok(city.roads.length > 20000 && city.blocks.length > 150);
  assert.equal(search("kiit university", city)[0].name, "KIIT University");
  assert.ok(search("NH 16", city).length);
  assert.deepEqual(search("20.282, 85.837", city)[0].coord, HOME);
  assert.ok(net.nearest(HOME, 500).road);
  assert.ok(flows.size > 100);
});
test("speed bands, including closures", () => {
  assert.deepEqual(
    [95, 62, 48, 35, 8, 0].map((speed) =>
      level({ free: 100, speed, closed: !speed }),
    ),
    [0, 1, 2, 3, 4, 5],
  );
});
for (const mode of modes)
  test("KIIT to airport · " + mode, () => {
    const r = router.routes(
      landmarks[3].coord,
      landmarks[1].coord,
      mode,
      flows,
    );
    assert.ok(r.length > 0);
    assert.ok(r[0].meters > 10500 && r[0].meters < 24000 && r[0].seconds > 0);
    assert.ok(r[0].ids.every((id) => !flows.get(id)?.closed));
    assert.ok(new Set(r.map((x) => x.ids.join())).size === r.length);
  });
test("one-way and closure checks", () => {
  const A = HOME,
    B = [85.84, 20.28],
    r = road([1, "primary", "Road", "", true, 1, 50, {}, [A, B]]),
    route = new Router([r]);
  assert.equal(route.routes(B, A, "car", new Map()).length, 0);
  assert.equal(
    route.routes(A, B, "car", new Map([[1, { closed: true }]])).length,
    0,
  );
  assert.equal(route.routes(A, B, "car", new Map()).length, 1);
});
test("traffic moves in lanes, respects caps and has no data-free vehicles", () => {
  const sim = new Simulation(
      city.roads.filter((r) => r.rank >= 3),
      city.objects,
    ),
    view = {
      center: HOME,
      cap: 35,
      box: { minX: 85.81, minY: 20.26, maxX: 85.85, maxY: 20.31 },
      zoom: 16,
    };
  sim.update(view, flows);
  sim.tick(0.05);
  assert.ok(sim.active.length > 5 && sim.active.length <= 35);
  const start = sim.active.map((a) => a.car.coord);
  for (let i = 0; i < 20; i++) sim.tick(0.05);
  assert.ok(sim.active.some((a, i) => dist(start[i], a.car.coord) > 1));
  for (const a of sim.active) {
    assert.ok(Number.isFinite(a.car.angle) && Number.isFinite(a.car.speed));
    assert.ok(!a.lane.rev || !a.lane.road.one);
    assert.ok(net.nearest(a.car.coord, 30).road);
  }
  sim.update(view, new Map());
  sim.tick(0.05);
  assert.equal(sim.active.length, 0);
});
test("all 17 glTF assets are complete", () => {
  assert.equal(categories.length, 17);
  for (let i = 0; i < 17; i++) {
    const f = readFileSync("public/models/" + i + ".glb");
    assert.equal(f.readUInt32LE(8), f.length);
    assert.equal(f.toString("ascii", 0, 4), "glTF");
  }
});
test("MapLibre accepts every local and global style", () => {
  for (const world of [false, true])
    for (const theme of [
      "standard",
      "dark",
      "light",
      "hybrid",
      "terrain",
      "satellite",
      "compare",
      "heatmap",
    ]) {
      set({ theme, dark: theme === "dark" });
      const errors = validateStyleMin(style(world)).map((e) => e.message);
      assert.deepEqual(
        errors,
        [],
        theme + " " + world + " " + errors.slice(0, 3).join(),
      );
    }
});
test("live mode cannot reuse simulated speeds without an API", async () => {
  await connect();
  assert.equal(get().flows.size, 0);
  assert.equal(get().incidents.length, 0);
  assert.ok(get().issue);
});
test("source and freshness gates are independent for incidents and speeds", () => {
  const timestamp = Date.now(),
    id = city.roads[0].id;
  const feed = {
    provider: "HERE",
    timestamp,
    flows: [{ id, free: 55, speed: 25, timestamp }],
    incidentProvider: "HERE",
    incidentTime: timestamp,
    incidents: [{ source: "HERE", coord: HOME, kind: "Accident" }],
  };
  assert.equal(bindings.feedState(feed).flows.get(id).speed, 25);
  assert.equal(bindings.feedState({ ...feed, provider: "Demo" }).flows.size, 0);
  const old = bindings.feedState({ ...feed, timestamp: timestamp - 310000 });
  assert.equal(old.flows.size, 0);
  assert.equal(old.incidents.length, 1);
  assert.equal(
    bindings.feedState({ ...feed, incidentTime: 0 }).incidents.length,
    0,
  );
  assert.equal(
    bindings.feedState({ ...feed, flows: [{ ...feed.flows[0], speed: null }] })
      .flows.size,
    0,
  );
});

test("provider closure reroutes without inserting a speed measurement", () => {
  const r = city.roads.find((r) => r.one && r.rank >= 3);
  const timestamp = Date.now(),
    event = {
      kind: "Road closure",
      source: "HERE",
      closedWays: [r.id],
      coord: HOME,
    };
  const feed = {
    provider: "HERE",
    timestamp,
    flows: [],
    incidents: [event],
    incidentTime: timestamp,
    incidentProvider: "HERE",
  };
  const state = bindings.feedState(feed);
  assert.equal(state.flows.size, 0);
  assert.equal(bindings.routingFlows(state).get(r.id).closed, true);
  const a = HOME,
    b = [85.84, 20.28],
    c = [85.839, 20.284];
  const direct = road([r.id, "primary", "Direct", "", true, 1, 50, {}, [a, b]]);
  const detour = road([
    -9,
    "primary",
    "Detour",
    "",
    true,
    1,
    50,
    {},
    [a, c, b],
  ]);
  const graph = new Router([direct, detour]);
  assert.deepEqual(
    graph.routes(a, b, "car", bindings.routingFlows(state))[0].ids,
    [-9],
  );
  assert.equal(
    bindings.feedState({ ...feed, incidentTime: 0 }).closures.size,
    0,
  );
  assert.equal(
    bindings.closureIds([{ ...event, source: "Community · verified" }]).size,
    0,
  );
});

test("trip totals ignore poor fixes, gaps and uncertain stationary positions", async () => {
  const { startTrip, extendTrip, duration } = await import("../src/trip.js");
  const a = { coord: HOME, timestamp: 1000, speed: 36, accuracy: 5 };
  const b = { ...a, coord: [HOME[0] + 0.001, HOME[1]], timestamp: 11000 };
  const t = extendTrip(startTrip(), a, b);
  assert.equal(t.metres, 100);
  assert.equal(t.seconds, 10);
  assert.equal(extendTrip(t, a, { ...b, accuracy: 60 }).gaps, 1);
  assert.equal(extendTrip(t, a, { ...b, timestamp: 20000 }).seconds, 10);
  assert.equal(
    extendTrip(t, a, { ...b, coord: HOME, speed: null }).metres,
    100,
  );
  assert.equal(
    extendTrip(t, { ...a, speed: 0 }, { ...b, coord: HOME, speed: 0 }).stopped,
    10,
  );
  assert.equal(duration(3661), "01:01:01");
  assert.deepEqual(Object.keys(t).sort(), [
    "gaps",
    "metres",
    "seconds",
    "speedSeconds",
    "stopped",
  ]);
});

test("live tiles expire with observations and never mix into playback", async () => {
  const { flowUrl } = await import("../src/flowTiles.js");
  const s = { source: "TomTom", updated: 240000, showFlow: true };
  assert.match(flowUrl(s), /\/api\/flow\?z=\{z\}&x=\{x\}&y=\{y\}&v=2$/);
  for (const change of [{ updated: 0 }, { replay: {} }, { source: "HERE" },
    { showFlow: false }, { theme: "heatmap" }])
    assert.equal(flowUrl({ ...s, ...change }), "");
});
