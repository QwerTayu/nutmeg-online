import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Guild, MapId, Tile } from "@nutmeg/shared";
import { findPath } from "../client/src/path.ts";
import { tileAhead, walkEndsAt } from "../shared/src/motion.ts";
import { SAY_SHOWN_MS, STAMP_SHOWN_MS } from "../shared/src/talk.ts";
import { mapOf, withWorkshops, workshopId, workshopLayout } from "../shared/src/town-map.ts";
import { Page, type Point, withChrome } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { localD1 } from "./local-d1.ts";
import { Peer, check, sleep } from "./peer.ts";
import { OUTDOOR, TOWN } from "./town.ts";

// 段階 24 の途中の 3D の町（URL に ?town3d=1）を、ヘッドレスの Chrome で確かめる。サーバーと画面（Vite）を動かしてから打つ。
// マスが画面のどこに描かれるか・自分がどこにいるかは、画面が開発中だけ置く window.tileOnScreen・whereAmI・town3d から読む（client/src/town3d.ts）。

// chrome-headless-shell は、そのままでは WebGL を作れない。3D の画面を開く Chrome にだけ、ソフトウェアで WebGL を描くフラグを付ける。
// 2D の画面を確かめるスクリプト（check:stick など）には付けない。付けると、2 つ目のタブが返らないことがあった。
const WEBGL_FLAGS = ["--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist"];
const url = process.env.TOWN3D_URL ?? "http://localhost:5173";
// ほかの人が町につなぐ先（wrangler dev）。
const ws = process.env.SYNC_URL ?? "ws://127.0.0.1:8787";
// 画面を PNG にして書くフォルダ。入れたときだけ書く（書く画面は README の「確かめる」）。
const shots = process.env.TOWN3D_SHOTS;

// 390×844 の画面を、端末の px のまま（3 倍の 1170×2532）の PNG にして書く。フォルダがまだなければ作る。
async function shot(page: Page, name: string): Promise<void> {
  if (shots === undefined) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot(`${shots}/${name}.png`);
}

// 仮のメンバーとして、新しい町の ?town3d=1 を開き、町に入るまで待つ。
async function open(page: Page, name: string, touch = false): Promise<string> {
  const me = freshMemberId();
  for (const [cookie, value] of [[SESSION_COOKIE, signedSession({ memberId: me, login: "octocat", name })], [DEV_TOWN_COOKIE, freshTown()]] as const) {
    await page.send("Network.setCookie", { name: cookie, value, url, httpOnly: true, sameSite: "Lax" });
  }
  if (touch) await page.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await page.loading(() => page.send("Page.navigate", { url: `${url}/?town3d=1` }));
  check((await page.next("snapshot", 15000)) !== undefined, `${name}: 町に入る`);
  return me;
}

// 3D の町を描き始めて、歩けるまで待つ。仮のメンバーは初めて町に来るので、船で着いて、船着場に降りるまでは歩けない（client/src/display3d/arrival.ts）。
const canWalk = (page: Page) => page.waitFor("typeof window.drawnAt === 'number' && window.whereAmI?.() != null && window.display3d.canWalk()", 15000);

// 新しいタブで ?town3d=1 を開き、3D の町を描き始めるまで待つ。
async function enter(port: number, name: string, touch = false): Promise<{ page: Page; me: string }> {
  const page = await Page.open(port, "about:blank");
  const me = await open(page, name, touch);
  check(await canWalk(page), `${name}: 3D の町を描き始める`);
  return { page, me };
}

// WebGL を作れない端末で ?town3d=1 を開くと、今の町の画面（Phaser）で開き、3D で描けないわけを出す。
// フラグを付けない chrome-headless-shell は WebGL を作れないので、それで開く。
async function withoutWebGL(port: number): Promise<void> {
  const page = await Page.open(port);
  check(await page.evaluate<boolean>('document.createElement("canvas").getContext("webgl2") === null'), "フラグのない Chrome は WebGL2 を作れない");
  await open(page, "描けない端末");
  const shown = () => page.evaluate<{ toast: string; error: string }>(
    '({ toast: document.getElementById("toast").textContent, error: document.getElementById("startup-error").textContent })',
  );
  check(await page.waitFor("typeof window.avatarsOnScreen === 'function' && window.avatarsOnScreen().length > 0", 15000), "今の町の画面で開く", await shown());
  const { toast, error } = await shown();
  check(toast.includes("WebGL") && error === "", "3D で描けないわけを出し、立ち上げのエラーは出さない", { toast, error });
  check(await page.evaluate<boolean>('getComputedStyle(document.getElementById("turn")).display === "none"'), "回すボタンは出さない");
  check(await page.evaluate<boolean>('getComputedStyle(document.querySelector("#game canvas")).touchAction !== "none"'), "Phaser の canvas には touch-action: none を当てない");
}

// 指でなぞると、Phaser の画面と同じく、指を置いたところにジョイスティックが出て、離すまで歩き続ける。
// 3D の canvas に touch-action がないと、ブラウザがなぞる操作を受け取り、1 回目の pointermove の直後に pointercancel が来て止まる。
async function touchStick(page: Page, me: string): Promise<void> {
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
}

const turns = (page: Page) => page.evaluate<number>("window.town3d.turns()");

// 道の最初の区間の向きが、今の画面で何度に映るか（右が 0 度、下向きが正）。区間が 1 つもなければ NaN。
// 区間そのものではなく、自分の足元から同じ向きに 1 マス進んだ所までを測る。カメラは自分を追うので、
// 測るまでに歩いて扉をくぐると、カメラは扉の向こうのマップの自分を映す。そのとき元の区間はカメラの後ろに回り、逆向きに映る。
async function firstLegDegrees(page: Page, path: readonly Point[]): Promise<number> {
  const [from, to] = path;
  if (from === undefined || to === undefined) return NaN;
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const step = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  const screen = await page.evaluate<{ dx: number; dy: number }>(`(() => {
    const here = window.whereAmI().tile;
    const a = window.tileOnScreen(here);
    const b = window.tileOnScreen({ x: here.x + ${step.x}, y: here.y + ${step.y} });
    return { dx: b.x - a.x, dy: b.y - a.y };
  })()`);
  return (Math.atan2(screen.dy, screen.dx) * 180) / Math.PI;
}

const center = (page: Page, id: string) => page.evaluate<Point>(
  `(() => { const r = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`,
);

// 1 本の指で回すボタンを押すと、1 回だけ回る。指が触れた瞬間に回し、離したあとに来る click では、もう 1 回は回らない。
// 右に回して左に戻すので、終わると回す前の向きに戻る。
async function tapTurns(page: Page): Promise<void> {
  for (const [id, by] of [["turn-right", -1], ["turn-left", 1]] as const) {
    await page.evaluate(`window.turnClicks = 0; document.getElementById(${JSON.stringify(id)}).addEventListener("click", () => { window.turnClicks += 1; }, { once: true })`);
    const before = await turns(page);
    await page.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ ...(await center(page, id)), id: 1 }] });
    await page.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const clicked = await page.waitFor("window.turnClicks === 1");
    const after = await turns(page);
    check(clicked && after === before + by && (await settled(page)), `1 本の指で${id === "turn-right" ? "右" : "左"}に回すボタンを押すと、1 回だけ回る`, { clicked, before, after });
  }
}

// ジョイスティックを倒したまま、2 本目の指で回すボタンを押すと、45 度回り、倒している画面の向き（ここでは右）に歩く道を送り直す。
// ジョイスティックは 1 本目の指を捕まえている（client/src/stick.ts）ので、2 本目の指で押しても、ブラウザは click を作らない。
async function secondFingerTurns(page: Page, me: string): Promise<void> {
  const stick = { x: 195, y: 500, id: 1 };
  const held = { ...stick, x: stick.x + 45 };
  const finger = { ...(await center(page, "turn-right")), id: 2 };
  await page.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [stick] });
  for (const dx of [6, 12, 20, 30, 40, 45]) {
    await page.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ ...stick, x: stick.x + dx }] });
    await sleep(30);
  }
  const walking = await page.next("moved", 2000, (m) => m.memberId === me);
  check(walking !== undefined, "ジョイスティックを右に倒して歩き出す");
  // 歩き始めて 0.3 秒の所を描くまで待ってから、歩いている途中で回す。
  await page.waitFor(`window.drawnAt >= ${walking.motion.startedAt + 300}`);
  const before = await turns(page);
  await page.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [held, finger] });
  const turned = await page.next("moved", 1500, (m) => m.memberId === me);
  const sent = page.lastMovePath;
  const after = await turns(page);
  // 2 本目の指だけを離す（CDP は、前の touchMove から消えた指を離す）。
  await page.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [held] });
  const stickShown = await page.evaluate<boolean>('document.querySelector("#stick").offsetWidth > 0');
  check(after === before - 1 && stickShown && turned !== undefined && sent !== undefined && sent.length >= 2,
    "ジョイスティックを倒したまま、2 本目の指で回すボタンを押すと、45 度回って歩く道を送り直す", { before, after, stickShown, turned: turned !== undefined, sent });
  await page.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  check(await settled(page), "2 本目の指で回したあと、45 度回り終える");
  const [from, to] = sent;
  const degrees = await firstLegDegrees(page, sent);
  check(Math.abs(degrees) < 25, "2 本目の指で回して送り直した道は、回したあとの画面で右へ進む", { from, to, degrees, at: await where(page) });
}

