import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Motion, Presence, ServerMessage, Tile } from "@nutmeg/shared";
import { findPath } from "../client/src/path.ts";
import { PING, PONG } from "../shared/src/heartbeat.ts";
import { SAY_SHOWN_MS, STAMPS, STAMP_IDS, STAMP_SHOWN_MS, TALK_LIMIT, TALK_WINDOW_MS } from "../shared/src/talk.ts";
import { parseTownMap } from "../shared/src/town-map.ts";
import { SESSION_COOKIE, freshMemberId, signedSession } from "./dev-session.ts";
import { Peer } from "./peer.ts";

const PAGE_URL = process.env.REJOIN_URL ?? "http://localhost:5173";
// 吹き出しとスタンプが出ている町を PNG にして書く場所。入れたときだけ書く。
const TALK_SCREENSHOT = process.env.TALK_SCREENSHOT;
// 吹き出しとスタンプが消える時刻の、見込みからのずれの幅。画面を 30 ms ごとに読む。
const GONE_EARLY_MS = 100;
const GONE_LATE_MS = 800;
const TIMEOUT_MS = 5000;
const TAP_TRIES = 5;
// ログインが切れたあと、つなぎ直しをくり返していないかを見る長さ。画面は 1・2・4 秒あけてつなぎ直すので、これだけ見れば 2 回は打つ。
const RETRY_WATCH_MS = 5000;
// サーバーに届かない間を作る長さ。画面は切れてから 1 秒後と 3 秒後に /auth/me を聞き、次は 7 秒後に聞く。
const OFFLINE_MS = 4500;
// 縦持ちのスマホで、指でタップしやすいマスの大きさ。
const MIN_TILE_CSS_PX = 40;
// 画面の上の端には、つながり具合と「ログアウト」が重なる。ここのマスはタップしない。下の端の吹き出しを打つ欄に重なるマスも、タップしない。
const TOP_BAR_CSS_PX = 40;
// 下の端の欄より、マスの真ん中がこれだけ上にあれば、タップは町に届く。
const ABOVE_TALK_BAR_CSS_PX = 4;
const TOWN = parseTownMap(JSON.parse(readFileSync(new URL("../assets/maps/town.json", import.meta.url), "utf8")));

type MessageOf<T extends ServerMessage["t"]> = Extract<ServerMessage, { t: T }>;
type Point = { x: number; y: number };
// ページ（CSS px）の上に描かれた丸と、その頭の上に今見えている吹き出し（下の端の真ん中と上の端）とスタンプ（下の端の真ん中）。
type AvatarOnScreen = {
  memberId: string;
  name: string;
  body: Point;
  radius: number;
  bubble: (Point & { text: string; top: number; left: number; right: number }) | null;
  stamp: (Point & { emoji: string }) | null;
};
// ページ（CSS px）の上での、町のマスの大きさと位置。talkBarTop は、下の端の吹き出しを打つ欄の上の端。
type View = { tilePx: number; width: number; height: number; talkBarTop: number; at: (tile: Tile) => Point };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// condition が TIMEOUT_MS 以内に成り立ったか。
async function until(condition: () => boolean): Promise<boolean> {
  const deadline = Date.now() + TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (condition()) return true;
    await sleep(50);
  }
  return condition();
}

function check(condition: boolean, label: string, detail?: unknown): asserts condition {
  if (!condition) throw new Error(`NG  ${label}${detail === undefined ? "" : `\n    ${JSON.stringify(detail)}`}`);
  console.log(`ok  ${label}`);
}

function findChrome(): string {
  if (process.env.CHROME) return process.env.CHROME;
  const cache = join(homedir(), process.platform === "darwin" ? "Library/Caches/ms-playwright" : ".cache/ms-playwright");
  const builds = existsSync(cache) ? readdirSync(cache).filter((dir) => dir.startsWith("chromium_headless_shell-")) : [];
  for (const build of builds.sort().reverse()) {
    for (const platform of readdirSync(join(cache, build))) {
      const bin = join(cache, build, platform, "chrome-headless-shell");
      if (existsSync(bin)) return bin;
    }
  }
  throw new Error("chrome-headless-shell が見つからない。CHROME に Chrome の実行ファイルの場所を入れる");
}

// --remote-debugging-port=0 で立ち上げると、Chrome は選んだポートをこのファイルに書く。
async function devToolsPort(profile: string): Promise<number> {
  const portFile = join(profile, "DevToolsActivePort");
  const deadline = Date.now() + TIMEOUT_MS;
  while (Date.now() < deadline) {
    const port = existsSync(portFile) ? Number(readFileSync(portFile, "utf8").split("\n")[0]) : 0;
    if (port > 0) return port;
    await sleep(50);
  }
  throw new Error("Chrome が立ち上がらない");
}

