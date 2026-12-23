import { api } from "./store.js";

export function flowUrl(s) {
  if (
    api ||
    s.source !== "TomTom" ||
    !s.updated ||
    s.replay ||
    !s.showFlow ||
    s.theme === "heatmap"
  )
    return "";
  return (
    location.origin +
    "/api/flow?z={z}&x={x}&y={y}&v=" +
    Math.floor(s.updated / 120000)
  );
}

// Recreate on refresh so failed requests cannot leave the previous flow visible.
export function syncFlow(map, s) {
  if (s.software || !map.getLayer("casing")) return;
  if (map.getLayer("tomtom")) map.removeLayer("tomtom");
  if (map.getSource("tomtom")) map.removeSource("tomtom");
  const url = flowUrl(s);
  if (!url) return;
  map.addSource("tomtom", {
    type: "raster",
    tiles: [url],
    tileSize: 512,
    minzoom: 6,
    maxzoom: 16,
    bounds: [68, 6, 98, 38],
  });
  map.addLayer(
    {
      id: "tomtom",
      type: "raster",
      source: "tomtom",
      minzoom: 6,
      paint: { "raster-fade-duration": 0 },
    },
    "casing",
  );
}
