import { Page, withChrome } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { check, sleep } from "./peer.ts";

// 段階 24 の途中の 3D の町（URL に ?town3d=1）を、ヘッドレスの Chrome で確かめる。サーバーと画面（Vite）を動かしてから打つ。
// マスが画面のどこに描かれるか・自分がどこにいるかは、画面が開発中だけ置く window.tileOnScreen・whereAmI・town3d から読む（client/src/town3d.ts）。

// chrome-headless-shell は、そのままでは WebGL を作れない。3D の画面を開く Chrome にだけ、ソフトウェアで WebGL を描くフラグを付ける。
// 2D の画面を確かめるスクリプト（check:stick など）には付けない。付けると、2 つ目のタブが返らないことがあった。
const WEBGL_FLAGS = ["--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist"];
const url = process.env.TOWN3D_URL ?? "http://localhost:5173";

// 仮のメンバーとして、新しい町の ?town3d=1 を開く。
async function enter(port: number, name: string, touch = false): Promise<{ page: Page; me: string }> {
  const page = await Page.open(port, "about:blank");
  const me = freshMemberId();
  for (const [cookie, value] of [[SESSION_COOKIE, signedSession({ memberId: me, login: "octocat", name })], [DEV_TOWN_COOKIE, freshTown()]] as const) {
    await page.send("Network.setCookie", { name: cookie, value, url, httpOnly: true, sameSite: "Lax" });
  }
  if (touch) await page.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await page.loading(() => page.send("Page.navigate", { url: `${url}/?town3d=1` }));
  check((await page.next("snapshot", 15000)) !== undefined, `${name}: 町に入る`);
  check(await page.waitFor("typeof window.town3d === 'object' && typeof window.drawnAt === 'number' && window.whereAmI() !== null", 15000), `${name}: 3D の町を描き始める`);
  return { page, me };
}

// 指でなぞると、Phaser の画面と同じく、指を置いたところにジョイスティックが出て、離すまで歩き続ける。
// 3D の canvas に touch-action がないと、ブラウザがなぞる操作を受け取り、1 回目の pointermove の直後に pointercancel が来て止まる。
async function touchStick(port: number): Promise<void> {
  const { page, me } = await enter(port, "指", true);
  check(await page.evaluate<boolean>('getComputedStyle(document.querySelector("#game canvas")).touchAction === "none"'), "3D の canvas は touch-action: none");
  await page.evaluate(`(() => {
    window.pointerTypes = [];
    for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) {
      document.querySelector("#game canvas").addEventListener(type, () => { if (window.pointerTypes.at(-1) !== type) window.pointerTypes.push(type); });
    }
  })()`);
  const at = { x: 195, y: 500 };
  const touch = (type: string, dx = 0) => page.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: at.x + dx, y: at.y }] });
  const before = page.movesSent;
  await touch("touchStart");
  for (const dx of [6, 12, 20, 30, 40, 45]) {
    await touch("touchMove", dx);
    await sleep(30);
  }
  await sleep(600);
  const held = await page.evaluate<{ stick: boolean; types: string[] }>('({ stick: document.querySelector("#stick").offsetWidth > 0, types: window.pointerTypes })');
  check(held.stick && !held.types.includes("pointercancel"), "なぞっている間、ジョイスティックが出たまま", held);
  check(page.movesSent === before + 1, "なぞっている間に送る道は、歩き始めの 1 通", { moves: page.movesSent - before });
  check((await page.next("moved", 2000, (m) => m.memberId === me)) !== undefined, "歩き始める");
  await touch("touchEnd");
  check((await page.next("moved", 2000, (m) => m.memberId === me)) !== undefined && page.movesSent === before + 2, "離すと、その場で止まる道を送る");
  await page.loading(() => page.send("Page.navigate", { url: "about:blank" }));
}

await withChrome("check-town3d", async (port) => {
  await touchStick(port);
}, WEBGL_FLAGS);
console.log("すべて ok");
process.exit(0);