type CdpMessage = { id?: number; method?: string; params?: unknown; result?: unknown; error?: { message: string } };
type Frame = { response: { payloadData: string } };

class Page {
  private readonly ws: WebSocket;
  private readonly waiting = new Map<number, (message: CdpMessage) => void>();
  private readonly listeners = new Map<string, () => void>();
  // 町の socket が受けたメッセージ。画面に手を入れずに、自分の ID と丸のマスを読むのに使う。
  private readonly inbox: ServerMessage[] = [];
  private nextId = 1;
  // 生存確認で、画面が送った ping と、受けた pong の数。
  pingsSent = 0;
  pongsReceived = 0;
  // ページが開こうとした /ws と、送った /auth/me の数。つなぎ直しをくり返していないかを見る。
  readonly calls = { ws: 0, me: 0 };

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener("message", (event) => {
      const message: CdpMessage = JSON.parse(String(event.data));
      if (message.id !== undefined) this.waiting.get(message.id)?.(message);
      if (message.method === "Network.webSocketFrameReceived") this.receive(message.params as Frame);
      if (message.method === "Network.webSocketFrameSent" && (message.params as Frame).response.payloadData === PING) {
        this.pingsSent += 1;
      }
      // Fetch.enable で止めた要求（/auth/me）は、通信の失敗にする。サーバーに届かないときと同じ。
      if (message.method === "Fetch.requestPaused") {
        void this.send("Fetch.failRequest", { requestId: (message.params as { requestId: string }).requestId, errorReason: "ConnectionRefused" });
      }
      if (message.method === "Network.webSocketCreated") this.count((message.params as { url: string }).url);
      if (message.method === "Network.requestWillBeSent") this.count((message.params as { request: { url: string } }).request.url);
      if (message.method !== undefined) this.listeners.get(message.method)?.();
    });
  }

  // url を渡すと、同じブラウザ（localStorage も同じ）に新しいタブを開いてつなぐ。
  static async open(port: number, url?: string): Promise<Page> {
    type Target = { type: string; webSocketDebuggerUrl: string };
    const target: Target | undefined =
      url === undefined
        ? ((await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as Target[]).find((t) => t.type === "page")
        : ((await (await fetch(`http://127.0.0.1:${port}/json/new?${url}`, { method: "PUT" })).json()) as Target);
    if (target === undefined) throw new Error("Chrome にページがない");
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));
    const page = new Page(ws);
    await page.send("Page.enable");
    await page.send("Network.enable");
    await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
    return page;
  }

  send(method: string, params: object = {}): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, (message) => {
        this.waiting.delete(id);
        if (message.error) reject(new Error(`${method}: ${message.error.message}`));
        else resolve(message.result);
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate<T>(expression: string): Promise<T> {
    const result = (await this.send("Runtime.evaluate", { expression, returnByValue: true })) as {
      result: { value: T };
    };
    return result.result.value;
  }

  // action を打ち、それで始まったページの読み込みが終わるまで待つ。
  async loading(action: () => Promise<unknown>): Promise<void> {
    const loaded = new Promise<void>((resolve) => this.listeners.set("Page.loadEventFired", resolve));
    await action();
    await loaded;
    this.listeners.delete("Page.loadEventFired");
  }

  // action を打ったあと、timeoutMs 以内にページが読み直されたか。
  async reloads(action: () => Promise<unknown>, timeoutMs: number): Promise<boolean> {
    const loaded = new Promise<boolean>((resolve) => this.listeners.set("Page.loadEventFired", () => resolve(true)));
    await action();
    const done = await Promise.race([loaded, sleep(timeoutMs).then(() => false)]);
    this.listeners.delete("Page.loadEventFired");
    return done;
  }

  async waitFor(expression: string, timeoutMs = TIMEOUT_MS): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await this.evaluate<boolean>(expression)) return true;
      await sleep(50);
    }
    return false;
  }

  // 町の socket が受けた、まだ読んでいない t のメッセージ（matches を渡せば、それに合うもの）のうち、最初の 1 つ。
  async next<T extends ServerMessage["t"]>(
    t: T,
    timeoutMs = TIMEOUT_MS,
    matches: (message: MessageOf<T>) => boolean = () => true,
  ): Promise<MessageOf<T> | undefined> {
    const isWanted = (message: ServerMessage): message is MessageOf<T> => message.t === t && matches(message as MessageOf<T>);
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const index = this.inbox.findIndex(isWanted);
      const message = this.inbox[index];
      if (message !== undefined && isWanted(message)) {
        this.inbox.splice(index, 1);
        return message;
      }
      await sleep(20);
    }
    return undefined;
  }

  async click(selector: string): Promise<void> {
    const center = await this.evaluate<Point | null>(
      `(() => { const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect();` +
        ` return r && r.width > 0 ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`,
    );
    if (center === null) throw new Error(`${selector} が画面に出ていない`);
    await this.press(center);
  }

  // standing のマスが画面に映り、カメラが止まるまで待ち、マスがページのどこに描かれるかを返す。
  // 画面は開発中だけ、マスの真ん中の位置を返す tileOnScreen を window に置く（client/src/town-scene.ts）。
  async view(standing: Tile): Promise<View | undefined> {
    const read = () => {
      const tiles = [standing, { x: standing.x + 1, y: standing.y + 1 }];
      return this.evaluate<Point[] | null>(`window.tileOnScreen ? ${JSON.stringify(tiles)}.map(window.tileOnScreen) : null`);
    };
    const deadline = Date.now() + TIMEOUT_MS;
    let last = await read();
    while (Date.now() < deadline) {
      await sleep(100);
      const now = await read();
      const [here, next] = now ?? [];
      const size = await this.evaluate<{ width: number; height: number; talkBarTop: number }>(
        `({ width: innerWidth, height: innerHeight, talkBarTop: document.getElementById("talk").getBoundingClientRect().top })`,
      );
      const shown = here !== undefined && here.x > 0 && here.y > 0 && here.x < size.width && here.y < size.height;
      if (shown && next !== undefined && isDeepStrictEqual(now, last)) {
        const tilePx = next.x - here.x;
        const at = (tile: Tile) => ({ x: here.x + (tile.x - standing.x) * tilePx, y: here.y + (tile.y - standing.y) * tilePx });
        return { tilePx, ...size, at };
      }
      last = now;
    }
    return undefined;
  }

  // 町のマスをタップし、自分の丸が歩き出したら、その moved を返す。タップが届かなかったときのために、何回か打つ。
  async walkTo(tile: Tile, you: string, view: View): Promise<MessageOf<"moved"> | undefined> {
    for (let i = 0; i < TAP_TRIES; i++) {
      await this.press(view.at(tile));
      const moved = await this.next("moved", 1000, (message) => message.memberId === you);
      if (moved) return moved;
    }
    return undefined;
  }

  // 町の socket が受けた、まだ読んでいないメッセージに、合うものがあるか。
  has(isWanted: (message: ServerMessage) => boolean): boolean {
    return this.inbox.some(isWanted);
  }

  // 今フォーカスのある欄で Enter を押す。
  async pressEnter(): Promise<void> {
    const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
    await this.send("Input.dispatchKeyEvent", { type: "keyDown", ...key, text: "\r" });
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
  }

  // 町に描かれている丸と、その頭の上の吹き出し・スタンプ。画面が開発中だけ置く avatarsOnScreen から読む（client/src/town-scene.ts）。
  async avatars(): Promise<AvatarOnScreen[]> {
    return (await this.evaluate<AvatarOnScreen[] | null>("window.avatarsOnScreen ? window.avatarsOnScreen() : null")) ?? [];
  }

  // memberId の丸が condition を満たすまで待ち、そのときの丸を返す。満たさなければ undefined。
  async avatarUntil(memberId: string, condition: (avatar: AvatarOnScreen) => boolean, timeoutMs = TIMEOUT_MS): Promise<AvatarOnScreen | undefined> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const avatar = (await this.avatars()).find((shown) => shown.memberId === memberId);
      if (avatar !== undefined && condition(avatar)) return avatar;
      await sleep(30);
    }
    return undefined;
  }

  // 幅 390 px・高さ 844 px の画面を、そのままの大きさの PNG にして書く。
  async screenshot(path: string): Promise<void> {
    const { data } = (await this.send("Page.captureScreenshot", {
      format: "png",
      // clip の scale は端末の px に掛かるので、deviceScaleFactor の 3 で割る。
      clip: { x: 0, y: 0, width: 390, height: 844, scale: 1 / 3 },
    })) as { data: string };
    writeFileSync(path, Buffer.from(data, "base64"));
  }

  private async press(point: Point): Promise<void> {
    for (const type of ["mousePressed", "mouseReleased"]) {
      await this.send("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
    }
  }

  private count(url: string): void {
    const { pathname } = new URL(url);
    if (pathname === "/ws") this.calls.ws += 1;
    if (pathname === "/auth/me") this.calls.me += 1;
  }

  // Vite の HMR の socket も同じページにあるが、そのメッセージは t を持たない。pong は JSON の外の、ただの文字列。
  private receive({ response }: Frame): void {
    if (response.payloadData === PONG) {
      this.pongsReceived += 1;
      return;
    }
    const message: unknown = JSON.parse(response.payloadData);
    if (typeof message === "object" && message !== null && "t" in message) this.inbox.push(message as ServerMessage);
  }
}