// 指で確かめる（ジョイスティック、回すボタンのタップ、ジョイスティックを倒したまま 2 本目の指で回す）。
async function fingers(port: number): Promise<void> {
  const { page, me } = await enter(port, "指", true);
  await touchStick(page, me);
  await tapTurns(page);
  await secondFingerTurns(page, me);
  await page.loading(() => page.send("Page.navigate", { url: "about:blank" }));
}

const where = (page: Page) => page.evaluate<{ map: string; tile: Tile } | null>("window.whereAmI()");

// 自分が map の tile に立つまで待つ。
const standsAt = (page: Page, map: string, tile: Tile, timeoutMs = 30000) =>
  page.waitFor(`(() => { const w = window.whereAmI(); return w?.map === ${JSON.stringify(map)} && w.tile.x === ${tile.x} && w.tile.y === ${tile.y}; })()`, timeoutMs);

// 全体マップで屋外の tile を押し、歩き終わるまで待つ。建物を押すと、扉の前まで歩く。歩き終えたマスを返す。
async function walkOnMap(page: Page, me: string, tile: Tile): Promise<Tile> {
  await page.click("#minimap");
  const at = await page.evaluate<{ x: number; y: number }>(`(() => {
    const r = document.querySelector("#chart canvas").getBoundingClientRect();
    return { x: r.left + r.width * (${tile.x} + .5) / ${OUTDOOR.width}, y: r.top + r.height * (${tile.y} + .5) / ${OUTDOOR.height} };
  })()`);
  await page.tap(at);
  const moved = await page.next("moved", 3000, (m) => m.memberId === me);
  const end = moved?.motion.path.at(-1);
  check(moved !== undefined && end !== undefined && (await standsAt(page, OUTDOOR.id, end, 60000)), `全体マップで (${tile.x}, ${tile.y}) を押して歩く`);
  // 歩き終えた時刻より後のフレームを描くまで待つ。カメラが着いたマスを映してから、マスを押したり画面を撮ったりする。
  await page.waitFor(`window.drawnAt >= ${walkEndsAt(moved.motion)}`);
  return end;
}

// 今より後に、町を 1 フレーム描くまで待つ。
async function nextFrame(page: Page): Promise<void> {
  const before = await page.evaluate<number>("window.drawnAt");
  await page.waitFor(`window.drawnAt !== ${before}`);
}

// 3D の画面に描かれた tile をクリックして、そこへ歩き出す。
async function clickTile(page: Page, me: string, tile: Tile): Promise<void> {
  await page.tap(await page.evaluate<{ x: number; y: number }>(`window.tileOnScreen(${JSON.stringify(tile)})`));
  check((await page.next("moved", 3000, (m) => m.memberId === me)) !== undefined, `マス (${tile.x}, ${tile.y}) をクリックして歩く`);
}

// 自分の足元が、上と下の欄に隠れない範囲の真ん中に映っているか（ページの中で評価する式）。
// 注視点は足元より少し上（FOCUS_HEIGHT）なので、足元は真ん中より少し下に映る。
const CENTERED = `(() => {
  const r = (id) => document.getElementById(id).getBoundingClientRect();
  const top = Math.max(r("status").bottom, r("menu-button").bottom, r("online").bottom);
  const feet = window.tileOnScreen(window.whereAmI().tile);
  const middle = (top + r("talk").top) / 2;
  return { ok: Math.abs(feet.x - innerWidth / 2) < 2 && Math.abs(feet.y - middle) < 16, feet, middle };
})()`;
const centered = (page: Page) => page.evaluate<{ ok: boolean; feet: { x: number; y: number }; middle: number }>(CENTERED);
// 自分が真ん中に映るまで待つ。欄の大きさが変わってから、測り直したフレームを描くまでは、真ん中からずれて映る。
const becomesCentered = (page: Page) => page.waitFor(`${CENTERED}.ok`);

// 立ち止まっている間は、上と下の欄の大きさを毎フレーム測り直さない。毎フレーム、DOM を書き換えた直後に測ると、
// そのたびにブラウザに配置を計算し直させる。欄の大きさが変わったときは、測り直して自分を真ん中に置き直す。
async function barsMeasuredOnChange(page: Page): Promise<void> {
  await page.evaluate(`(() => {
    window.barReads = 0;
    window.frames = 0;
    const bars = new Set(["status", "menu-button", "online", "talk"]);
    const read = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      if (bars.has(this.id) || this.classList.contains("town3d")) window.barReads += 1;
      return read.call(this);
    };
    const count = () => { window.frames += 1; requestAnimationFrame(count); };
    requestAnimationFrame(count);
  })()`);
  // 込んだ機械では、1 秒に 10 フレーム描けないことがある。時間ではなく、10 フレーム描くまで待って数える。
  await page.waitFor("window.frames >= 10");
  const counted = await page.evaluate<{ reads: number; frames: number }>("({ reads: window.barReads, frames: window.frames })");
  check(counted.frames >= 10 && counted.reads <= 5, `立ち止まっている間は、欄の大きさを毎フレーム測らない（${counted.frames} フレームで ${counted.reads} 回）`, counted);
  check((await centered(page)).ok, "自分は、欄に隠れない範囲の真ん中に映る", await centered(page));
  await page.evaluate('document.getElementById("talk").style.paddingBottom = "120px"');
  check(await becomesCentered(page), "下の欄が高くなると、測り直して真ん中に置き直す", await centered(page));
  await page.evaluate('document.getElementById("talk").style.paddingBottom = ""');
  check(await becomesCentered(page), "下の欄が戻ると、また真ん中に置き直す", await centered(page));
}

const turnShown = (page: Page) => page.evaluate<boolean>('getComputedStyle(document.getElementById("turn")).display !== "none"');

// スタンプのパレットを開いている間は、回すボタンを隠す。パレットは回すボタンの上に重なり、開いている間は歩けもしない。
async function paletteHidesTurn(page: Page): Promise<void> {
  check(await turnShown(page), "回すボタンが出ている");
  await page.click("#stamp-button");
  check(await page.waitFor('!document.getElementById("palette").hidden'), "スタンプのパレットが開く");
  const hit = await page.evaluate<string>(`(() => {
    const r = document.getElementById("turn-left").getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return top?.closest("#palette") ? "palette" : top?.id || top?.tagName || "none";
  })()`);
  check(!(await turnShown(page)), "パレットを開いている間は、回すボタンを隠す", { atTurnLeft: hit });
  await page.click("#stamp-button");
  check((await page.waitFor('document.getElementById("palette").hidden')) && (await turnShown(page)), "パレットを閉じると、回すボタンが戻る");
}

// スピーカーの設定（.audio-panel）を開いている間も、回すボタンを隠す。設定はパレットと同じく左下から開き、回すボタンの上に重なる。
// マイクの設定も同じ .audio-panel だが、ボイスを使えるときだけ出るので、いつも出るスピーカーで確かめる。
async function audioPanelHidesTurn(page: Page): Promise<void> {
  await page.click("#speaker-choose");
  check(await page.waitFor('!document.getElementById("speaker-panel").hidden'), "スピーカーの設定が開く");
  const hit = await page.evaluate<string>(`(() => {
    const r = document.getElementById("turn-left").getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return top?.closest(".audio-panel")?.id || top?.id || top?.tagName || "none";
  })()`);
  check(!(await turnShown(page)), "スピーカーの設定を開いている間は、回すボタンを隠す", { atTurnLeft: hit });
  await page.click("#speaker-choose");
  check((await page.waitFor('document.getElementById("speaker-panel").hidden')) && (await turnShown(page)), "スピーカーの設定を閉じると、回すボタンが戻る");
}

// 画面が高いほどカメラは遠くなる。屋外の霧は、どの高さの画面でも、自分の足元より奥から始める。
async function fogBeyondFeet(page: Page): Promise<void> {
  // 画面の高さを変え、その高さで描いたフレームを待つ。待たずに読むと、前の高さの霧とカメラを読む。
  const resize = async (height: number) => {
    await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height, deviceScaleFactor: 3, mobile: true });
    await page.waitFor(`innerHeight === ${height}`);
    await nextFrame(page);
  };
  for (const height of [844, 1440]) {
    await resize(height);
    const seen = await page.evaluate<{ fog: { near: number; far: number }; focus: number }>("({ fog: window.town3d.fog(), focus: window.town3d.focusDistance() })");
    check(seen.fog.near > seen.focus, `高さ ${height} の画面でも、霧は自分の足元より奥から始まる`, seen);
  }
  await resize(844);
}

// 回したあと、回す前の向きに描き終えるまで待つ。
const settled = (page: Page) => page.waitFor("window.town3d.yaw() === window.town3d.turns() * Math.PI / 4", 3000);

// キーボードでは、回すボタンにフォーカスして Enter を押すと、1 回だけ回る。
// Space で押したときも同じ click（detail が 0）で回すが、ボイスを使えるときは Space を話すキーに使うので、いつも確かめられる Enter で確かめる。
async function keyboardTurns(page: Page): Promise<void> {
  for (const [id, by] of [["turn-right", -1], ["turn-left", 1]] as const) {
    const before = await turns(page);
    await page.evaluate(`document.getElementById(${JSON.stringify(id)}).focus()`);
    await page.pressEnter();
    const after = await turns(page);
    check(after === before + by && (await settled(page)), `${id === "turn-right" ? "右" : "左"}に回すボタンにフォーカスして Enter を押すと、1 回だけ回る`, { before, after });
  }
  await page.evaluate("document.activeElement.blur()");
}

