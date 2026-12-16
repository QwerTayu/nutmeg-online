import { defineConfig } from "vite";

export default defineConfig({
  server: {
    host: true,
    proxy: {
      "/ws": { target: "http://127.0.0.1:8787", ws: true },
    },
  },
});
