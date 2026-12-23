export default {
  server: { allowedHosts: ["localhost", "127.0.0.1"] },
  worker: { format: "es" },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/maplibre-gl/")) return "maplibre";
        },
      },
    },
  },
};
