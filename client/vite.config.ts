import { defineConfig } from "vite";

export default defineConfig({
  server: {
    host: true,
    // Host を変えずに wrangler dev に取り次ぐ（changeOrigin は false のまま）。ログインの戻り先は、ブラウザで開いた URL のオリジンから作るため。
    proxy: {
      "/ws": { target: "http://127.0.0.1:8787", ws: true },
      "/auth": { target: "http://127.0.0.1:8787" },
    },
  },
});
