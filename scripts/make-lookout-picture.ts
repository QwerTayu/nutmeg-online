import { writeFileSync } from "node:fs";
import { Page, withChrome } from "./browser.ts";

// pnpm dev:client を動かしてから pnpm lookout:picture。サーバーやログインは要らない。
const url = new URL("/lookout.html?still", process.env.TOWN3D_URL ?? "http://localhost:5173");
const path = new URL("../client/public/lookout.webp", import.meta.url);
await withChrome("lookout", async port => {
  const page = await Page.open(port, "about:blank");
  await page.loading(() => page.send("Page.navigate", { url: url.href }));
  if (!await page.waitFor("typeof window.lookout?.picture === 'function'", 60000)) throw new Error("町を描けません");
  const bytes = Buffer.from(await page.evaluate<string>("window.lookout.picture()"), "base64");
  if (bytes.toString("ascii", 8, 12) !== "WEBP" || bytes.length > 400000) throw new Error("見晴らし台の絵の形式か大きさが違います");
  writeFileSync(path, bytes);
  console.log(path.pathname, bytes.length, "bytes");
}, ["--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist"]);
