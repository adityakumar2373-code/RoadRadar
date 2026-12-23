import { Document, NodeIO } from "@gltf-transform/core";
import { mesh, categories } from "../src/models.js";
import { Color } from "three";
import fs from "node:fs";
fs.mkdirSync("public/models", { recursive: true });
for (let i = 0; i < categories.length; i++) {
  const d = new Document(),
    buf = d.createBuffer(),
    pos = [],
    rgb = [],
    ind = [];
  for (const f of mesh(i)) {
    const c = new Color(
        { paint: "#000000", head: "#fff6ca", tail: "#f83d39" }[f.color] ||
          f.color,
      ),
      start = pos.length / 3;
    for (const p of f.points) {
      pos.push(p[0], p[2], -p[1]);
      rgb.push(...c.toArray());
    }
    for (let j = 2; j < f.points.length; j++)
      ind.push(start, start + j - 1, start + j);
  }
  const acc = (type, a) =>
    d.createAccessor().setType(type).setArray(a).setBuffer(buf);
  const pr = d
    .createPrimitive()
    .setAttribute("POSITION", acc("VEC3", new Float32Array(pos)))
    .setAttribute("COLOR_0", acc("VEC3", new Float32Array(rgb)))
    .setIndices(acc("SCALAR", new Uint16Array(ind)))
    .setMaterial(d.createMaterial().setDoubleSided(true));
  d.createScene().addChild(
    d
      .createNode(categories[i])
      .setMesh(d.createMesh(categories[i]).addPrimitive(pr)),
  );
  await new NodeIO().write("public/models/" + i + ".glb", d);
}
