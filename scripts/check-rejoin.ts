import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Motion, Presence, ServerMessage, Tile } from "@nutmeg/shared";
import { parseTownMap } from "../shared/src/town-map.ts";

const PAGE_URL = process.env.REJOIN_URL ?? "http://localhost:5173";
const TIMEOUT_MS = 5000;
const TAP_TRIES = 5;
// 縦持ちのスマホで、指でタップしやすいマスの大きさ。
const MIN_TILE_CSS_PX = 40;
// 画面の上の端には、つながり具合と「名前を変える」が重なる。ここのマスはタップしない。
const TOP_BAR_CSS_PX = 40;
const TOWN = parseTownMap(JSON.parse(readFileSync(new URL("../assets/maps/town.json", import.meta.url), "utf8")));

type MessageOf<T extends ServerMessage["t"]> = Extract<ServerMessage, { t: T }>;
type Point = { x: number; y: number };
// ページ（CSS px）の上での、町のマスの大きさと位置。
type View = { tilePx: number; width: number; height: number; at: (tile: Tile) => Point };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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
type FrameReceived = { response: { payloadData: string } };

class Page {
  private readonly ws: WebSocket;
  private readonly waiting = new Map<number, (message: CdpMessage) => void>();
  private readonly listeners = new Map<string, () => void>();
  // 町の socket が受けたメッセージ。画面に手を入れずに、自分の ID と丸のマスを読むのに使う。
  private readonly inbox: ServerMessage[] = [];
  private nextId = 1;

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener("message", (event) => {
      const message: CdpMessage = JSON.parse(String(event.data));
      if (message.id !== undefined) this.waiting.get(message.id)?.(message);
      if (message.method === "Network.webSocketFrameReceived") this.receive(message.params as FrameReceived);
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

  async waitFor(expression: string): Promise<boolean> {
    const deadline = Date.now() + TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (await this.evaluate<boolean>(expression)) return true;
      await sleep(50);
    }
    return false;
  }

  // 町の socket が受けた、まだ読んでいない t のメッセージのうち、最初の 1 つ。
  async next<T extends ServerMessage["t"]>(t: T, timeoutMs = TIMEOUT_MS): Promise<MessageOf<T> | undefined> {
    const isWanted = (message: ServerMessage): message is MessageOf<T> => message.t === t;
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
      const size = await this.evaluate<{ width: number; height: number }>("({ width: innerWidth, height: innerHeight })");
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
      const moved = await this.next("moved", 1000);
      if (moved?.memberId === you) return moved;
    }
    return undefined;
  }

  private async press(point: Point): Promise<void> {
    for (const type of ["mousePressed", "mouseReleased"]) {
      await this.send("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
    }
  }

  // Vite の HMR の socket も同じページにあるが、そのメッセージは t を持たない。
  private receive({ response }: FrameReceived): void {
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
  const margin = view.tilePx / 2;
  const onScreen = (tile: Tile) => {
    const { x, y } = view.at(tile);
    return x > margin && x < view.width - margin && y > TOP_BAR_CSS_PX + margin && y < view.height - margin;
  };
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

const FORM_SHOWN = `!document.getElementById("join").hidden`;
const STATUS = `document.getElementById("status").dataset.status`;
const OPEN = `${STATUS} === "open"`;
const REPLACED = `document.getElementById("status").textContent === "ほかの画面で開いています"`;

async function run(port: number): Promise<void> {
  const page = await Page.open(port);
  await page.loading(() => page.send("Page.navigate", { url: PAGE_URL }));
  check(await page.evaluate<boolean>(FORM_SHOWN), "名前を保存していなければ、名前の画面が出る");

  await page.evaluate(`document.getElementById("name").value = "check-rejoin"; document.getElementById("join").requestSubmit()`);
  check(await page.waitFor(OPEN), "名前を入れて入ると、つながる");

  const first = await page.next("snapshot");
  const firstSelf = you(first);
  check(first !== undefined && firstSelf !== undefined, "入ると、snapshot に自分の丸がいる", first);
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
  const shownAtLoad = await page.evaluate<boolean>(FORM_SHOWN);
  const opened = await page.waitFor(OPEN);
  const shownWhenOpen = await page.evaluate<boolean>(FORM_SHOWN);
  check(!shownAtLoad && !shownWhenOpen, "読み直しても、名前の画面は出ない", { shownAtLoad, shownWhenOpen });
  check(opened, "読み直したあと、保存した名前でつながる");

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

  await page.loading(() => page.click("#rename"));
  check(await page.evaluate<boolean>(FORM_SHOWN), "「名前を変える」を押すと、名前の画面が出る");

  await page.evaluate(`document.getElementById("name").value = "check-rejoin-2"; document.getElementById("join").requestSubmit()`);
  const third = await page.next("snapshot");
  check(
    third?.you === first.you && you(third)?.name === "check-rejoin-2",
    "名前を変えて入っても、ID は同じで、名前だけが変わる",
    { before: first.you, after: third?.you, name: you(third)?.name },
  );

  // 同じブラウザの別のタブは localStorage が同じなので、同じ ID でつなぎ、前のタブの socket を置き換える。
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