function you(snapshot: MessageOf<"snapshot"> | undefined): Presence | undefined {
  return snapshot?.members.find((member) => member.memberId === snapshot.you);
}

function manhattan(a: Tile, b: Tile): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function line(from: Tile, to: Tile): Tile[] {
  const n = manhattan(from, to);
  return Array.from({ length: n + 1 }, (_, i) => ({
    x: from.x + Math.sign(to.x - from.x) * i,
    y: from.y + Math.sign(to.y - from.y) * i,
  }));
}

// 画面に映っている部屋のマスのうち、まっすぐ行く 2 つの道（横に行ってから縦、縦に行ってから横）が、
// どちらも壁にぶつかるもの。いちばん遠いマスを返す。
function farRoomTile(from: Tile, view: View): Tile | undefined {
  const onScreen = (tile: Tile) => tappable(view, tile);
  const blocked = (corner: Tile, to: Tile) => [...line(from, corner), ...line(corner, to)].some((tile) => !TOWN.walkable(tile));
  const candidates = TOWN.regions
    .filter((region) => region.kind === "room")
    .flatMap((room) =>
      Array.from({ length: room.width * room.height }, (_, i) => ({ x: room.x + (i % room.width), y: room.y + Math.floor(i / room.width) })),
    )
    .filter((to) => TOWN.walkable(to) && onScreen(to))
    .filter((to) => blocked({ x: to.x, y: from.y }, to) && blocked({ x: from.x, y: to.y }, to));
  return candidates.sort((a, b) => manhattan(from, b) - manhattan(from, a))[0];
}

