import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { ServerMessage, Tile } from "@nutmeg/shared";
import type { AvatarOnScreen } from "../client/src/town-screen.ts";
import { PING, PONG } from "../shared/src/heartbeat.ts";
import { OUTDOOR } from "./town.ts";
import { within } from "./peer.ts";

// 確かめるスクリプトが、ヘッドレスの Chrome で画面を開き、DevTools から操作して読むための道具。

export const TIMEOUT_MS = 5000;
const TAP_TRIES = 5;
// ページを読み込んで、load が来るまで。Vite の開発サーバーは、初めて読むときに依存をまとめるので長めに取る。
const LOAD_MS = 30_000;

export type MessageOf<T extends ServerMessage["t"]> = Extract<ServerMessage, { t: T }>;
export type Point = { x: number; y: number };
export type { AvatarOnScreen } from "../client/src/town-screen.ts";
// ページ（CSS px）の上での、町のマスの大きさと位置。topBarBottom は、上の端のつながり具合と「メニュー」の段・町にいる人の段の下の端。
// talkBarTop は、下の端の吹き出しを打つ欄の上の端。
export type View = { tilePx: number; width: number; height: number; topBarBottom: number; talkBarTop: number; at: (tile: Tile) => Point };

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// 画面の上の端の段（つながり具合と「メニュー」、町にいる人）と、下の端の吹き出しを打つ欄に重なるマスは、タップしない。
// 下の端の欄より、マスの真ん中がこれだけ上にあれば、タップは町に届く。
const ABOVE_TALK_BAR_CSS_PX = 4;

// マスが、上と下の端に重なるものを除いた、画面に映るところに描かれているか。
export function tappable(view: View, tile: Tile): boolean {
  const { x, y } = view.at(tile);
  const margin = view.tilePx / 2;
  return (
    x > margin &&
    x < view.width - margin &&
    y > view.topBarBottom + margin &&
    y < Math.min(view.height - margin, view.talkBarTop - ABOVE_TALK_BAR_CSS_PX)
  );
}


