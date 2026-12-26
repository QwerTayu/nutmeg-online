import { defineConfig, type Plugin } from "vite";
import { SESSION_COOKIE, freshMemberId, signedSession } from "../scripts/dev-session";

// 開発のときだけ: /dev/guest?name=名前 を開くと、仮のメンバーとしてログインした Cookie を入れて町に戻す。
// GitHub のアカウントが 1 つでも、スマホやタブレットで 2 人目として入れる。Cookie は server/.dev.vars の SESSION_SECRET で作る。
// vite build には入らず、本番の Worker にもこの道はない。
function devGuest(): Plugin {
  return {
    name: "dev-guest",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/dev/guest", (req, res) => {
        const name = new URL(req.url ?? "", "http://localhost").searchParams.get("name")?.slice(0, 20) || "ゲスト";
        const memberId = freshMemberId();
        const value = signedSession({ memberId, login: `guest-${memberId}`, name });
        res.statusCode = 302;
        res.setHeader("Set-Cookie", `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`);
        res.setHeader("Location", "/");
        res.end();
      });
    },
  };
}

// /ws と /auth を取り次ぐ wrangler dev。WRANGLER_URL で変えられる（別の worktree で、別のポートの wrangler dev を使うとき）。
const target = process.env.WRANGLER_URL ?? (process.env.VOICE_CHECK === "1" ? "http://127.0.0.1:8797" : "http://127.0.0.1:8787");

export default defineConfig({
  worker: { format: "es" },
  optimizeDeps: { exclude: ["chibi-runtime"] },
  plugins: [devGuest()],
  server: {
    host: true,
    // Host を変えずに wrangler dev に取り次ぐ（changeOrigin は false のまま）。ログインの戻り先は、ブラウザで開いた URL のオリジンから作るため。
    proxy: {
      "/ws": { target, ws: true },
      "/auth": { target },
    },
  },
});