function walkDuration(motion: Motion): number {
  return ((motion.path.length - 1) / motion.speed) * 1000;
}

const LOGIN_SHOWN = `!document.getElementById("login").hidden`;
// 「GitHub でログイン」のボタンだけが出ていて、町も、つながり具合も、「ログアウト」も、吹き出しを打つ欄も出ていない。
const LOGIN_ONLY =
  `${LOGIN_SHOWN} && document.getElementById("login").getAttribute("href") === "/auth/login"` +
  ` && document.getElementById("logout").hidden && document.querySelector("#game canvas") === null` +
  ` && document.getElementById("status").textContent === "" && document.getElementById("talk").hidden`;
const TALK_STOPPED = `document.getElementById("send").disabled && document.getElementById("stamp-button").disabled`;
const STATUS = `document.getElementById("status").dataset.status`;
const OPEN = `${STATUS} === "open"`;
const REPLACED = `document.getElementById("status").textContent === "ほかの画面で開いています"`;
// 段階 0 の画面が localStorage に保存していた、ブラウザで作った仮の ID と、打った名前。
const OLD_KEYS = ["nutmeg-online:id", "nutmeg-online:name"];

async function run(port: number): Promise<void> {
  const page = await Page.open(port);
  await page.loading(() => page.send("Page.navigate", { url: PAGE_URL }));
  check(await page.waitFor(LOGIN_ONLY), "ログインの Cookie がなければ、「GitHub でログイン」のボタンだけが出る");

  await page.evaluate(OLD_KEYS.map((key) => `localStorage.setItem(${JSON.stringify(key)}, "old")`).join(";"));
  // GitHub を通らずに、ログインしたあとと同じ Cookie を入れる。手元の SESSION_SECRET で、仮のメンバーとして作る。
  const memberId = freshMemberId();
  await page.send("Network.setCookie", {
    name: SESSION_COOKIE,
    value: signedSession({ memberId, login: "test-a", name: "テスト A" }),
    url: PAGE_URL,
    httpOnly: true,
    sameSite: "Lax",
  });
  await page.loading(() => page.send("Page.reload"));
  const loginAtLoad = await page.evaluate<boolean>(LOGIN_SHOWN);
  check(await page.waitFor(OPEN), "ログインの Cookie があれば、町に入ってつながる");
  const loginWhenOpen = await page.evaluate<boolean>(LOGIN_SHOWN);
  check(!loginAtLoad && !loginWhenOpen, "ログインしていれば、ログインのボタンは出ない", { loginAtLoad, loginWhenOpen });
  check(
    await until(() => page.pingsSent > 0 && page.pongsReceived > 0),
    "つながると、画面が生存確認の ping を送り、サーバーから pong が返る",
    { pings: page.pingsSent, pongs: page.pongsReceived },
  );
  const oldKeys = await page.evaluate<(string | null)[]>(`${JSON.stringify(OLD_KEYS)}.map((key) => localStorage.getItem(key))`);
  check(
    oldKeys.every((value) => value === null),
    "段階 0 の画面が保存した仮の ID と名前は、開いたときに消える",
    oldKeys,
  );

  const first = await page.next("snapshot");
  const firstSelf = you(first);
  check(
    first !== undefined && firstSelf !== undefined && first.you === memberId && firstSelf.name === "テスト A",
    "入ると、snapshot に、Cookie の ID と名前で自分の丸がいる",
    first,
  );
  const from = firstSelf.motion.path[0];
  const target = [
    { x: from.x + 3, y: from.y },
    { x: from.x - 3, y: from.y },
    { x: from.x, y: from.y + 3 },
    { x: from.x, y: from.y - 3 },
  ].find(TOWN.walkable);
  check(target !== undefined, "入ったマスから 3 マス先に、歩けるマスがある", from);
  const firstView = await page.view(from);
  check(firstView !== undefined, "町の画面が、カメラを自分の丸に合わせて映す");
  check(
    firstView.width === 390 && firstView.tilePx >= MIN_TILE_CSS_PX,
    `幅 390 px の縦持ちの画面で、1 マスが ${MIN_TILE_CSS_PX} CSS px 以上の大きさに出る`,
    { width: firstView.width, height: firstView.height, tilePx: firstView.tilePx },
  );
  const walked = await page.walkTo(target, first.you, firstView);
  check(
    walked !== undefined && isDeepStrictEqual(walked.motion.path.at(-1), target),
    "マスをタップすると、自分の丸がそこまで歩く",
    { from, target, walked },
  );
  await sleep(walkDuration(walked.motion) + 200);

  await page.loading(() => page.send("Page.reload"));
  const shownAtLoad = await page.evaluate<boolean>(LOGIN_SHOWN);
  const opened = await page.waitFor(OPEN);
  const shownWhenOpen = await page.evaluate<boolean>(LOGIN_SHOWN);
  check(!shownAtLoad && !shownWhenOpen, "読み直しても、ログインのボタンは出ない", { shownAtLoad, shownWhenOpen });
  check(opened, "読み直したあと、ログインの Cookie でつながる");

  const second = await page.next("snapshot");
  // 丸の色は ID から決まる（client/src/town-scene.ts の colorOf）。同じ ID なら同じ色になる。
  check(second?.you === first.you, "読み直しても同じ ID でつながり、自分の丸は同じ色になる", {
    before: first.you,
    after: second?.you,
  });
  check(
    isDeepStrictEqual(you(second)?.motion.path, [target]),
    "読み直しても、自分の丸は読み直す前に止まったマスにいる",
    { target, after: you(second)?.motion },
  );

  const view = await page.view(target);
  check(view !== undefined, "読み直したあとも、カメラが自分の丸に合う");
  await talk(page, first.you, target, view);
  await rename(page, first.you);
  const far = farRoomTile(target, view);
  check(far !== undefined, "画面に、まっすぐ行くと壁にぶつかる部屋のマスが映っている", { target });
  const around = await page.walkTo(far, first.you, view);
  const path = around?.motion.path;
  check(
    around !== undefined &&
      path !== undefined &&
      isDeepStrictEqual(path[0], target) &&
      isDeepStrictEqual(path.at(-1), far) &&
      path.every(TOWN.walkable) &&
      path.slice(1).every((tile, i) => manhattan(tile, path[i] ?? tile) === 1),
    "遠くの部屋のマスをタップすると、壁を通らずに回り込んでそこまで歩く",
    { from: target, far, straight: manhattan(target, far), steps: path && path.length - 1, path },
  );
  await sleep(walkDuration(around.motion) + 200);

  // 同じブラウザの別のタブは Cookie が同じなので、同じ ID でつなぎ、前のタブの socket を置き換える。
  const other = await Page.open(port, PAGE_URL);
  check(await other.waitFor(OPEN), "同じブラウザの別のタブで開くと、そのタブがつながる");
  check(await page.waitFor(REPLACED), "前のタブには「ほかの画面で開いています」と出る", await page.evaluate(STATUS));
  // 切れたときは 1 秒後からつなぎ直す。それより長く待っても、前のタブはつなぎ直さない。
  await sleep(3000);
  const tabs = {
    oldTab: await page.evaluate<string>(STATUS),
    oldTabVisibility: await page.evaluate<string>("document.visibilityState"),
    newTab: await other.evaluate<string>(STATUS),
  };
  check(
    tabs.oldTab === "replaced" && tabs.oldTabVisibility === "visible" && tabs.newTab === "open",
    "見えている前のタブもつなぎ直さず、あとのタブがつながったまま",
    tabs,
  );

  await other.loading(() => other.click("#logout"));
  check(await other.waitFor(LOGIN_ONLY), "「ログアウト」を押すと、「GitHub でログイン」のボタンだけが出る");
  const { cookies } = (await other.send("Network.getCookies", { urls: [PAGE_URL] })) as { cookies: { name: string }[] };
  check(
    !cookies.some((cookie) => cookie.name === SESSION_COOKIE),
    "ログアウトすると、ブラウザからログインの Cookie が消える",
    cookies.map((cookie) => cookie.name),
  );

  // 接続が切れたとき。画面が開発中だけ置く window.dropSocket は、pong が来なかったときと同じく接続を捨てる。
  const later = freshMemberId();
  await other.send("Network.setCookie", {
    name: SESSION_COOKIE,
    value: signedSession({ memberId: later, login: "test-b", name: "テスト B" }),
    url: PAGE_URL,
    httpOnly: true,
    sameSite: "Lax",
  });
  await other.loading(() => other.send("Page.reload"));
  check(await other.waitFor(OPEN) && (await snapshotOf(other, later)) !== undefined, "もう一度ログインすると、町に入ってつながる");
  await other.evaluate("window.dropSocket()");
  const dropped = await other.waitFor(`${STATUS} === "closed"`);
  const rejoined = await other.waitFor(OPEN);
  check(
    dropped && rejoined && (await snapshotOf(other, later)) !== undefined,
    "接続が切れても、ログインしたままなら、同じ ID でつなぎ直す",
    { dropped, rejoined },
  );

  // サーバーに届かない間（/auth/me が通信の失敗になる）は、ログインの画面に戻らず、1・2 秒とあけて聞き直す。届くようになったら、つなぎ直す。
  await other.send("Fetch.enable", { patterns: [{ urlPattern: "*/auth/me" }] });
  const offline = { ...other.calls };
  await other.evaluate("window.dropSocket()");
  await sleep(OFFLINE_MS);
  const tries = { ws: other.calls.ws - offline.ws, me: other.calls.me - offline.me };
  const inTown = await other.evaluate<boolean>(`!${LOGIN_SHOWN} && document.querySelector("#game canvas") !== null`);
  await other.send("Fetch.disable");
  const back = await other.waitFor(OPEN);
  check(
    tries.ws === 0 && tries.me === 2 && inTown && back,
    `サーバーに届かない ${OFFLINE_MS / 1000} 秒の間は、ログインの画面に戻らず /auth/me を 2 回聞き直し、届くようになるとつなぎ直す`,
    { tries, inTown, back },
  );

  // ほかのタブでログアウトしたとき（期限が切れたときも同じ）。開いたままのタブの接続が、そのあとで切れる。
  await other.send("Network.deleteCookies", { name: SESSION_COOKIE, url: PAGE_URL });
  const before = { ...other.calls };
  const reloaded = await other.reloads(() => other.evaluate("window.dropSocket()"), RETRY_WATCH_MS);
  const loginOnly = reloaded && (await other.waitFor(LOGIN_ONLY));
  const atLogin = { ws: other.calls.ws - before.ws, me: other.calls.me - before.me };
  await sleep(RETRY_WATCH_MS);
  const afterLogin = { ws: other.calls.ws - before.ws - atLogin.ws, me: other.calls.me - before.me - atLogin.me };
  check(
    loginOnly,
    "ログインが切れたあとで接続が切れると、つなぎ直さずに、「GitHub でログイン」のボタンだけに戻る",
    { reloaded, atLogin, afterLogin },
  );
  check(
    atLogin.ws === 0 && atLogin.me <= 2 && afterLogin.ws === 0 && afterLogin.me === 0,
    `ログインの画面に戻るまで /ws をつなごうとせず、戻ったあと ${RETRY_WATCH_MS / 1000} 秒待っても、/ws も /auth/me も打たない`,
    { atLogin, afterLogin },
  );
}