// キーを押したまま回すと、押している画面の向き（ここでは右）に合わせて、地図の上の歩く向きを引き直す。
async function turnWhileHeld(page: Page, me: string): Promise<void> {
  const key = (type: "keyDown" | "keyUp") => page.send("Input.dispatchKeyEvent", { type, code: "ArrowRight", key: "ArrowRight", windowsVirtualKeyCode: 39 });
  await key("keyDown");
  const walking = await page.next("moved", 2000, (m) => m.memberId === me);
  check(walking !== undefined, "右のキーで歩き出す");
  // 歩き始めて 0.3 秒の所を描くまで待ってから、歩いている途中で回す。
  await page.waitFor(`window.drawnAt >= ${walking.motion.startedAt + 300}`);
  await page.click("#turn-right");
  const turned = await page.next("moved", 1500, (m) => m.memberId === me);
  // 画面が送った道（サーバーが返す道は、今いる区間の後ろの頂点から始まる）。
  const sent = page.lastMovePath;
  await key("keyUp");
  check(turned !== undefined && sent !== undefined, "キーを押したまま右に回すと、歩く道を送り直す");
  check((await page.next("moved", 2000, (m) => m.memberId === me)) !== undefined, "離すと止まる");
  check(await settled(page), "45 度回り終える");
  const [from, to] = sent;
  const degrees = await firstLegDegrees(page, sent);
  check(Math.abs(degrees) < 25, "送り直した道は、回したあとの画面で右へ進む", { from, to, degrees, at: await where(page) });
  await page.click("#turn-left");
  check(await settled(page), "左に回して戻す");
}

// 全体マップで広場まで歩き、右に 90 度回して、元に戻す。
async function plaza(page: Page, me: string): Promise<void> {
  const tile = await walkOnMap(page, me, { x: 20, y: 21 });
  check((await page.evaluate<{ area: string }>("window.whereAmI()")).area === "広場", "広場に着く", tile);
  await shot(page, "plaza");
  for (let i = 0; i < 2; i++) await page.click("#turn-right");
  check((await settled(page)) && (await page.evaluate<number>("window.town3d.turns()")) === -2, "右に 2 回押すと、90 度回る");
  check((await centered(page)).ok, "回したあとも、自分は真ん中に映る", await centered(page));
  await shot(page, "plaza-right-90");
  for (let i = 0; i < 2; i++) await page.click("#turn-left");
  check(await settled(page), "左に 2 回押して戻す");
}

// 建物の中では、屋外の昼の霧をかけない（暗い床と自分が、空の色で霞まない）。外に出ると戻す。
async function tavern(page: Page, me: string): Promise<void> {
  const door = OUTDOOR.doors.find((d) => d.to.map === "tavern")!;
  const exit = mapOf(TOWN, door.to.map).doors.find((d) => d.to.map === OUTDOOR.id)!;
  check((await page.evaluate("window.town3d.fog()")) !== null, "屋外では霧がかかる");
  await walkOnMap(page, me, door.tile);
  await clickTile(page, me, door.tile);
  check(await standsAt(page, "tavern", door.to.tile), "扉をくぐって酒場に入る", await where(page));
  // 霧は、酒場の床を描くフレームで外れる。立ったのを読んでから、そのフレームを描くまで待つ。
  check(await page.waitFor("window.town3d.fog() === null"), "酒場の中では霧をかけない", await page.evaluate("window.town3d.fog()"));
  await shot(page, "tavern");
  await clickTile(page, me, exit.tile);
  check(await standsAt(page, OUTDOOR.id, exit.to.tile), "酒場を出る", await where(page));
  check(await page.waitFor("window.town3d.fog() !== null"), "外に出ると霧が戻る");
}

// 自分と同じマップにいる人の、3D の住人と名前の札（client/src/people3d/people.ts の drawn）。
type PersonDrawn = {
  memberId: string;
  gait: "walk" | "idle";
  facing: number;
  leg: number | null;
  head: { x: number; y: number; top: number; onScreen: boolean } | null;
  // mic は、マイクの印が入（true）か切（false）か。印がなければ null。
  plate: { left: number; right: number; top: number; bottom: number; name: string; hasIcon: boolean; mic: boolean | null } | null;
};
const peopleDrawn = (page: Page) => page.evaluate<PersonDrawn[]>("window.town3d.people()");
const personDrawn = async (page: Page, id: string) => (await peopleDrawn(page)).find((p) => p.memberId === id);
// memberId の人（p）について、condition（ページの中の式）が成り立つまで待つ。
const personUntil = (page: Page, id: string, condition: string, timeoutMs?: number) =>
  page.waitFor(`(() => { const p = window.town3d.people().find((p) => p.memberId === ${JSON.stringify(id)}); return ${condition}; })()`, timeoutMs);

// 仮のメンバーを屋外の tile まで歩かせ、サーバーが受けた moved の motion を返す。
async function sendTo(peer: Peer, id: string, tile: Tile) {
  const here = peer.placeOf(id);
  const path = here && findPath(OUTDOOR, tileAhead(here.motion, peer.serverNow()), tile);
  if (!path) throw new Error(`(${tile.x}, ${tile.y}) への道がない`);
  peer.send({ t: "move", map: OUTDOOR.id, path });
  return (await peer.next("moved", (m) => m.memberId === id)).motion;
}

// tile に立っている人の名前の札が、頭の上にあるか。足元（マスの真ん中）の真上で、背の高さだけ離れたところに、札の下の端がある。
async function plateAboveHead(page: Page, id: string, tile: Tile) {
  await nextFrame(page);
  const person = await personDrawn(page, id);
  const feet = await page.evaluate<Point>(`window.tileOnScreen(${JSON.stringify(tile)})`);
  const plate = person?.plate;
  if (!person?.head || !plate) return { ok: false, feet, person };
  const above = feet.y - plate.bottom;
  const centered = Math.abs((plate.left + plate.right) / 2 - person.head.x) < 1 && Math.abs(plate.bottom - person.head.y) < 1 && Math.abs(plate.top - person.head.top) < 1;
  return { ok: centered && Math.abs(person.head.x - feet.x) < 16 && above > 40 && above < 100, feet, person };
}

