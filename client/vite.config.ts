import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { SESSION_COOKIE, freshMemberId, signedSession } from "../scripts/dev-session";
import { inlineLoading } from "./loading/inline";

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

// 名前に中身のハッシュが付いたファイルを、1 年のあいだ、サーバーに確かめずに使わせる。中身が変われば名前も変わる。
// 決まりは、Cloudflare の静的アセットの _headers に書く。index.html など、ここに書かないファイルは、今までどおり毎回確かめる。
// /assets/* とまとめて書かず、組み立てたファイルを 1 つずつ書く。この版にない名前を頼まれると、代わりに index.html が返る（server/wrangler.jsonc の
// not_found_handling）。まとめて書くと、それも 1 年覚えさせることになり、版が入れ替わる間に開いた端末は、次の版が出るまでそのファイルを読めない。
const MAX_RULES = 100;
function immutableAssets(): Plugin {
  return {
    name: "immutable-assets",
    apply: "build",
    writeBundle({ dir }, bundle) {
      const files = Object.keys(bundle).filter(name => /^assets\/.+-[\w-]{8}\.\w+$/.test(name)).sort();
      if (dir === undefined || files.length === 0 || files.length > MAX_RULES) throw new Error(`_headers に書けるのは ${MAX_RULES} 個まで。今は ${files.length} 個`);
      writeFileSync(join(dir, "_headers"), files.map(name => `/${name}\n  Cache-Control: public, max-age=31556952, immutable\n`).join(""));
    },
  };
}

// /ws と /auth を取り次ぐ wrangler dev。WRANGLER_URL で変えられる（別の worktree で、別のポートの wrangler dev を使うとき）。
const target = process.env.WRANGLER_URL ?? (process.env.VOICE_CHECK === "1" ? "http://127.0.0.1:8797" : "http://127.0.0.1:8787");

export default defineConfig({
  worker: { format: "es" },
  optimizeDeps: { exclude: ["chibi-runtime"] },
  plugins: [devGuest(), inlineLoading(), immutableAssets()],
  server: {
    host: true,
    // Host を変えずに wrangler dev に取り次ぐ（changeOrigin は false のまま）。ログインの戻り先は、ブラウザで開いた URL のオリジンから作るため。
    proxy: {
      "/ws": { target, ws: true },
      "/auth": { target },
    },
  },
});