// マスが、上と下の端に重なるものを除いた、画面に映るところに描かれているか。
function tappable(view: View, tile: Tile): boolean {
  const { x, y } = view.at(tile);
  const margin = view.tilePx / 2;
  return (
    x > margin &&
    x < view.width - margin &&
    y > TOP_BAR_CSS_PX + margin &&
    y < Math.min(view.height - margin, view.talkBarTop - ABOVE_TALK_BAR_CSS_PX)
  );
}

// point が、丸の頭の上（丸の上の端より上で、丸の真ん中の真上）にあるか。
function overHead(point: Point, avatar: AvatarOnScreen): boolean {
  return Math.abs(point.x - avatar.body.x) < 1 && point.y < avatar.body.y - avatar.radius;
}

// 段階 3 の吹き出しとスタンプ。ほかの人（B）は、仮のメンバーの WebSocket でつなぎ、自分の丸の近くまで歩いてくる。
async function talk(page: Page, me: string, standing: Tile, view: View): Promise<void> {
  const SAY = `document.getElementById("say")`;
  check(
    await page.evaluate<boolean>(`!document.getElementById("talk").hidden && !(${TALK_STOPPED})`),
    "町に入ってつながると、下に吹き出しを打つ欄とスタンプのボタンが出て、使える",
  );
  const fontPx = await page.evaluate<number>(`parseFloat(getComputedStyle(${SAY}).fontSize)`);
  check(fontPx >= 16, "吹き出しを打つ欄の文字は 16 px 以上（iOS の Safari が寄せて拡大しない）", fontPx);

  const bId = freshMemberId();
  const b = await Peer.connect(PAGE_URL.replace(/^http/, "ws"), "テスト B", bId);
  const bFrom = (await b.next("snapshot")).members.find((member) => member.memberId === bId)?.motion.path[0];
  if (bFrom === undefined) throw new Error("B の snapshot に B がいない");
  // 自分の丸から 2〜3 マス横（画面の端の近く）の、画面に映るマス。互いの吹き出しが重ならないように、なるべく 2 段上か下にする。
  const spot = [-3, 3, -2, 2]
    .flatMap((dx) => [-2, 2, -1, 1, 0].map((dy) => ({ x: standing.x + dx, y: standing.y + dy })))
    .find((tile) => TOWN.walkable(tile) && tappable(view, tile) && findPath(TOWN, bFrom, tile) !== null);
  check(spot !== undefined, "自分の丸の近くに、B が立てるマスが映っている", { standing });
  const path = findPath(TOWN, bFrom, spot);
  if (path !== null && path.length > 1) {
    b.send({ t: "move", path });
    const moved = await b.next("moved", (message) => message.memberId === bId);
    await sleep(walkDuration(moved.motion) + 200);
  }

  await page.click("#say");
  await page.send("Input.insertText", { text: "やあ" });
  const sentAt = Date.now();
  await page.pressEnter();
  const said = await page.next("said", TIMEOUT_MS, (message) => message.memberId === me);
  check(said?.text === "やあ", "欄に打って Enter を押すと、自分の吹き出しが町に流れる", said);
  check((await page.evaluate<string>(`${SAY}.value`)) === "", "送ると、欄が空になる");
  const mine = await page.avatarUntil(me, (avatar) => avatar.bubble !== null);
  check(
    mine?.bubble?.text === "やあ" && overHead(mine.bubble, mine),
    "自分の丸の頭の上に、吹き出しが出る",
    mine,
  );

  const later = "あとから来た吹き出しは、前のものに替わる";
  b.send({ t: "say", text: "前の吹き出し" });
  b.send({ t: "say", text: later });
  b.send({ t: "stamp", id: "clap" });
  const bStamped = await b.next("stamped", (message) => message.memberId === bId);
  const other = await page.avatarUntil(bId, (avatar) => avatar.stamp !== null && avatar.bubble?.text.replaceAll("\n", "") === later);
  const inPage = (point: Point) => point.x > 0 && point.x < view.width && point.y > 0 && point.y < view.height;
  check(
    other?.stamp?.emoji === STAMPS.clap.emoji && overHead(other.stamp, other) && inPage(other.stamp),
    "ほかの人（B）のスタンプが、B の丸の頭の上に、画面の中に出る",
    other,
  );
  check(
    other.bubble !== null && overHead(other.bubble, other) && other.stamp.y <= other.bubble.top + 1,
    "B の吹き出しも B の頭の上に出て、あとの吹き出しが前のものに替わる。スタンプは吹き出しの上に出る",
    other,
  );
  // B は自分の丸から 2〜3 マス横（画面の端の近く）に立つ。吹き出しは、しっぽを B に向けたまま、画面の中に寄る。
  check(
    other.bubble.left >= 0 && other.bubble.right <= view.width,
    "画面の端の近くの人の吹き出しも、画面からはみ出さない",
    { bubble: other.bubble, body: other.body, width: view.width },
  );
  if (TALK_SCREENSHOT !== undefined) {
    // スタンプは、出てから 0.15 秒かけて大きくなる。大きくなりきってから撮る。
    await sleep(300);
    await page.screenshot(TALK_SCREENSHOT);
    console.log(`    吹き出しとスタンプの出ている画面を ${TALK_SCREENSHOT} に書いた`);
  }

  const stampGone = await page.avatarUntil(bId, (avatar) => avatar.stamp === null, STAMP_SHOWN_MS + 2000);
  const stampGoneAfter = Date.now() - bStamped.at;
  check(
    stampGone !== undefined && stampGoneAfter >= STAMP_SHOWN_MS - GONE_EARLY_MS && stampGoneAfter <= STAMP_SHOWN_MS + GONE_LATE_MS,
    `スタンプは、出てから約 ${STAMP_SHOWN_MS / 1000} 秒で消える`,
    { stampGoneAfter },
  );
  const bubbleGone = await page.avatarUntil(me, (avatar) => avatar.bubble === null, SAY_SHOWN_MS + 2000);
  const bubbleGoneAfter = Date.now() - said.at;
  check(
    bubbleGone !== undefined && bubbleGoneAfter >= SAY_SHOWN_MS - GONE_EARLY_MS && bubbleGoneAfter <= SAY_SHOWN_MS + GONE_LATE_MS,
    `吹き出しは、出てから約 ${SAY_SHOWN_MS / 1000} 秒で消える`,
    { bubbleGoneAfter },
  );

  // パレットから、上限まで残りの回数だけスタンプを送る。
  const chosen = STAMP_IDS.slice(0, TALK_LIMIT - 1);
  const closedAfterChoosing: boolean[] = [];
  for (const id of chosen) {
    await page.click("#stamp-button");
    await page.click(`#palette button[data-stamp="${id}"]`);
    closedAfterChoosing.push(await page.evaluate<boolean>(`document.getElementById("palette").hidden`));
  }
  const fromPalette: (MessageOf<"stamped"> | undefined)[] = [];
  for (const id of chosen) {
    fromPalette.push(await page.next("stamped", TIMEOUT_MS, (message) => message.memberId === me && message.stampId === id));
  }
  check(
    fromPalette.every((stamped) => stamped !== undefined) && closedAfterChoosing.every(Boolean),
    "スタンプのボタンでパレットを開いて選ぶと、自分のスタンプが町に流れ、パレットは閉じる",
    { chosen, fromPalette, closedAfterChoosing },
  );
  check(!page.has((message) => message.t === "moved" && message.memberId === me), "欄やパレットをタップしても、自分の丸は歩かない");

  check(
    await page.waitFor(TALK_STOPPED),
    `${TALK_WINDOW_MS / 1000} 秒のうちに ${TALK_LIMIT} 回話すと、送るボタンとスタンプのボタンが止まる`,
  );
  await page.click("#say");
  await page.send("Input.insertText", { text: "まだ" });
  await page.pressEnter();
  const early = await page.next("said", 700, (message) => message.memberId === me);
  check(
    early === undefined && (await page.evaluate<string>(`${SAY}.value`)) === "まだ",
    "止まっている間は、Enter を押しても送らず、打った文は欄に残る",
    early,
  );
  const reopened = await page.waitFor(`!(${TALK_STOPPED})`, TALK_WINDOW_MS + 3000);
  const reopenedAfter = Date.now() - sentAt;
  check(
    reopened && reopenedAfter >= TALK_WINDOW_MS && reopenedAfter <= TALK_WINDOW_MS + 1500,
    `最初に話してから約 ${TALK_WINDOW_MS / 1000} 秒で、ボタンがまた使えるようになる`,
    { reopenedAfter },
  );
  await page.pressEnter();
  const late = await page.next("said", TIMEOUT_MS, (message) => message.memberId === me);
  check(late?.text === "まだ", "使えるようになってから Enter を押すと、欄に残っていた文が流れる", late);
  await b.close();
}