export function findChrome(): string {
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
export async function devToolsPort(profile: string): Promise<number> {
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

// 対象の確かめの冒頭で一度だけ呼ぶ。3D は本番と同じく印を付けずに開く。
const town = process.env.TOWN ?? "3d";
export const is3D = town === "3d";
export function selectTown() {
  if (!is3D && town !== "2d") throw new Error("TOWN には 2d か 3d を指定する");
  console.log(`${town.toUpperCase()} の町で確かめる`);
  return (origin: string) => (is3D ? townAt(origin) : new URL("/?town3d=0", origin).href);
}
// 光の時刻（日本時間）を決めて開く 3D の町の URL。決めないと、打つ時刻で画面の明るさと影が変わる。
export function townAt(origin: string, at = "2026-06-21T12:00"): string {
  return new URL(`/?at=${at}`, origin).href;
}

// check-town3d と同じく、ヘッドレスの Chrome でも WebGL を使う。
export function withTownChrome(name: string, run: (port: number) => Promise<void>, flags: string[] = []) {
  return withChrome(name, run, is3D ? [...flags, "--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist"] : flags);
}

export class Page {
  private readonly ws: WebSocket;
  private readonly waiting = new Map<number, (message: CdpMessage) => void>();
  private readonly listeners = new Map<string, () => void>();
  // 町の socket が受けたメッセージ。画面に手を入れずに、自分の ID と丸のマスを読むのに使う。
  private readonly inbox: ServerMessage[] = [];
  private nextId = 1;
  // 生存確認で、画面が送った ping と、受けた pong の数。
  pingsSent = 0;
  movesSent = 0;
  lastMovePath?: readonly Tile[];
  pongsReceived = 0;
  // ページが開こうとした /ws と、送った /auth/me の数。つなぎ直しをくり返していないかを見る。
  readonly calls = { ws: 0, me: 0 };

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener("message", (event) => {
      const message: CdpMessage = JSON.parse(String(event.data));
      if (message.id !== undefined) this.waiting.get(message.id)?.(message);
      if (message.method === "Network.webSocketFrameReceived") this.receive(message.params as Frame);
      if (message.method === "Network.webSocketFrameSent") {
        const data = (message.params as Frame).response.payloadData;
        if (data === PING) this.pingsSent += 1;
        else if (data.startsWith("{")) {
          const message = JSON.parse(data);
          if (message.t === "move") {
            this.movesSent += 1;
            this.lastMovePath = message.path;
          }
        }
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

  // 画面の大きさを変え、ページがその大きさになるまで待つ。Emulation.setDeviceMetricsOverride は、ページの大きさが
  // 変わる前に返ることがある（込んだ機械では、返ってから数秒、前の大きさのままだった）。待たずに位置を測ると、
  // 前の大きさで測った位置を押してしまい、ボタンに当たらない。
  async resize(metrics: { width: number; height: number; deviceScaleFactor: number; mobile: boolean }): Promise<void> {
    await this.send("Emulation.setDeviceMetricsOverride", metrics);
    const applied = `innerWidth === ${metrics.width} && innerHeight === ${metrics.height} && devicePixelRatio === ${metrics.deviceScaleFactor}`;
    if (!(await this.waitFor(applied))) throw new Error(`${TIMEOUT_MS / 1000} 秒待っても、画面が ${metrics.width}×${metrics.height} にならない`);
  }

  // expression が Promise を返すときは、決まるのを待ってその値を返す。
  async evaluate<T>(expression: string): Promise<T> {
    const result = (await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })) as {
      result: { value: T };
    };
    return result.result.value;
  }

  // action を打ち、それで始まったページの読み込みが終わるまで待つ。LOAD_MS のうちに読み込みが終わらなければ（action で
  // 読み込みが始まらなかったときも）、止まったままにせず投げる。
  async loading(action: () => Promise<unknown>): Promise<void> {
    if (!(await this.reloads(action, LOAD_MS))) throw new Error(`${LOAD_MS / 1000} 秒待っても、ページの読み込みが終わらない`);
  }

  // action を打ったあと、timeoutMs 以内にページが読み直されたか。待ちの上限のタイマーは、決まったら消す（peer.ts の within）。
  // 残すと、確かめが終わっても node が上限まで終わらない。action が投げても、load を待つのをやめる。
  async reloads(action: () => Promise<unknown>, timeoutMs: number): Promise<boolean> {
    const loaded = new Promise<true>((resolve) => this.listeners.set("Page.loadEventFired", () => resolve(true)));
    try {
      await action();
      return (await within(loaded, timeoutMs)) ?? false;
    } finally {
      this.listeners.delete("Page.loadEventFired");
    }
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
    await this.tap(center);
  }

  // 3D を描けず 2D に切り替わった場合も、指定した町の成功には数えない。
  async townReady(): Promise<void> {
    const ready = is3D
      ? "window.town3d?.settled() && !window.display3d.closeUp().reading && window.display3d.canWalk() && window.loading.over"
      : "!window.town3d && window.avatarsOnScreen?.().length && !window.arrivalOnScreen()";
    if (!await this.waitFor(`window.whereAmI?.() && typeof window.drawnAt === "number" && ${ready}`, 40000))
      throw new Error(`${town} の町で歩けるようにならない`);
    if (is3D && !await this.waitFor("window.townWorld.lots().length && window.townWorld.ready() !== null", 60000))
      throw new Error("町を建て終わらない");
  }

  // whereAmI は四捨五入したマス。次の操作の前に、実際に描いた位置が到着するまで待つ。
  atTile(memberId: string, tile: Tile, timeoutMs = TIMEOUT_MS): Promise<boolean> {
    return this.waitFor(`(() => {
      const body = window.avatarsOnScreen().find(a => a.memberId === ${JSON.stringify(memberId)})?.body;
      const goal = window.tileOnScreen(${JSON.stringify(tile)});
      return body && Math.hypot(body.x - goal.x, body.y - goal.y) < 1;
    })()`, timeoutMs);
  }

  // standing のマスが画面に映り、カメラが止まるまで待ち、マスがページのどこに描かれるかを返す。
  // 画面は開発中だけ、マスの真ん中の位置を返す tileOnScreen を window に置く（client/src/town-scene.ts）。
  async view(standing: Tile): Promise<View | undefined> {
    await this.townReady();
    const read = () => {
      const tiles = [standing, { x: standing.x + 1, y: standing.y }];
      return this.evaluate<Point[] | null>(`window.tileOnScreen ? ${JSON.stringify(tiles)}.map(window.tileOnScreen) : null`);
    };
    const deadline = Date.now() + TIMEOUT_MS;
    let last = await read();
    while (Date.now() < deadline) {
      await sleep(100);
      const now = await read();
      const [here, next] = now ?? [];
      const size = await this.evaluate<{ width: number; height: number; topBarBottom: number; talkBarTop: number }>(
        `(() => { const rect = (id) => document.getElementById(id).getBoundingClientRect();` +
          ` return { width: innerWidth, height: innerHeight, topBarBottom: Math.max(...["status", "menu-button", "online"].map((id) => rect(id).bottom)),` +
          ` talkBarTop: rect("talk").top }; })()`,
      );
      const shown = here !== undefined && here.x > 0 && here.y > 0 && here.x < size.width && here.y < size.height;
      if (shown && next !== undefined && isDeepStrictEqual(now, last)) {
        const tilePx = next.x - here.x;
        // 3D は奥行きと丘の高さでマスの位置が変わる。候補を探す前に全マスを同じカメラで投影する。
        if (is3D) {
          const rows = await this.evaluate<Point[][]>(`Array.from({length:${OUTDOOR.height}}, (_, y) =>
            Array.from({length:${OUTDOOR.width}}, (_, x) => window.tileOnScreen({x,y})))`);
          return { tilePx, ...size, at: ({ x, y }) => rows[y]![x]! };
        }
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
      await this.tap(view.at(tile));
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

  // 縮めると、町を端末の解像度で描いているか（文字がぼけないか）が見えなくなる。
  async screenshot(path: string, width = 390, height = 844): Promise<void> {
    const { data } = (await this.send("Page.captureScreenshot", {
      format: "png",
      clip: { x: 0, y: 0, width, height, scale: 1 },
    })) as { data: string };
    writeFileSync(path, Buffer.from(data, "base64"));
  }

  // ページの point（CSS px）を 1 回タップする。
  async tap(point: Point): Promise<void> {
    for (const type of ["mousePressed", "mouseReleased"]) {
      await this.send("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
    }
  }

  // from から to まで、ボタンを押したまま（指でなぞるのと同じく）マウスを動かして離す。
  async drag(from: Point, to: Point, steps = 8): Promise<void> {
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", ...from, button: "left", buttons: 1, clickCount: 1 });
    for (let i = 1; i <= steps; i++) {
      const at = { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps };
      await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...at, button: "left", buttons: 1 });
    }
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...to, button: "left", buttons: 0, clickCount: 1 });
  }

  // point の上で、マウスのホイールを deltaY（CSS px、正で下へ）だけ回す。
  async wheel(point: Point, deltaY: number): Promise<void> {
    await this.send("Input.dispatchMouseEvent", { type: "mouseWheel", ...point, deltaX: 0, deltaY });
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

// 使い捨てのプロフィールで Chrome を立ち上げ、run が終わったら（落ちても）止めて、プロフィールを消す。
export async function withChrome(name: string, run: (port: number) => Promise<void>, flags: string[] = []): Promise<void> {
  const profile = mkdtempSync(join(tmpdir(), `${name}-`));
  const chrome = spawn(findChrome(), [...flags, "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "about:blank"], {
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
