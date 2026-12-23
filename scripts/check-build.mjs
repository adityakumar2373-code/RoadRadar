import { readFileSync, existsSync } from "node:fs";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { gunzipSync } from "node:zlib";
const sw = readFileSync("dist/sw.js", "utf8");
const all = runInNewContext(sw + ";[...files]", {
  self: { addEventListener() {} },
});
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