// GitHub で表示名を変えてログインし直したときと同じく、同じ ID・新しい名前の Cookie でつなぎ直す。名前の札も書き直す。
async function rename(page: Page, me: string): Promise<void> {
  await page.send("Network.setCookie", {
    name: SESSION_COOKIE,
    value: signedSession({ memberId: me, login: "test-a", name: "テスト A（新しい名前）" }),
    url: PAGE_URL,
    httpOnly: true,
    sameSite: "Lax",
  });
  await page.evaluate("window.dropSocket()");
  const renamed = await page.avatarUntil(me, (avatar) => avatar.name === "テスト A（新しい名前）");
  check(
    renamed !== undefined && (await snapshotOf(page, me)) !== undefined,
    "名前を変えてつなぎ直すと、自分の丸の名前の札が新しい名前になる",
    (await page.avatars()).find((avatar) => avatar.memberId === me),
  );
}

// 町の socket が受けた snapshot のうち、memberId として入ったもの。
async function snapshotOf(page: Page, memberId: string): Promise<MessageOf<"snapshot"> | undefined> {
  for (;;) {
    const snapshot = await page.next("snapshot");
    if (snapshot === undefined || snapshot.you === memberId) return snapshot;
  }
}

async function main(): Promise<void> {
  const profile = mkdtempSync(join(tmpdir(), "check-rejoin-"));
  const chrome = spawn(findChrome(), ["--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "about:blank"], {
    stdio: "ignore",
  });
  const exited = new Promise((resolve) => chrome.once("exit", resolve));
  try {
    await run(await devToolsPort(profile));
  } finally {
    chrome.kill();
    await exited;
    rmSync(profile, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