// ほかの人は、ボクセルの住人と名前の札で出る。歩いている間は歩く動き、止まると待機の動きになり、札は頭の上についていく。
async function people(port: number): Promise<void> {
  const page = await Page.open(port, "about:blank");
  // 町との WebSocket を覚えておき、あとでボイスの知らせが届いたことにする（手元のサーバーは、ボイスの鍵がないと送らない）。
  await page.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.WebSocket = class extends WebSocket { constructor(...args) { super(...args); if (new URL(this.url).pathname === "/ws") window.townSocket = this; } }`,
  });
  const me = await open(page, "広場の人");
  check(await canWalk(page), "広場の人: 3D の町を描き始める");
  // カメラは描いたフレームの数だけ回る。町を組み立てている間はフレームが遅いので、置き終えてから確かめる。
  await page.waitFor(RAISED, 60000);
  const { cookies } = (await page.send("Network.getCookies", { urls: [url] })) as { cookies: { name: string; value: string }[] };
  const town = cookies.find((cookie) => cookie.name === DEV_TOWN_COOKIE)?.value;
  check(town !== undefined, "画面と同じ町を選ぶ");
  const mine = await walkOnMap(page, me, { x: 20, y: 21 });
  check((await plateAboveHead(page, me, mine)).ok, "自分の頭の上に、名前の札が出る", await plateAboveHead(page, me, mine));

  // アイコンが読めるよう、GitHub のドキュメントの見本の人（octocat）の ID で入る（check:avatars と同じ）。
  const octocat = "583231";
  const friend = await Peer.connect(ws, "octocat", octocat, { town });
  await friend.next("snapshot");
  check(await personUntil(page, octocat, "p?.leg != null"), "町に入った人の、3D の住人が出る");
  check((await personDrawn(page, octocat))?.plate === null, "画面の外にいる人の札は出さない", await personDrawn(page, octocat));

  const tile = { x: 18, y: 22 };
  const motion = await sendTo(friend, octocat, tile);
  check(await personUntil(page, octocat, 'p.gait === "walk" && Math.abs(p.leg) > 0.5'), "歩いている間は、足を振る");
  check(await personUntil(page, octocat, "p.plate !== null", 30000), "画面に入ると、名前の札が出る");
  check(await personUntil(page, octocat, 'p.gait === "idle" && Math.abs(p.leg) < 0.1', 30000), "着くと、待機の動きになる");
  const [from, to] = motion.path.slice(-2) as [Tile, Tile];
  const heading = Math.atan2(to.x - from.x, to.y - from.y);
  check(await personUntil(page, octocat, `Math.cos(p.facing - ${heading}) > 0.99`), "進んだ向きを向いて止まる", { heading, person: await personDrawn(page, octocat) });
  const before = await plateAboveHead(page, octocat, tile);
  check(before.ok && before.person?.plate?.name === "octocat", "止まった人の頭の上に、名前の札がある", before);
  check(await personUntil(page, octocat, "p.plate?.hasIcon", 15000), "札に GitHub のアイコンが出る");
  for (let i = 0; i < 2; i++) await page.click("#turn-right");
  check(await settled(page), "90 度回す");
  const after = await plateAboveHead(page, octocat, tile);
  check(after.ok && Math.hypot(after.feet.x - before.feet.x, after.feet.y - before.feet.y) > 48, "回したあとも、札は頭の上についている", { before, after });
  for (let i = 0; i < 2; i++) await page.click("#turn-left");
  check(await settled(page), "向きを戻す");

  // 大勢いても、住人は 1 回でまとめて描く。
  const drawing = async () => {
    await nextFrame(page);
    return page.evaluate<{ calls: number; triangles: number }>("(({ calls, triangles }) => ({ calls, triangles }))(window.town3d.info())");
  };
  const two = await drawing();
  // 自分のまわりの、1 つおきのマスに立たせる。
  const spots: Tile[] = [];
  for (let y = 18; y <= 25; y++) for (let x = 16 + (y % 2); x <= 24; x += 2) if (OUTDOOR.walkable({ x, y }) && !(x === mine.x && y === mine.y)) spots.push({ x, y });
  const crowd = await Promise.all(Array.from({ length: 28 }, async (_, i) => {
    const id = freshMemberId();
    const peer = await Peer.connect(ws, `旅人 ${i + 1}`, id, { town });
    await peer.next("snapshot");
    return { peer, end: walkEndsAt(await sendTo(peer, id, spots[i % spots.length]!)) };
  }));
  await page.waitFor(`window.drawnAt > ${Math.max(...crowd.map(({ end }) => end)) + 300}`, 60000);
  check(await page.waitFor("window.town3d.people().length === 30 && window.town3d.people().every((p) => p.leg !== null)", 30000), "30 人の住人が出る", (await peopleDrawn(page)).length);
  const thirty = await drawing();
  // 鴎と煙は動いて画面に出入りするので、その分は数回ゆれる。28 人を別々に描けば、28 回より多く増える。
  check(thirty.calls <= two.calls + 5, `30 人いても、描く回数は 2 人のときとほぼ同じ（2 人 ${two.calls} 回・三角形 ${two.triangles}、30 人 ${thirty.calls} 回・三角形 ${thirty.triangles}）`, { two, thirty });
  await shot(page, "people-plaza");
  for (let i = 0; i < 3; i++) await page.click("#turn-right");
  await settled(page);
  await shot(page, "people-plaza-right-135");

  const mics = async () => ((await nextFrame(page)), [(await personDrawn(page, me))?.plate?.mic, (await personDrawn(page, octocat))?.plate?.mic]);
  check(JSON.stringify(await mics()) === "[null,null]", "ボイスを使えないときは、札にマイクの印を出さない", await mics());
  const voice = JSON.stringify({ t: "voice", speakers: [{ memberId: octocat, sessionId: "check" }] });
  await page.evaluate(`void window.townSocket.dispatchEvent(new MessageEvent("message", { data: ${JSON.stringify(voice)} }))`);
  check(JSON.stringify(await mics()) === "[false,true]", "ボイスを使えるときは、マイクの入と切の印を札に出す", await mics());

  for (const { peer } of crowd) await peer.close();
  await friend.close();
  check(await page.waitFor(`window.town3d.people().length === 1 && document.querySelectorAll(".nameplate").length === 1`), "町を出た人の、住人と札が消える", await peopleDrawn(page));
  await page.loading(() => page.send("Page.navigate", { url: "about:blank" }));
}

type RoomDrawn = { looks: ("shown" | "faded" | "hidden")[]; seen: number; ms: number };
const room = (page: Page) => page.evaluate<RoomDrawn | null>("window.town3d.room()");
const memory = (page: Page) => page.evaluate<{ geometries: number; textures: number }>("window.town3d.memory()");

// カメラを 45 度ずつ 1 周させ、どの向きでも、自分の体の半分以上が部屋の物に隠れずに見えるかを確かめる。見せ方を向きごとに返す。
async function seenAllAround(page: Page, name: string): Promise<RoomDrawn[]> {
  const around: RoomDrawn[] = [];
  for (let k = 0; k < 8; k++) {
    await page.click("#turn-right");
    await settled(page);
    await nextFrame(page);
    around.push((await room(page))!);
  }
  check(around.every((r) => r.seen >= 0.5), `${name}: 8 方向のどこから見ても、自分が壁や家具に隠れない`, around);
  check(around.some((r) => r.looks.includes("hidden")) && around.some((r) => !r.looks.includes("hidden")), `${name}: 手前に来た壁だけを消す`, around.map((r) => r.looks));
  return around;
}

// 建物に入ると床・壁・家具を作り、出ると片付ける。案内所・酒場・工房に入り、工房は 10 回出入りする。
// 工房は、手元の D1 にギルドがあれば、区画の番号がいちばん小さいもの。なければ見本（guilds.example.json）を入れ、終わったら消す。
async function rooms(port: number): Promise<void> {
  const registered = () => localD1("SELECT plot, name, kind, color, members FROM guilds ORDER BY plot")[0] as Guild[];
  const borrowed = registered().length === 0;
  if (borrowed) execFileSync(process.execPath, ["./guilds.ts", "../guilds.example.json"].map((file) => fileURLToPath(new URL(file, import.meta.url))));
  try {
    // 新しい町の工房は、どれも 1 段目。
    const shops = registered().map((guild) => ({ ...guild, stage: 1, progress: 0, built: 0 })), shop = shops[0]!;
    const town = withWorkshops(TOWN, shops);
    const { page, me } = await enter(port, "部屋");
    const doorsOf = (id: MapId) => ({
      door: mapOf(town, OUTDOOR.id).doors.find((d) => d.to.map === id)!,
      exit: mapOf(town, id).doors.find((d) => d.to.map === OUTDOOR.id)!,
    });
    const goIn = async (id: MapId, name: string) => {
      const { door } = doorsOf(id);
      await clickTile(page, me, door.tile);
      check((await standsAt(page, id, door.to.tile)) && (await page.waitFor("window.town3d.room() !== null")), `${name}: 入ると、床・壁・家具が出る`, await where(page));
    };
    const goOut = async (id: MapId, name: string) => {
      const { exit } = doorsOf(id);
      await clickTile(page, me, exit.tile);
      check((await standsAt(page, OUTDOOR.id, exit.to.tile)) && (await page.waitFor("window.town3d.room() === null")), `${name}: 出ると、部屋を片付けて町に戻る`, await where(page));
      await nextFrame(page);
    };
    // 酒場の画面は、上の tavern が撮る。
    const visits: readonly { id: MapId; name: string; file?: string }[] = [
      { id: "harbor-office" as MapId, name: "案内所", file: "office" },
      { id: "tavern" as MapId, name: "酒場" },
      { id: workshopId(shop.plot), name: "工房", file: "workshop" },
    ];
    for (const { id, name, file } of visits) {
      await walkOnMap(page, me, doorsOf(id).door.tile);
      const outside = await memory(page);
      await goIn(id, name);
      await nextFrame(page);
      if (file !== undefined) await shot(page, file);
      const { calls, triangles } = await page.evaluate<{ calls: number; triangles: number }>("window.town3d.info()");
      check(triangles > 5000, `${name}: 描く回数 ${calls}、三角形 ${triangles}、組み立て ${Math.round((await room(page))!.ms)} ms`);
      await seenAllAround(page, name);
      if (id === workshopId(shop.plot)) {
        // 作業場の、店先との仕切りのすぐ左。右から見ると、仕切りが自分の手前に来る。
        const { bench, height } = workshopLayout(shop), beside = { x: bench - 1, y: height - 2 };
        await clickTile(page, me, beside);
        check(await standsAt(page, id, beside), "工房: 作業場の仕切りの横に立つ", await where(page));
        const around = await seenAllAround(page, "工房の仕切りの横");
        check(around.some((r) => r.looks.includes("faded")), "工房: 自分の手前に来た仕切りを透かす", around.map((r) => r.looks));
        await clickTile(page, me, doorsOf(id).door.to.tile);
        await standsAt(page, id, doorsOf(id).door.to.tile);
      }
      await goOut(id, name);
      const after = await memory(page);
      check(after.geometries <= outside.geometries && after.textures <= outside.textures, `${name}: 出ると、部屋の形と絵が GPU に残らない`, { outside, after });
    }
    const id = workshopId(shop.plot), before = await memory(page);
    for (let i = 0; i < 10; i++) {
      await goIn(id, `工房（${i + 1} 回目）`);
      await nextFrame(page);
      await goOut(id, `工房（${i + 1} 回目）`);
    }
    const after = await memory(page);
    check(after.geometries <= before.geometries && after.textures <= before.textures, "工房を 10 回出入りしても、GPU に載せた形と絵の数が増えない", { before, after });
    await page.loading(() => page.send("Page.navigate", { url: "about:blank" }));
  } finally {
    if (borrowed) localD1("DELETE FROM guild_repositories; DELETE FROM guilds");
  }
}

// 屋外の町の建物と小物（client/src/town3d-world/）。何がどこに立っているか・半透明の濃さは、画面が開発中だけ置く window.townWorld から読む。
// 置いた場所・自分が後ろに立った建物の半透明・町を開いたまま建つ工房・扉・描く量を確かめる。工房を建ててから消すので、手元の D1 にギルドがあると、始めずに止まる。
type Standing = { name: string; shape: string; at: [number, number] | null; opacity: number | null };
// 町の建物と小物を、全部置き終えたか（ページの中で評価する式）。
const RAISED = "window.townWorld.lots().length > 0 && window.townWorld.ready() !== null";
async function buildings(port: number): Promise<void> {
  check(!localD1("SELECT plot FROM guilds LIMIT 1")[0]?.length, "手元の D1 のギルドが空");
  const { page, me } = await enter(port, "見物");
  check(await page.waitFor(RAISED, 60000), "町の建物と小物を置き終える", await page.evaluate("window.townWorld.lots()"));
  await shot(page, "dock");

  const TILE_VOXELS = 23, lots = await page.evaluate<Standing[]>("window.townWorld.lots()");
  const wrong = OUTDOOR.lots.filter((lot) => {
    const found = lots.find(({ name }) => name === lot.name);
    return found?.at?.[0] !== (lot.x + lot.width / 2) * TILE_VOXELS || found.at[1] !== (lot.y + lot.height / 2) * TILE_VOXELS || found.shape !== (lot.built ? lot.name : "site");
  });
  check(wrong.length === 0, `${OUTDOOR.lots.length} 個の区画の真ん中に、建物か建設予定地が出ている`, { wrong, lots });
  check(await page.waitFor("window.townWorld.belfry().standing"), "鐘楼が出ている", await page.evaluate("window.townWorld.belfry()"));

  // 見本は 1 画面でおよそ 230 万〜350 万の三角形を描く。スマホで開いたままにするので、その 4 分の 1 より少なく保つ。
  await walkOnMap(page, me, { x: 10, y: 27 });
  await shot(page, "tavern-front");
  const drawn = await page.evaluate<{ calls: number; triangles: number }>("({ calls: window.town3d.info().calls, triangles: window.town3d.info().triangles })");
  check(drawn.calls < 100 && drawn.triangles < 550_000, `酒場の前で描く量: ${drawn.calls} 回、三角形 ${drawn.triangles} 個`, drawn);

  // 酒場の後ろに立つと酒場だけが半透明になり、離れると戻る。
  const opacity = (name: string) => `window.townWorld.lots().find((lot) => lot.name === ${JSON.stringify(name)}).opacity`;
  const programs = () => page.evaluate<number>("window.townWorld.programs()"), before = await programs();
  check((await page.evaluate<number>(opacity("酒場"))) === 1, "酒場の前に立っても、酒場は半透明にならない");
  await walkOnMap(page, me, { x: 10, y: 19 });
  check(await page.waitFor(`${opacity("酒場")} < 0.2`), "酒場の後ろに立つと、酒場が半透明になる", await page.evaluate(opacity("酒場")));
  check((await page.evaluate<number>(opacity("港の案内所"))) === 1, "自分を隠していない建物は、そのまま");
  check((await programs()) === before, "半透明にしても、シェーダーを作り足さない（画面が止まらない）", { before, after: await programs() });
  await shot(page, "tavern-behind");

  // 町を開いたまま工房が建つと、建設予定地が工房に替わり、扉のマスを押すと中に入れる。
  const plot = 4, name = `工房 ${plot}`, lot = OUTDOOR.lots.find((l) => l.name === name)!, door = { x: lot.x + 1, y: lot.y + lot.height - 1 };
  await walkOnMap(page, me, { x: door.x, y: door.y + 1 });
  check(await page.waitFor(`${opacity("酒場")} === 1`), "酒場から離れると、元に戻る", await page.evaluate(opacity("酒場")));
  const { cookies } = await page.send("Network.getCookies", { urls: [url] }) as { cookies: { name: string; value: string }[] };
  const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));
  try {
    execFileSync(process.execPath, [file("./guilds.ts"), file("../guilds.example.json")]);
    // 町は、だれかがつなぐとギルドを読み直し、町にいる全員に知らせる。
    const visitor = await Peer.connect(url.replace(/^http/, "ws"), "確認", freshMemberId(), { town: cookies.find((c) => c.name === DEV_TOWN_COOKIE)!.value });
    await visitor.next("snapshot");
    check(await page.waitFor(`window.townWorld.lots().find((lot) => lot.name === "${name}").shape.includes("shop") && ${RAISED}`, 30000), "町を開いたまま工房が建つと、画面にも建つ", await page.evaluate("window.townWorld.lots()"));
    await nextFrame(page);
    await shot(page, "workshop-front");
    await clickTile(page, me, door);
    check(await page.waitFor(`window.whereAmI()?.map === "${workshopId(plot)}"`, 30000), "工房の扉のマスを押すと、中に入る", await where(page));
    await visitor.close();
  } finally {
    localD1("DELETE FROM guild_repositories; DELETE FROM guilds");
  }
  await page.loading(() => page.send("Page.navigate", { url: "about:blank" }));
}

// 町の表示物（client/src/display3d/display.ts が開発中だけ置く window.display3d）。位置はページの上の CSS px。
type Box = { left: number; right: number; top: number; bottom: number };
type TalkDrawn = {
  memberId: string;
  bubble: (Box & { text: string; elements: number; opacity: number }) | null;
  stem: Box | null;
  stamp: (Box & { stampId: string; hasImage: boolean }) | null;
};
const talks = (page: Page) => page.evaluate<TalkDrawn[]>("window.display3d.talks()");
const talkUntil = (page: Page, id: string, condition: string, timeoutMs?: number) =>
  page.waitFor(`(() => { const t = window.display3d.talks().find((t) => t.memberId === ${JSON.stringify(id)}); return ${condition}; })()`, timeoutMs);
const overlap = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

// 出ている吹き出しとスタンプが、話した人の頭の上にあり、互いに重ならず、画面の横の端に収まっているか。
async function talksAboveHeads(page: Page) {
  await nextFrame(page);
  const { shown, people } = await page.evaluate<{ shown: TalkDrawn[]; people: PersonDrawn[] }>("({ shown: window.display3d.talks(), people: window.town3d.people() })");
  const boxes = shown.flatMap(({ bubble, stamp }) => [bubble, stamp].filter((box) => box !== null));
  const ok = shown.every(({ memberId, bubble, stem, stamp }) => {
    const head = people.find((p) => p.memberId === memberId)?.head;
    if (!head) return false;
    // しっぽの先は吹き出しの 8 px 下。そこから名前の札の上まで、すき間は 2 px か、線でつなぐ。
    const above = bubble === null || (bubble.left < head.x && head.x < bubble.right && Math.abs((stem?.bottom ?? bubble.bottom + 8) - (head.top - 2)) < 1);
    return above && (stamp === null || (Math.abs((stamp.left + stamp.right) / 2 - head.x) < 1 && stamp.bottom < head.top));
  });
  const apart = boxes.every((a, i) => boxes.every((b, j) => i <= j || !overlap(a, b)));
  const inside = boxes.every(({ left, right }) => left >= 0 && right <= 390);
  return { ok: ok && apart && inside, shown, heads: people.map(({ memberId, head }) => ({ memberId, head })) };
}

// 初めて町に来た人は、船で着く。降りるまでは、キーでもクリックでも歩けず、降りたら歩ける。
async function arrivesByShip(page: Page): Promise<string> {
  const me = await open(page, "旅人");
  check(await page.waitFor("window.arrivalOnScreen?.()?.landed === false", 15000), "初めて来た人は、船で着く");
  const key = (type: "keyDown" | "keyUp") => page.send("Input.dispatchKeyEvent", { type, code: "ArrowUp", key: "ArrowUp", windowsVirtualKeyCode: 38 });
  await key("keyDown");
  await page.tap({ x: 195, y: 300 });
  await nextFrame(page);
  // 船は 3 秒ほどで着く。写真は時間がかかるので、確かめてから撮る。
  const { sailing, moored } = await page.evaluate<{ sailing: boolean; moored: boolean }>("({ sailing: window.arrivalOnScreen()?.landed === false, moored: window.townWorld.moored() })");
  check(sailing && page.movesSent === 0, "降りるまでは、キーでもクリックでも歩けない", { sailing, moves: page.movesSent });
  check(!moored, "着く途中は、港に泊まっている船を隠す（船が 2 隻にならない）");
  await shot(page, "ship");
  await key("keyUp");
  check(await page.waitFor("window.arrivalOnScreen() === null && window.display3d.canWalk()", 8000), "船着場に降りる");
  check(await page.evaluate<boolean>("window.townWorld.moored()"), "降りたあとの船は、港に泊まっている");
  await shot(page, "ship-landed");
  // 降りるマスは、サーバーが出発点（TOWN.spawn）の近くから選ぶ。
  const { tile } = (await where(page))!;
  const landed = await plateAboveHead(page, me, tile);
  check(landed.ok && (await centered(page)).ok, "町が決めたマスに降りる", landed);
  await clickTile(page, me, [-1, 1].map((dx) => ({ x: tile.x + dx, y: tile.y })).find(OUTDOOR.walkable)!);
  return me;
}

// ひとこととスタンプ。
async function talking(page: Page, me: string, friends: readonly { peer: Peer; id: string }[]): Promise<void> {
  const [octocat, traveler] = friends as [(typeof friends)[number], (typeof friends)[number]];
  const said = (id: string) => page.next("said", 3000, (m) => m.memberId === id);
  octocat.peer.send({ t: "say", text: "まだ船着場にいます" });
  check((await said(octocat.id)) !== undefined, "画面の外の人のひとことが届く");
  await nextFrame(page);
  check((await talks(page)).length === 0, "画面の外の人の吹き出しは出さない", await talks(page));

  // 自分のまわりの、隣り合うマスに立たせる。
  const ends = await Promise.all([sendTo(octocat.peer, octocat.id, { x: 19, y: 20 }), sendTo(traveler.peer, traveler.id, { x: 20, y: 20 })]);
  await page.waitFor(`window.drawnAt > ${Math.max(...ends.map(walkEndsAt)) + 300}`, 30000);
  const text = "<b>荷</b>を降ろしたら <img src=x> 広場に行きます";
  octocat.peer.send({ t: "say", text });
  const first = await said(octocat.id);
  // 歩いて画面に入ってきたので、前のひとことの吹き出しがまだ出ている。新しい文に替わるまで待つ。
  check(first !== undefined && (await talkUntil(page, octocat.id, "t?.bubble?.text.includes('降ろしたら')")), "ひとことを送ると、吹き出しが出る");
  const bubble = (await talks(page)).find((t) => t.memberId === octocat.id)?.bubble;
  check(bubble?.elements === 0 && bubble.text.replace(/\s/g, "") === text.replace(/\s/g, ""), "< と > を含む文は、そのまま文字で出る", bubble);
  check((await talksAboveHeads(page)).ok, "吹き出しは、話した人の頭の上に出る", await talksAboveHeads(page));

  traveler.peer.send({ t: "say", text: "鐘楼がもう 3 段目まで建っていますね" });
  traveler.peer.send({ t: "stamp", id: "clap" });
  const stamped = await page.next("stamped", 3000, (m) => m.memberId === traveler.id);
  check(stamped !== undefined && (await talkUntil(page, traveler.id, "t?.stamp?.hasImage && t.bubble !== null")), "スタンプが、絵で出る");
  await page.evaluate(`(() => { document.getElementById("say").value = "ここが広場ですね"; document.getElementById("talk").requestSubmit(); })()`);
  check(await talkUntil(page, me, "t?.bubble?.text === 'ここが広場ですね'"), "自分のひとことも出る");
  const beside = await talksAboveHeads(page);
  check(beside.ok && beside.shown.length === 3, "並んで話しても、吹き出しとスタンプは重ならない", beside);
  await shot(page, "talk");
  for (const degrees of [45, 90]) {
    await page.click("#turn-right");
    const turned = (await settled(page)) && (await talksAboveHeads(page));
    check(turned && turned.ok, `${degrees} 度回しても、吹き出しは頭の上についていき、重ならない`, turned);
  }

  // 消える時刻は、送られた時刻から数える。1 フレームに時間のかかる機械があるので、消えたのは遅れ 1.5 秒までを認める。
  const gone = async (id: string, part: "bubble" | "stamp", at: number, shownMs: number) => {
    const early = await page.evaluate<{ now: number; there: boolean }>(`({ now: window.drawnAt, there: window.display3d.talks().some((t) => t.memberId === ${JSON.stringify(id)} && t.${part} !== null) })`);
    await talkUntil(page, id, `t?.${part} == null`, shownMs + 3000);
    const late = await page.evaluate<number>("window.drawnAt") - at;
    return { ok: early.there && early.now - at < shownMs && late >= shownMs && late < shownMs + 1500, early: early.now - at, late };
  };
  const stampGone = await gone(traveler.id, "stamp", stamped.at, STAMP_SHOWN_MS);
  check(stampGone.ok, `スタンプは ${STAMP_SHOWN_MS / 1000} 秒で消える`, stampGone);
  const bubbleGone = await gone(octocat.id, "bubble", first.at, SAY_SHOWN_MS);
  check(bubbleGone.ok, `吹き出しは ${SAY_SHOWN_MS / 1000} 秒で消える`, bubbleGone);
  for (let i = 0; i < 2; i++) await page.click("#turn-left");
  await settled(page);
  check(await page.waitFor("window.display3d.talks().length === 0 && document.querySelectorAll('.talks > *').length === 0", 12000), "消えた吹き出しとスタンプは、ページに残さない");

  // スピーカーの設定を開いたままパレットを開くと、回すボタンは隠れたままで、小さい地図だけが上へ動く。
  await page.click("#speaker-choose");
  await page.waitFor('!document.getElementById("speaker-panel").hidden');
  await page.evaluate(`(() => { document.getElementById("say").value = "地図をよけます"; document.getElementById("talk").requestSubmit(); })()`);
  await talkUntil(page, me, "t?.bubble?.text === '地図をよけます'");
  await page.click("#stamp-button");
  await page.waitFor('!document.getElementById("palette").hidden');
  const map = '({ top: document.getElementById("minimap").getBoundingClientRect().top - document.getElementById("game").getBoundingClientRect().top, avoided: window.display3d.avoided().map((box) => box.top) })';
  check(await page.waitFor(`(({ top, avoided }) => avoided.some((y) => Math.abs(y - top) < 1))(${map})`), "パレットを開いて小さい地図が動くと、吹き出しは動いたあとの地図をよける", await page.evaluate(map));
  await page.click("#stamp-button");
  await page.waitFor('document.getElementById("palette").hidden');
}

// サーバーから知らせが届いたことにする。people と同じく、window.townSocket は open の前に覚えさせておく。
const receive = (page: Page, message: object) =>
  page.evaluate(`void window.townSocket.dispatchEvent(new MessageEvent("message", { data: ${JSON.stringify(JSON.stringify(message))} }))`);

type NewsDrawn = { rows: string[]; top: number; visible: number; scroll: { offset: number; max: number } };
const newsDrawn = (page: Page) => page.evaluate<NewsDrawn>("window.display3d.news()");

// 活動が届くと、掲示板に速報が載り、鐘楼の札が変わる。段が上がると、画面の上にも速報を出し、段のところが光る。
async function plazaNews(page: Page): Promise<void> {
  check((await newsDrawn(page)).rows.join() === "速報はまだありません", "速報がないときの掲示板", await newsDrawn(page));
  const grew = (id: number, text: string, stage: number, progress: number, headline = false) =>
    receive(page, { t: "grew", workshops: [], facility: { stage, progress }, news: { id, at: Date.now(), text }, headline });
  for (let i = 1; i <= 4; i++) await grew(i, `octocat が hello-world に ${i} 回目の push をして、鐘楼が育った`, 2, i + 5);
  await nextFrame(page);
  // 0 段から 2 段に上がったので、光る。消えるのを待つ。
  await page.waitFor("window.display3d.facility()?.lit === false");
  const facility = () => page.evaluate<{ label: string; bar: number; lit: boolean } | null>("window.display3d.facility()");
  const growing = await facility();
  check(growing?.label === "鐘楼 2/5" && growing.bar === 0.9 && !growing.lit, "鐘楼の札に、名前・段・進み具合が出る", growing);
  check(await page.evaluate<boolean>('!document.getElementById("toast").textContent.includes("octocat")'), "段が上がらない活動は、画面の上には出さない");
  await grew(5, "octocat がマージして、鐘楼が 1 段建った（3/5）", 3, 0, true);
  check(await page.waitFor("window.display3d.facility()?.lit"), "段が上がると、段のところが光る");
  const built = await facility();
  check(built?.label === "鐘楼 3/5" && built.bar === 0, "段が上がると、札も変わる", built);
  check(await page.waitFor('(() => { const t = document.getElementById("toast"); return t.textContent.includes("鐘楼が 1 段建った（3/5）") && getComputedStyle(t).opacity > 0.9; })()'), "段が上がると、画面の上に速報を出す");
  check(await page.waitFor("window.display3d.facility()?.lit === false"), "光は消える");

  const before = await newsDrawn(page);
  check(/^\d+:\d\d octocat が/.test(before.rows[0]!) && before.rows.join("").includes("（3/5）") && before.top === 0 && before.scroll.max > 0, "掲示板は、新しい速報を時刻付きで上に出す", before);
  await shot(page, "news");
  const corners = await page.evaluate<Point[]>("window.display3d.board()");
  const middle = { x: corners.reduce((sum, { x }) => sum + x, 0) / 4, y: corners.reduce((sum, { y }) => sum + y, 0) / 4 };
  const moves = page.movesSent;
  await page.wheel(middle, 30);
  check(await page.waitFor("window.display3d.news().top > 0"), "掲示板の上でホイールを回すと、古い速報へ送れる", await newsDrawn(page));
  await page.wheel(middle, -500);
  check(await page.waitFor("window.display3d.news().top === 0"), "逆に回すと、新しい速報へ戻る", await newsDrawn(page));
  await page.drag(middle, { x: middle.x, y: middle.y - 200 });
  const read = await newsDrawn(page);
  check(read.top === read.rows.length - read.visible && page.movesSent === moves, "上へなぞると、いちばん古い速報まで送れる。その間は歩かない", { read, moves: page.movesSent - moves });
  await page.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await page.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [middle] });
  for (const dy of [10, 40, 200]) await page.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: middle.x, y: middle.y + dy }] });
  const back = await page.waitFor("window.display3d.news().top === 0");
  const stick = await page.evaluate<boolean>('document.querySelector("#stick").offsetWidth > 0');
  await page.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  check(back && !stick && page.movesSent === moves, "指でなぞっても送れて、ジョイスティックは出ない", { stick, news: await newsDrawn(page) });
}

// 右下の小さい地図は、カメラを回しても回らない。
async function mapStaysNorthUp(page: Page): Promise<void> {
  const map = () => page.evaluate<string>(`(() => {
    const dot = document.querySelector("#chart .you"), chart = document.querySelector("#chart"), { left, top, width } = dot.getBoundingClientRect(), box = chart.getBoundingClientRect();
    return JSON.stringify([left - box.left, top - box.top, width, box.left, box.top, getComputedStyle(chart).transform, getComputedStyle(chart).rotate]);
  })()`);
  const before = await map();
  for (let i = 0; i < 2; i++) await page.click("#turn-right");
  check((await settled(page)) && (await map()) === before, "カメラを回しても、右下の地図は北が上のまま", { before, after: await map() });
  for (let i = 0; i < 2; i++) await page.click("#turn-left");
  await settled(page);
}

// 扉をくぐると、暗いところから明るくなる。続けてくぐっても、暗いまま残らない。違うマップの人の吹き出しは出ない。
async function doorsFade(page: Page, me: string, friend: { peer: Peer; id: string }): Promise<void> {
  const door = OUTDOOR.doors.find((d) => d.to.map === "tavern")!;
  const exit = mapOf(TOWN, door.to.map).doors.find((d) => d.to.map === OUTDOOR.id)!;
  await walkOnMap(page, me, door.tile);
  const inside = walkEndsAt(await sendTo(friend.peer, friend.id, door.tile));
  await page.waitFor(`window.drawnAt > ${inside + 100}`, 30000);
  friend.peer.send({ t: "say", text: "酒場の中にいます" });
  check((await page.next("said", 3000, (m) => m.memberId === friend.id)) !== undefined, "酒場の中の人のひとことが届く");
  await nextFrame(page);
  check((await talks(page)).length === 0, "違うマップの人の吹き出しは出さない", await talks(page));

  // 幕の動きが始まるたびに、始まりの濃さを覚えておく。描くたびに読むと、1 フレームが 0.3 秒より長い機械で見落とす。
  await page.evaluate(`(() => {
    const curtain = document.querySelector(".door-fade"), animate = curtain.animate.bind(curtain);
    window.curtains = [];
    curtain.animate = (...args) => {
      const playing = animate(...args);
      window.curtains.push(Number(getComputedStyle(curtain).opacity));
      return playing;
    };
  })()`);
  const curtains = () => page.evaluate<number[]>("window.curtains");
  const pass = async (into: boolean) => {
    // 前にくぐった扉の向こうを、カメラが映してから押す。
    await nextFrame(page);
    await clickTile(page, me, into ? door.tile : exit.tile);
    const passed = await (into ? standsAt(page, "tavern", door.to.tile) : standsAt(page, OUTDOOR.id, exit.to.tile));
    await nextFrame(page);
    return passed;
  };
  const bright = 'getComputedStyle(document.querySelector(".door-fade")).opacity === "0" && document.querySelector(".door-fade").getAnimations().length === 0';
  for (let i = 0; i < 5; i++) {
    const passed = await pass(i % 2 === 0);
    const dark = await curtains();
    check(passed && dark.length === i + 1 && dark[i]! > 0.9, `${i + 1} 回目の扉をくぐると、暗いところから始まる`, { passed, dark });
    if (i === 0) check(await talkUntil(page, friend.id, "t?.bubble?.text === '酒場の中にいます'"), "酒場に入ると、中の人の吹き出しが出る", await talks(page));
  }
  check(await page.waitFor(bright, 1000), "続けて 5 回くぐっても、暗いまま残らない");
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  const calm = await pass(false);
  check(calm && (await curtains()).length === 5, "動きを減らす設定の端末では、明暗を付けない", { calm, dark: await curtains() });
  await page.send("Emulation.setEmulatedMedia", { features: [] });
}

// 町の表示物: 船で着くところ・吹き出しとスタンプ・広場の掲示板・鐘楼の札・右下の地図・扉の明暗。
async function displays(port: number): Promise<void> {
  const page = await Page.open(port, "about:blank");
  await page.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.WebSocket = class extends WebSocket { constructor(...args) { super(...args); if (new URL(this.url).pathname === "/ws") window.townSocket = this; } }`,
  });
  const me = await arrivesByShip(page);
  const { cookies } = (await page.send("Network.getCookies", { urls: [url] })) as { cookies: { name: string; value: string }[] };
  const town = cookies.find((cookie) => cookie.name === DEV_TOWN_COOKIE)?.value;
  check(town !== undefined, "画面と同じ町を選ぶ");
  await walkOnMap(page, me, { x: 20, y: 21 });
  const friends = await Promise.all(["octocat", "旅人 1"].map(async (name) => {
    const id = freshMemberId();
    const peer = await Peer.connect(ws, name, id, { town });
    await peer.next("snapshot");
    return { peer, id };
  }));
  await talking(page, me, friends);
  await plazaNews(page);
  await mapStaysNorthUp(page);
  await doorsFade(page, me, friends[0]!);
  for (const { peer } of friends) await peer.close();
  await page.loading(() => page.send("Page.navigate", { url: "about:blank" }));
}

