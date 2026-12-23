import { readFileSync, existsSync } from "node:fs";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { gunzipSync } from "node:zlib";
const sw = readFileSync("dist/sw.js", "utf8");
const events = {};
const all = runInNewContext(sw + ";[...files]", {
  self: {
    addEventListener(type, handler) {
      events[type] = handler;
    },
    skipWaiting() {
      activated = true;
    },
  },
  caches: {
    open: async () => ({
      addAll: async (paths) => assert.ok(paths.includes("/index.html")),
    }),
  },
});
let activated = false;
await events.install({ waitUntil: (promise) => promise });
assert.ok(activated, "An old demo worker could remain in control");
assert.ok(!all.includes("/api/traffic"));
assert.ok(!all.some((f) => f.includes("cars.worker")));
for (const path of all.filter((f) => f.endsWith(".js"))) {
  assert.doesNotMatch(
    readFileSync("dist" + path, "utf8"),
    /Demo traffic|Simulated traffic|SIM-/,
  );
}
assert.ok(all.includes("/index.html") && all.includes("/data/city.bin"));
assert.equal(all.filter((f) => f.endsWith(".glb")).length, 17);
for (const path of all) {
  assert.ok(existsSync("dist" + path), path);
  assert.ok(
    !path.includes(".env") &&
      !path.includes("sqlite") &&
      !path.includes("/backend/"),
  );
}
const index = JSON.parse(gunzipSync(readFileSync("dist/data/city.bin")));
for (const key of index.blocks)
  assert.ok(all.includes("/data/" + key + ".bin"));
console.log(
  "Verified",
  all.length,
  "assets,",
  index.blocks.length,
  "building tiles,",
  index.roads.length,
  "road/path ways and",
  index.places.length,
  "places",
);
