import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MercatorCoordinate } from "maplibre-gl";
import { paints, sizes } from "./models.js";
import { get } from "./store.js";
const loader = new GLTFLoader(),
  geometries = new Map();
function load(type) {
  if (!geometries.has(type))
    geometries.set(
      type,
      loader.loadAsync("/models/" + type + ".glb").then((m) => {
        const mesh = m.scene.children.find((child) => child instanceof T.Mesh);
        if (!mesh) throw new Error("Missing vehicle mesh");
        const g = mesh.geometry.index
          ? mesh.geometry.toNonIndexed()
          : mesh.geometry;
        g.computeVertexNormals();
        return g;
      }),
    );
  return geometries.get(type);
}
export function vehicleLayer(cars, ready, night) {
  const scene = new T.Scene(),
    cam = new T.Camera(),
    dummy = new T.Object3D(),
    color = new T.Color(),
    batches = new Map(),
    pending = new Set();
  const material = new T.ShaderMaterial({
    side: T.DoubleSide,
    vertexColors: true,
    uniforms: { sun: { value: 1 } },
    vertexShader: `varying vec3 pigment;uniform float sun;
 void main(){
 vec3 n=normalize(mat3(instanceMatrix)*normal);
 float diffuse=0.61+0.45*abs(dot(n,normalize(vec3(.4,.85,.3))));
 vec3 c=length(color)<0.001?instanceColor:color;
 pigment=c*diffuse*sun;
 gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
 }`,
    fragmentShader: `varying vec3 pigment;void main(){gl_FragColor=vec4(pigment,1.);
 #include <colorspace_fragment>
 }`,
  });
  let renderer,
    map,
    disposed = false;
  return {
    id: "fleet3d",
    type: "custom",
    renderingMode: "3d",
    onAdd(m, gl) {
      map = m;
      renderer = new T.WebGLRenderer({
        canvas: m.getCanvas(),
        context: gl,
        antialias: true,
      });
      renderer.autoClear = false;
    },
    render(gl, ctx) {
      if (map.getZoom() < 16.5 || !get().showCars) return;
      for (const batch of batches.values()) batch.count = 0;
      const origin = MercatorCoordinate.fromLngLat(map.getCenter()),
        unit = origin.meterInMercatorCoordinateUnits();
      cam.projectionMatrix
        .fromArray(ctx.defaultProjectionData.mainMatrix)
        .multiply(
          new T.Matrix4()
            .makeTranslation(origin.x, origin.y, 0)
            .scale(new T.Vector3(unit, -unit, unit))
            .multiply(new T.Matrix4().makeRotationX(Math.PI / 2)),
        );
      material.uniforms.sun.value = night() ? 0.62 : 1;
      for (const car of cars()) {
        const type = car.type,
          batch = batches.get(type);
        if (!batch) {
          if (!pending.has(type)) {
            pending.add(type);
            load(type)
              .then((g) => {
                if (disposed) return;
                const mesh = new T.InstancedMesh(g, material, 256);
                mesh.count = 0;
                mesh.frustumCulled = false;
                mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
                mesh.setColorAt(0, color);
                scene.add(mesh);
                batches.set(type, mesh);
                ready.add(type);
                map.triggerRepaint();
              })
              .catch(() => ready.delete(type));
          }
          continue;
        }
        if (batch.count >= 256) continue;
        const p = MercatorCoordinate.fromLngLat(car.coord),
          scale = Math.max(
            1,
            16 / (unit * 512 * 2 ** map.getZoom() * sizes[type][1]),
          );
        const elevation =
          (map.queryTerrainElevation(car.coord) || 0) + (car.alt || 0) + 0.06;
        dummy.position.set(
          (p.x - origin.x) / unit,
          elevation,
          (p.y - origin.y) / unit,
        );
        dummy.rotation.y = (-car.angle * Math.PI) / 180;
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();
        batch.setMatrixAt(batch.count, dummy.matrix);
        batch.setColorAt(batch.count++, color.set(paints[car.color]));
      }
      for (const b of batches.values()) {
        b.instanceMatrix.needsUpdate = true;
        if (b.instanceColor) b.instanceColor.needsUpdate = true;
      }
      renderer.resetState();
      renderer.render(scene, cam);
      renderer.resetState();
    },
    onRemove() {
      disposed = true;
      ready.clear();
      for (const b of batches.values()) b.dispose();
      material.dispose();
      renderer?.dispose();
    },
  };
}