// 掲示板の文字の面の 4 つの角（左上・右上・左下・右下）。
type Corners = readonly [Point, Point, Point, Point];
const boardCorners = (page: Page) => page.evaluate<Corners>("window.display3d.board()");
const boardMiddle = async (page: Page): Promise<Point> => {
  const [a, b, c, d] = await boardCorners(page);
  return { x: (a.x + b.x + c.x + d.x) / 4, y: (a.y + b.y + c.y + d.y) / 4 };
};
// 寄っている間に画面に出ているもの。chrome は、隠すもの（回すボタン・小さい地図・人・名前の札と吹き出し）が見えているか。
const closeUpNow = (page: Page) => page.evaluate<{ reading: boolean; still: boolean; back: boolean; focus: string; chrome: boolean[] }>(`(() => {
  const shown = (id) => { const e = document.getElementById(id); return e.offsetWidth > 0 && getComputedStyle(e).visibility !== "hidden"; };
  const { reading, still, people } = window.display3d.closeUp();
  return { reading, still, back: shown("board-back"), focus: document.activeElement.id, chrome: [shown("turn"), shown("minimap"), people, ...[".nameplates", ".talks"].map((s) => getComputedStyle(document.querySelector(s)).opacity !== "0")] };
})()`);
// 寄り終えるまで待つ。名前の札と吹き出しは、0.15 秒で消える。
const zoomed = (page: Page) => page.waitFor('window.display3d.closeUp().still && getComputedStyle(document.querySelector(".nameplates")).opacity === "0"', 10000);

