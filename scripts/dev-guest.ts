import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SESSION_COOKIE, freshMemberId, signedSession } from "./dev-session.ts";
import { sleep } from "./peer.ts";

// 手元で、仮のメンバーとしてログインした Chrome の窓を開く。GitHub のアカウントが 1 つでも、2 人目・3 人目の画面を作れる。
// 窓ごとに使い捨てのプロフィールを使うので、ふだんの Chrome のログインや Cookie には触らない。
// 使い方: pnpm dev:guest [名前]。PAGE_URL で開くページ、CHROME で Chrome の場所を変えられる。
const PAGE_URL = process.env.PAGE_URL ?? "http://localhost:5173/";
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const NAME = process.argv[2] ?? "ゲスト";

async function devToolsPort(profile: string): Promise<number> {
  const portFile = join(profile, "DevToolsActivePort");
  for (let i = 0; i < 200; i++) {
    const port = existsSync(portFile) ? Number(readFileSync(portFile, "utf8").split("\n")[0]) : 0;
    if (port > 0) return port;
    await sleep(50);
  }
  throw new Error("Chrome が立ち上がらない");
}

async function main(): Promise<void> {
  const profile = mkdtempSync(join(tmpdir(), "nutmeg-guest-"));
  const chrome = spawn(CHROME, ["--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--new-window", "about:blank"], {
    stdio: "ignore",
    detached: true,
  });
  chrome.unref();
  const port = await devToolsPort(profile);
  const targets = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
  const target = targets.find((t) => t.type === "page");
  if (target === undefined) throw new Error("Chrome の窓が見つからない");

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));
  let nextId = 0;
  const send = (method: string, params: object) =>
    new Promise<void>((resolve) => {
      const id = ++nextId;
      ws.addEventListener("message", function onMessage(event) {
        if (JSON.parse(String(event.data)).id !== id) return;
        ws.removeEventListener("message", onMessage);
        resolve();
      });
      ws.send(JSON.stringify({ id, method, params }));
    });

  const memberId = freshMemberId();
  await send("Network.setCookie", {
    name: SESSION_COOKIE,
    value: signedSession({ memberId, login: `guest-${memberId}`, name: NAME }),
    url: PAGE_URL,
    httpOnly: true,
    sameSite: "Lax",
  });
  await send("Page.navigate", { url: PAGE_URL });
  ws.close();
  console.log(`「${NAME}」として ${PAGE_URL} を開いた。窓を閉じれば終わる`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