// 寄った掲示板の面が、正面から見た長方形で、上と下の欄の間の真ん中に、画面いっぱいに収まっているか。
async function boardFills(page: Page) {
  const corners = await boardCorners(page), [a, b, c, d] = corners;
  const bars = await page.evaluate<{ top: number; bottom: number; width: number; back: { right: number; top: number } }>(`(() => {
    const r = (id) => document.getElementById(id).getBoundingClientRect(), back = r("board-back");
    return { top: Math.max(r("status").bottom, r("menu-button").bottom, r("online").bottom), bottom: r("talk").top, width: innerWidth, back: { right: back.right, top: back.top } };
  })()`);
  const near = (x: number, y: number, by = 0.5) => Math.abs(x - y) < by, width = b.x - a.x;
  const square = near(a.y, b.y) && near(c.y, d.y) && near(a.x, c.x) && near(b.x, d.x);
  const middle = near((a.x + b.x) / 2, bars.width / 2) && near((a.y + c.y) / 2, (bars.top + bars.bottom) / 2, 1);
  const inside = a.x >= 0 && b.x <= bars.width && a.y >= bars.top && c.y <= bars.bottom && (a.x >= bars.back.right || c.y <= bars.back.top);
  return { ok: square && middle && inside, width, corners, bars };
}

// 広場の掲示板を押すと、カメラが正面へ寄って大きく読める。「戻る」・板の外・Esc で、押す前の見え方に戻る。
async function boardCloseUp(port: number): Promise<void> {
  const page = await Page.open(port, "about:blank");
  await page.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.WebSocket = class extends WebSocket { constructor(...args) { super(...args); if (new URL(this.url).pathname === "/ws") window.townSocket = this; } }`,
  });
  const me = await open(page, "速報を読む人");
  check(await canWalk(page), "速報を読む人: 3D の町を描き始める");
  await page.waitFor(RAISED, 60000);
  await walkOnMap(page, me, { x: 20, y: 21 });
  const grew = (id: number, text: string) => receive(page, { t: "grew", workshops: [], facility: { stage: 2, progress: 1 }, news: { id, at: Date.now(), text }, headline: false });
  for (let i = 1; i <= 9; i++) await grew(i, i % 3 === 0 ? `octocat が ${i} つ目の PR をマージして、工房「道具屋」が 2 段目になった` : `octocat が hello-world に ${i} 回目の push をした`);
  await nextFrame(page);
  await page.evaluate(`document.getElementById("say").value = "寄る前のひとこと"; document.getElementById("talk").requestSubmit()`);
  await talkUntil(page, me, "t?.bubble?.text === '寄る前のひとこと'");
  await shot(page, "board-before");

  const middle = await boardMiddle(page), was = await boardCorners(page), far = await newsDrawn(page), moves = page.movesSent;
  const programs = () => page.evaluate<number>("window.townWorld.programs()"), shaders = await programs();
  await page.drag(middle, { x: middle.x, y: middle.y - 30 });
  await nextFrame(page);
  const dragged = await newsDrawn(page);
  check(!(await closeUpNow(page)).reading && dragged.top > 0, "遠くの掲示板は、なぞると送れて、離しても寄らない", dragged);
  await page.wheel(middle, -500);
  await page.waitFor("window.display3d.news().top === 0");

  // 押す前にフォーカスがあったところへ、戻ったときに返す。寄る途中のフレームも数える。
  await page.evaluate(`(() => {
    document.getElementById("menu-button").focus();
    window.approaching = 0;
    let drawn = 0;
    const count = () => {
      const { reading, still } = window.display3d.closeUp();
      if (reading && !still && window.drawnAt !== drawn) window.approaching += 1;
      drawn = window.drawnAt;
      requestAnimationFrame(count);
    };
    requestAnimationFrame(count);
  })()`);
  await page.tap(middle);
  check(await zoomed(page), "掲示板を押すと、正面へ寄る", await closeUpNow(page));
  const smooth = await page.evaluate<number>("window.approaching");
  check(smooth >= 4, `途中のフレームを描いて、なめらかに寄る（${smooth} フレーム）`);
  const fills = await boardFills(page);
  check(fills.ok && fills.width > 370, "寄ると、板が正面を向いて、画面の幅いっぱいになる", fills);
  const close = await closeUpNow(page);
  check(close.back && close.focus === "board-back" && close.chrome.every((shown) => !shown), "寄っている間は、人・名前の札・吹き出し・回すボタン・小さい地図を隠し、「戻る」にフォーカスを移す", close);
  const near = await newsDrawn(page);
  check(near.visible === 8 && near.top === 0 && near.rows.length < far.rows.length, "小さい字に書き直して、8 行を出す", near);
  check((await programs()) === shaders, "寄るときに、新しいシェーダーを作らない", { before: shaders, after: await programs() });
  await shot(page, "board-close");

  await staysWhileReading(page);
  check(page.movesSent === moves, "寄っている間は、押しても・キーでも・指でなぞっても歩かない", { moves: page.movesSent - moves });

  // 閉じ方のどれでも、押す前と同じ見え方に戻る。
  const back = async (how: string, focus: string) => {
    await page.waitFor("window.display3d.closeUp().people && !window.display3d.closeUp().reading", 10000);
    const same = await page.waitFor(`window.display3d.board().every((p, i) => Math.hypot(p.x - ${JSON.stringify(was)}[i].x, p.y - ${JSON.stringify(was)}[i].y) < 1) && getComputedStyle(document.querySelector(".nameplates")).opacity === "1"`, 10000);
    const now = await closeUpNow(page), view = await centered(page);
    check(same && view.ok && !now.back && now.focus === focus && now.chrome.every((shown) => shown), `${how}と、押す前の見え方に戻る`, { now, view, corners: await boardCorners(page) });
  };
  await page.click("#board-back");
  await back("「戻る」を押す", "menu-button");
  await shot(page, "board-after");
  await page.evaluate("document.activeElement.blur()");
  await page.tap(middle);
  await zoomed(page);
  await page.tap({ x: 195, y: (await boardFills(page)).bars.top + 40 });
  await back("板の外を押す", "");
  await page.tap(middle);
  await zoomed(page);
  await pressKey(page, "Escape", 27);
  await back("Esc を押す", "");

  // 指で押しても、指を離したあとにブラウザが送る mousedown で、「戻る」からフォーカスが外れない。
  await page.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await page.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [middle] });
  await page.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  check((await zoomed(page)) && (await closeUpNow(page)).focus === "board-back", "指で押しても寄り、「戻る」にフォーカスが残る", await closeUpNow(page));
  await page.send("Emulation.setTouchEmulationEnabled", { enabled: false });

  await page.resize({ width: 844, height: 390, deviceScaleFactor: 3, mobile: true });
  check(await fillsAgain(page), "寄っている間に画面を横にしても、板が欄の間に収まる", await boardFills(page));
  await page.resize({ width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
  check((await fillsAgain(page)) && (await boardFills(page)).width > 370, "縦に戻すと、また幅いっぱいになる", await boardFills(page));
  await page.evaluate("window.dropSocket()");
  check((await page.next("snapshot", 15000)) !== undefined && (await page.waitFor("window.display3d.news() !== null")), "寄っている間に、つなぎ直す");
  await nextFrame(page);
  check((await closeUpNow(page)).still && (await boardFills(page)).ok, "つなぎ直しても、寄ったまま読める", await closeUpNow(page));
  await page.click("#board-back");
  await back("画面の大きさを変えて、つなぎ直したあとに「戻る」を押す", "");

  // 動きを減らす設定の端末では、途中を見せない。押してから次のフレームまでの間だけ、寄り終えていない。
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await page.evaluate("window.approaching = 0");
  await page.tap(middle);
  const jumped = (await zoomed(page)) && (await page.evaluate<number>("window.approaching"));
  check(jumped !== false && jumped <= 1, "動きを減らす設定の端末では、すぐ切り替える", { frames: jumped });
  await page.click("#board-back");
  await back("動きを減らす設定で「戻る」を押す", "");
  await page.send("Emulation.setEmulatedMedia", { features: [] });
  check(page.movesSent === moves, "どの戻り方でも、押したところへ歩き出さない", { moves: page.movesSent - moves });

  await throughDoorWhileReading(page, me);
  await page.loading(() => page.send("Page.navigate", { url: "about:blank" }));
}

const pressKey = async (page: Page, key: string, windowsVirtualKeyCode: number, heldMs = 0) => {
  await page.send("Input.dispatchKeyEvent", { type: "keyDown", code: key, key, windowsVirtualKeyCode });
  await sleep(heldMs);
  await page.send("Input.dispatchKeyEvent", { type: "keyUp", code: key, key, windowsVirtualKeyCode });
};
// 画面の大きさを変えたあと、測り直したフレームで、板が収まるまで待つ。
async function fillsAgain(page: Page): Promise<boolean> {
  for (let i = 0; i < 20; i++) {
    await nextFrame(page);
    if ((await boardFills(page)).ok) return true;
  }
  return false;
}

// 寄っている間の、読み方。なぞる・ホイール・新しい速報が届いたとき。
async function staysWhileReading(page: Page): Promise<void> {
  const grew = (id: number, text: string) => receive(page, { t: "grew", workshops: [], facility: { stage: 2, progress: 1 }, news: { id, at: Date.now(), text }, headline: false });
  const middle = await boardMiddle(page), row = ({ rows, top }: NewsDrawn) => rows[top];
  await grew(10, "octocat が 10 回目の push をした");
  await nextFrame(page);
  const top = await newsDrawn(page);
  check(top.top === 0 && top.rows[0]!.includes("10 回目"), "いちばん上を読んでいる間に速報が届くと、新しい速報を出す", top);
  await page.drag(middle, { x: middle.x, y: middle.y - 70 });
  const read = await newsDrawn(page);
  check(read.top >= 2 && read.top <= 4, "寄っている間も、上へなぞった分だけ、古い速報へ送れる", read);
  await grew(11, "octocat が 11 回目の push をした");
  await nextFrame(page);
  const kept = await newsDrawn(page);
  check(kept.top > read.top && row(kept) === row(read), "下を読んでいる間に速報が届いても、行は動かない", { read, kept });
  await page.wheel(middle, 500);
  check(await page.waitFor("(({ top, rows, visible }) => top === rows.length - visible)(window.display3d.news())"), "ホイールでも、いちばん古い速報まで送れる", await newsDrawn(page));
  await page.wheel(middle, -1000);
  check(await page.waitFor("window.display3d.news().top === 0"), "逆に回すと、新しい速報へ戻る", await newsDrawn(page));

  // 板の上・板の外をなぞっても、キーを押しても、歩かず、寄ったまま。
  await page.tap(middle);
  await pressKey(page, "ArrowRight", 39, 300);
  await page.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const outside = { x: 195, y: 640 };
  await page.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [outside] });
  for (const dx of [10, 30, 60]) await page.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ ...outside, x: outside.x + dx }] });
  await sleep(300);
  const stick = await page.evaluate<boolean>('document.querySelector("#stick").offsetWidth > 0');
  await page.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await nextFrame(page);
  check(!stick && (await closeUpNow(page)).still, "板を押しても、板の外をなぞっても、寄ったままで、ジョイスティックは出ない", { stick, now: await closeUpNow(page) });
}

// 歩いている途中で掲示板を押すと、歩きながら寄る。そのまま扉をくぐったら、寄るのをやめて、部屋の中の自分を映す。
// 扉のマスと掲示板が両方映るように、PC の大きさの画面で確かめる。
async function throughDoorWhileReading(page: Page, me: string): Promise<void> {
  const door = OUTDOOR.doors.find((d) => d.to.map === "tavern")!;
  await page.resize({ width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await nextFrame(page);
  await becomesCentered(page);
  await clickTile(page, me, door.tile);
  await page.tap(await boardMiddle(page));
  check((await zoomed(page)) && (await boardFills(page)).ok, "扉へ歩いている途中でも、掲示板を押すと寄る", await boardFills(page));
  const inside = await standsAt(page, "tavern", door.to.tile);
  await nextFrame(page);
  check(inside && (await becomesCentered(page)), "寄ったまま扉をくぐると、部屋の中の自分が真ん中に映る", { at: await where(page), view: await centered(page) });
  const now = await closeUpNow(page);
  check(!now.reading && !now.back && now.chrome[2] === true, "部屋の中では、寄るのをやめている", now);
}

await withChrome("check-town3d-nogl", withoutWebGL);
await withChrome("check-town3d", async (port) => {
  await fingers(port);
  await people(port);
  await buildings(port);
  await displays(port);
  await boardCloseUp(port);
  const { page, me } = await enter(port, "旅人");
  // 町を組み立てている間は、込んだ機械と同じくフレームが遅い。置き終えてから確かめる。
  await page.waitFor(RAISED, 60000);
  await barsMeasuredOnChange(page);
  await paletteHidesTurn(page);
  await audioPanelHidesTurn(page);
  await fogBeyondFeet(page);
  await keyboardTurns(page);
  await turnWhileHeld(page, me);
  await plaza(page, me);
  await tavern(page, me);
  // 屋外の町を描き続けるタブを残すと、込んだ機械では、次のタブが動けない。
  await page.loading(() => page.send("Page.navigate", { url: "about:blank" }));
  await rooms(port);
}, WEBGL_FLAGS);
console.log("すべて ok");
process.exit(0);
