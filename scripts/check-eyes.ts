import { mkdirSync } from "node:fs";
import type { Guild, MapId, Tile } from "@nutmeg/shared";
import { deskCount, mapOf, withBuildings, workshopId } from "../shared/src/town-map.ts";
import { findPath } from "../client/src/path.ts";
import { walkEndsAt } from "../shared/src/motion.ts";
import { Page, type Point, is3D, selectTown, townAt, withTownChrome } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { addMembers, localD1, removeMembers, sqlText } from "./local-d1.ts";
import { Peer, check, sleep } from "./peer.ts";
import { OUTDOOR, TOWN } from "./town.ts";
import { fakeEvent, postWebhook } from "./webhook.ts";

// 3D の町で、自分の目線（client/src/eyes3d/）に切り替えて、歩く・見回す・掲示板に寄る・建物と見晴らし台に入る・話すことができるか。描く量と、GPU の物の数も見る。

selectTown();
if (!is3D) throw new Error("check:eyes は 3D の町だけを見る");
const url = process.env.EYES_URL ?? "http://localhost:5173";
const worker = process.env.GROW_WORKER_URL ?? "http://127.0.0.1:8787";
const shots = process.env.EYES_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

const town = freshTown(), me = freshMemberId();
const session = signedSession({ memberId: me, login: "octocat", name: "旅人" });
// 鐘楼を建てる人と、あとから船で着く人。
const builder = { id: freshMemberId(), login: "test-eyes-builder", name: "大工" }, sailor = { id: freshMemberId(), login: "test-eyes-sailor", name: "船乗り" };
const DAY = "2026-06-21T12:00", NIGHT = "2026-12-21T22:00";
const TALL = { width: 390, height: 844, calls: 100, triangles: 750_000 }, WIDE = { width: 844, height: 390, calls: 120, triangles: 1_100_000 };
const TURN = Math.PI / 4, PLAZA = { x: 30, y: 27 }, EYE = 24;
// 描く量と見え方を見る場所。
const PLACES: readonly { readonly name: string; readonly tile: Tile }[] = [
  { name: "plaza", tile: PLAZA },
  { name: "port", tile: { x: 28, y: 43 } },
  { name: "tavern", tile: { x: 10, y: 27 } },
  { name: "library", tile: { x: 36, y: 23 } },
];

type Eyes = { on: boolean; share: number; waiting: boolean; pitch: number; at: [number, number, number]; near: number };
type Drawn = { calls: number; triangles: number };
type Where = { map: string; tile: Tile } | null;

// 入口で縦画面のカメラを 8 方向に向け、さらに奥を見上げたときも含めた Three.js の描画数と三角形の最大値。
// 工房の見本は PJ が 12 人、TM が 7 人。どちらも 1 段目。
const measured = {
  "harbor-office": [14, 19516], tavern: [14, 87204], arena: [33, 197896], library: [16, 83694],
  market: [21, 42172], PJ: [12, 38896], TM: [13, 24582], belfry: [12, 47606],
} as const;

// 計測した机の数を超えない工房を選ぶ。足りない種類だけ空き区画に建てる。
const added: number[] = [];
const kinds = ["PJ", "TM"] as const;
function prepareWorkshops() {
  const guilds = localD1("SELECT plot, kind, members FROM guilds")[0] as Pick<Guild, "plot" | "kind" | "members">[];
  for (const kind of kinds) {
    const members = kind === "PJ" ? 12 : 7;
    if (guilds.some(g => g.kind === kind && deskCount(g.members) <= deskCount(members))) continue;
    const plot = [4, 8, 6, 1, 2, 3, 5, 7, 9].find(p => !guilds.some(g => g.plot === p));
    if (!plot) throw new Error(kind + " の工房を建てる空き区画がない");
    localD1(`INSERT INTO guilds(plot,name,kind,color,members) VALUES(${plot},${sqlText(town)},'${kind}','#c25547',${members})`);
    added.push(plot);
    guilds.push({ plot, kind, members });
  }
}

// 画面を開く前に、広場まで歩かせておく。
async function ahead() {
  const peer = await Peer.connect(worker.replace(/^http/, "ws"), "旅人", me, { town });
  try {
    const snapshot = await peer.next("snapshot"), from = snapshot.members.find(m => m.memberId === me)!.motion.path[0]!;
    const outside = mapOf(withBuildings(TOWN, snapshot.facility.stage, snapshot.workshops), OUTDOOR.id);
    const path = findPath(outside, from, PLAZA);
    check(path !== null, "船着場から広場まで道がある");
    peer.send({ t: "move", map: OUTDOOR.id, path });
    const { motion } = await peer.next("moved", m => m.memberId === me);
    await sleep(walkEndsAt(motion) - peer.serverNow() + 200);
    return kinds.map(kind => {
      const shop = snapshot.workshops.filter(g => g.kind === kind).sort((a, b) => a.members - b.members)[0]!;
      const id = workshopId(shop.plot), { tile } = outside.doors.find(d => d.to.map === id)!;
      return [id, { x: tile.x, y: tile.y + 1 }, kind] as const;
    });
  } finally {
    await peer.close();
  }
}

async function screen(port: number, shops: Awaited<ReturnType<typeof ahead>>): Promise<void> {
  const page = await Page.open(port);
  for (const [name, value] of [[SESSION_COOKIE, session], [DEV_TOWN_COOKIE, town]] as const)
    await page.send("Network.setCookie", { name, value, url, httpOnly: true, sameSite: "Lax" });
  // 指の端末として開く。案内は、指で操作する端末にだけ出る。
  await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
  await page.loading(() => page.send("Page.navigate", { url: townAt(url, DAY) }));
  await page.townReady();

  const eyes = () => page.evaluate<Eyes>("town3d.eyes()");
  const yaw = () => page.evaluate<number>("town3d.yaw()");
  const where = () => page.evaluate<Where>("(w => w && { map: w.map, tile: w.tile })(whereAmI())");
  const shown = (selector: string) => page.evaluate<boolean>(`(e => !!e && e.offsetWidth > 0)(document.querySelector(${JSON.stringify(selector)}))`);
  const drawn = () => page.evaluate<Drawn>("(({ calls, triangles }) => ({ calls, triangles }))(town3d.info())");
  const memory = () => page.evaluate<{ geometries: number; textures: number }>("town3d.memory()");
  const photo = async (name: string, { width, height } = TALL) => { if (shots) await page.screenshot(`${shots}/eyes-${name}.png`, width, height); };
  const size = (to: typeof TALL) => page.resize({ width: to.width, height: to.height, deviceScaleFactor: 3, mobile: true });
  const fingers = (type: string, ...points: readonly (readonly [id: number, x: number, y: number])[]) =>
    page.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([id, x, y]) => ({ id, x, y })) });
  const key = async (code: string, ms: number) => {
    await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: code, code });
    await sleep(ms);
    await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: code, code });
  };
  // W を、map に着くまで押し続けて、扉をくぐる。決まった秒だけ押すと、遅いときに扉の手前で止まる。
  const through = async (map: string, label: string) => {
    await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "KeyW", code: "KeyW" });
    const there = await page.waitFor(`whereAmI()?.map === "${map}"`, 20_000);
    await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "KeyW", code: "KeyW" });
    check(there, label, await where());
    if (map !== "belfry-top") check(await page.waitFor("town3d.settled()", 20_000), `${map} を描き終える`);
  };
  const moved = (timeoutMs = 3000) => page.next("moved", timeoutMs, m => m.memberId === me);
  const forget = async () => { while (await moved(50)); };
  // 歩き終えて、そのあとのフレームを描くまで待つ。自分は映らないので、atTile は使えない。
  // 1 マス歩くのに 250 ms ほどかかり、マスだけでは歩いている途中と見分けられないので、カメラの場所も比べる。
  const stopped = async () => {
    let last = "";
    for (let i = 0; i < 200; i++) {
      await sleep(250);
      const now = await where(), at = JSON.stringify([now, (await eyes()).at]);
      if (now !== null && at === last && await page.evaluate<boolean>("town3d.settled()")) return now;
      last = at;
    }
    throw new Error("歩き終わらない");
  };
  // 目線への切り替えを押す。指で使う画面では、メニューの中にある。
  const press = async () => {
    if (await shown("#eyes")) return page.click("#eyes");
    await page.click("#menu-button");
    await page.evaluate('document.querySelector("#eyes-menu").scrollIntoView()');
    await page.click("#eyes-menu");
  };
  const above = async () => {
    if ((await eyes()).on) await press();
    check(await page.waitFor("town3d.eyes().share === 0 && town3d.yaw() === town3d.turns() * Math.PI / 4", 15_000), "上からの見え方に戻る");
  };
  const look = async () => {
    await press();
    check(await page.waitFor("town3d.eyes().share === 1", 15_000), "自分の目線になる", await eyes());
  };
  // 部屋の中で見え方を切り替え、その間の毎フレームの、カメラの高さと天井の出し入れを見る。天井がカメラの下に出ると、部屋がふたで隠れる。
  const switchInside = async (name: string, to: "look" | "above") => {
    await page.evaluate<boolean>(`(() => {
      const seen = window.switching = [];
      const watch = () => {
        if (window.switching !== seen) return;
        const { at, share } = town3d.eyes(), { lid } = town3d.room();
        seen.push([at[1], lid.shown, share]);
        requestAnimationFrame(watch);
      };
      watch();
      return true;
    })()`);
    await press();
    // 途中のコマ。
    if (shots) for (let i = 0; i < 4; i++) await photo(`${name}-${to}-${i}`);
    check(await page.waitFor(`town3d.eyes().share === ${to === "look" ? 1 : 0}`, 15_000), to === "look" ? "部屋の中で、自分の目線になる" : "部屋の中で、上からの見え方に戻る");
    const { seen, height } = await page.evaluate<{ seen: [y: number, lid: boolean, share: number][]; height: number }>(`(() => {
      const seen = window.switching;
      window.switching = undefined;
      return { seen, height: town3d.room().lid.height };
    })()`);
    const covered = seen.filter(([y, lid]) => lid && y >= height);
    check(covered.length === 0 && seen.some(([, lid]) => lid) && seen.some(([, lid]) => !lid) && seen.some(([, , share]) => share > 0 && share < 1), `${name} で切り替える途中、カメラが天井より上にある間は、天井を出さない`, { covered, frames: seen.length, height });
  };
  // マウスでなぞって、yaw の向きを向く。1 px で 0.32 度。
  const face = async (goal: number) => {
    const y = (await page.evaluate<number>("innerHeight")) * 0.5, middle = (await page.evaluate<number>("innerWidth")) / 2;
    for (let i = 0; i < 12; i++) {
      const left = Math.atan2(Math.sin(goal - await yaw()), Math.cos(goal - await yaw())), dx = (-left * 180) / Math.PI / 0.32;
      if (Math.abs(dx) < 1.5) return;
      // 6 px までは、なぞったと見なさない。小さいずれは、いったん戻してから合わせる。
      const step = Math.abs(dx) < 10 ? dx - Math.sign(dx) * 40 : Math.max(-150, Math.min(150, dx));
      await page.drag({ x: middle, y }, { x: middle + step, y }, 4);
      await sleep(60);
    }
    throw new Error(`${goal} を向けない: ${await yaw()}`);
  };
  const measureRoom = async (name: keyof typeof measured) => {
    check(await page.waitFor("town3d.roomExtrasReady()", 30_000), `${name} の目線用の部品がそろう`);
    const most = { calls: 0, triangles: 0 };
    const measure = async () => {
      await sleep(200);
      const now = await drawn();
      most.calls = Math.max(most.calls, now.calls);
      most.triangles = Math.max(most.triangles, now.triangles);
    };
    for (let i = 0; i < 8; i++) {
      await face(i * TURN);
      await measure();
    }
    await face(0);
    const from = { x: 220, y: 330 }, to = { x: 220, y: 450 }, pitch = (await eyes()).pitch;
    await page.drag(from, to);
    check(await page.waitFor("town3d.eyes().pitch < -0.55"), `${name} で見上げる`);
    await measure();
    await photo(`${name}-up`);
    await page.drag(to, from);
    check(await page.waitFor(`Math.abs(town3d.eyes().pitch - ${pitch}) < 0.02`), `${name} で元の目線に戻る`);
    const [n, t] = measured[name], calls = Math.ceil(n * 1.2), triangles = Math.ceil(t * 1.2);
    console.log(`   ${name} の入口（8 方向と見上げたときの最大）: ${most.calls} 回・${most.triangles} 個`);
    check(most.calls <= calls && most.triangles <= triangles, `${name} は ${calls} 回・${triangles} 個まで`, most);
  };
  // 全体マップを押して歩く。
  const walkOnMap = async (tile: Tile) => {
    const now = await where();
    if (now?.tile.x === tile.x && now.tile.y === tile.y) return;
    await forget();
    await page.click("#minimap");
    await page.tap(await page.evaluate<Point>(`(() => {
      const r = document.querySelector("#chart canvas").getBoundingClientRect();
      return { x: r.left + r.width * (${tile.x} + .5) / ${OUTDOOR.width}, y: r.top + r.height * (${tile.y} + .5) / ${OUTDOOR.height} };
    })()`));
    check(await moved() !== undefined, `全体マップで (${tile.x}, ${tile.y}) を押すと歩く`);
    const end = await stopped();
    check(end.tile.x === tile.x && end.tile.y === tile.y, `(${tile.x}, ${tile.y}) に着く`, end);
  };

  // 切り替え
  check(!(await shown("#eyes")) && await shown("#turn-left"), "指で使う画面では、回すボタンの並びに目のボタンを出さない");
  await page.click("#menu-button");
  check(await shown("#eyes-menu"), "メニューに「自分の目線で見る」が出る");
  await photo("menu");
  await page.click("#menu-button");
  await page.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await page.resize({ ...TALL, deviceScaleFactor: 3, mobile: false });
  check(await page.waitFor('!document.querySelector("#eyes").hidden && document.querySelector("#eyes-menu").hidden') && await page.evaluate<boolean>('document.querySelector("#eyes").ariaLabel === "自分の目線にする"'), "マウスで使う画面では、回すボタンの並びに目のボタンが出る");
  await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
  await size(TALL);
  check(await page.waitFor('document.querySelector("#eyes").hidden'), "指で使う画面に戻る");
  const before = { drawn: await drawn(), fog: await page.evaluate<string>("JSON.stringify([town3d.fog(), town3d.fov(), town3d.turns(), town3d.eyes().near, town3d.eyes().at])") };
  await photo("above");
  const started = Date.now();
  await press();
  check(await page.waitFor('((b) => town3d.eyes().share > 0 || (b.ariaLabel === "準備しています" && b.ariaDisabled === "true"))(document.querySelector("#eyes"))'), "用意ができるまで、ボタンは「準備しています」で、上からの見え方のまま");
  await photo("waiting");
  check(await page.waitFor("town3d.eyes().share === 1", 25_000), "用意ができると、自分の目線になる", await eyes());
  console.log(`   切り替えを終えるまで ${Date.now() - started} ms`);
  const inside = await eyes();
  check(inside.near === 2 && inside.at[1] > EYE - 0.1 && inside.at[1] < EYE + 60, "カメラは自分の目の高さにある", inside);
  check(!(await shown("#turn-left")) && !(await shown("#turn-right")) && await page.evaluate<boolean>('document.querySelector("#eyes").innerText === "上から見る"'), "回すボタンを隠し、「上から見る」が出る");
  check(await page.waitFor('document.querySelector("#stick-hint").offsetWidth > 0 && document.querySelector("#stick-hint").innerText === "左で歩く・右で見回す"'), "初めてのときだけ、操作の案内が出る");
  check(await page.evaluate<boolean>(`!avatarsOnScreen().some(a => a.memberId === "${me}")`), "自分の姿と札は描かない");
  check(await page.evaluate<boolean>("town3d.fog().far === 5600"), "遠い霧で、遠くの山まで見える");
  await sleep(1500);
  await photo("first");

  // 2 本の指で、歩きながら見回す
  await face(0);
  await forget();
  const sentBefore = page.movesSent;
  await fingers("touchStart", [1, 90, 560]);
  await fingers("touchMove", [1, 90, 515]);
  const first = await moved();
  // 道の向き。先のほうは壁に沿って曲がるので、3 マス先までで測る。
  const heading = (path: readonly Tile[] | undefined) => {
    if (!path || path.length < 2) return undefined;
    const from = path[0]!, to = path.find(({ x, y }) => Math.hypot(x - from.x, y - from.y) >= 3) ?? path.at(-1)!;
    return Math.atan2(to.x - from.x, from.y - to.y);
  };
  check(first !== undefined, "左半分をなぞると歩く");
  check(!(await shown("#stick-hint")), "歩き始めると、案内が消える");
  await fingers("touchStart", [1, 90, 515], [2, 300, 420]);
  for (let i = 1; i <= 10; i++) {
    await fingers("touchMove", [1, 90, 515], [2, 300 - i * 14, 420]);
    await sleep(60);
  }
  await sleep(300);
  const turned = await yaw();
  check(Math.abs(turned - (140 * 0.32 * Math.PI) / 180) < 0.1, "歩いている間に、右半分の指で右を向ける", turned);
  await sleep(400);
  const paths: (readonly Tile[])[] = [];
  for (let m = await moved(50); m; m = await moved(50)) paths.push(m.motion.path);
  // 道は、物や壁に当たると南北か東西に逸れる。見ている向きの区間は、歩く向きが付いてきたときにだけ混ざる。
  const follows = (path: readonly Tile[]) => path.some((to, i) => i > 0 && Math.abs(heading([path[i - 1]!, to])! - turned) < 0.1);
  check(paths.some(follows), "見回すと、歩く向きも付いてくる", { turned, last: paths.slice(-2) });
  check(page.movesSent - sentBefore < 20, "道を送る回数は、ジョイスティックの間隔に収まる", page.movesSent - sentBefore);
  await fingers("touchEnd");
  await stopped();
  await forget();
  check(await moved(600) === undefined && !(await shown("#stick")), "指を離すと止まる");

  // マウスで歩く。なぞると見回すだけ、空では何もしない
  await walkOnMap(PLAZA);
  await face(Math.PI);
  const ahead4 = { x: PLAZA.x, y: PLAZA.y + 4 };
  await forget();
  await page.tap(await page.evaluate<Point>(`tileOnScreen(${JSON.stringify(ahead4)})`));
  const end = (await moved())?.motion.path.at(-1);
  check(end?.x === ahead4.x && end.y === ahead4.y, "地面を押すと、そこへ歩く", end);
  await stopped();
  await forget();
  await page.tap({ x: 195, y: 170 });
  check(await moved(700) === undefined, "空を押しても歩かない");
  await page.drag({ x: 120, y: 300 }, { x: 180, y: 260 });
  check(await moved(700) === undefined && (await eyes()).pitch > 0.1, "なぞったときは見回すだけで、歩かない", await eyes());
  await page.drag({ x: 180, y: 260 }, { x: 180, y: 300 });

  // キー
  await forget();
  const was = await yaw();
  await key("ArrowRight", 400);
  await sleep(200);
  check(await yaw() > was + 0.3 && await moved(500) === undefined, "右の矢印で右を向き、歩かない", { was, now: await yaw() });
  await face(0);
  for (const [code, x, y] of [["KeyW", 0, -1], ["KeyD", 1, 0], ["ArrowDown", 0, 1], ["KeyA", -1, 0]] as const) {
    await key(code, 250);
    const path = (await moved())?.motion.path;
    const from = path?.[0], to = path?.at(-1);
      check(from !== undefined && to !== undefined && Math.sign(to.x - from.x) === x && Math.sign(to.y - from.y) === y, `${code} で、見ている向きから見た向きに歩く`, path);
    await stopped();
    await forget();
  }

  // 掲示板に寄って戻る。掲示板は南を向いている
  const { monitor } = TOWN.structures;
  await walkOnMap({ x: Math.floor(monitor.x + monitor.width / 2), y: monitor.y + monitor.height + 3 });
  await face(0);
  await sleep(300);
  const corners = await page.evaluate<Point[]>("display3d.board()"), middle = { x: corners.reduce((sum, p) => sum + p.x, 0) / 4, y: corners.reduce((sum, p) => sum + p.y, 0) / 4 };
  await photo("board-before");
  const seen = await eyes(), facing = await yaw();
  await page.tap(middle);
  check(await page.waitFor("display3d.closeUp().reading && display3d.closeUp().still && town3d.settled()", 15_000), "掲示板を押すと寄る");
  check(!(await shown("#eyes")) && await page.evaluate<boolean>("Math.abs(town3d.fov() - 40) < 0.01"), "寄っている間は切り替えを出さず、いつもの画角で見る");
  await sleep(300);
  await photo("board-close");
  await page.click("#board-back");
  check(await page.waitFor("!display3d.closeUp().reading && !display3d.closeUp().still && town3d.settled() && town3d.fov() > 50", 15_000), "「戻る」で離れる");
  const again = await eyes();
  check(again.on && again.at.every((v, i) => Math.abs(v - seen.at[i]!) < 0.5) && Math.abs(await yaw() - facing) < 1e-6, "元の目線に戻る", { seen, again });

  // 自分のひとこと
  await page.click("#say");
  await page.send("Input.insertText", { text: "いい眺めですね" });
  await page.pressEnter();
  check(await page.waitFor('document.querySelector(".talk-bubble[data-own]")?.offsetWidth > 0', 5000), "自分のひとことが出る");
  await sleep(300);
  for (const to of [TALL, WIDE]) {
    await size(to);
    await sleep(500);
    const clear = await page.evaluate<boolean>(`(() => {
      const r = s => document.querySelector(s).getBoundingClientRect(), own = r(".talk-bubble[data-own]");
      const apart = o => o.width === 0 || own.right <= o.left || o.right <= own.left || own.bottom <= o.top || o.bottom <= own.top;
      return own.width > 0 && own.left >= 0 && own.right <= innerWidth && own.bottom <= r("#talk").top && own.bottom > r("#talk").top - 120 && apart(r("#eyes")) && apart(r("#minimap"));
    })()`);
    check(clear, `${to.width}×${to.height} で、自分のひとことは下の欄のすぐ上に出て、ボタンにも地図にも重ならない`);
    await photo(`say-${to.width}`, to);
  }
  await size(TALL);
  await page.evaluate<boolean>("document.activeElement.blur()");

  // 描く量
  const heavy: Record<string, Drawn> = {};
  for (const { name, tile } of PLACES) {
    await walkOnMap(tile);
    for (const to of [TALL, WIDE]) {
      await size(to);
      await sleep(300);
      const most = { calls: 0, triangles: 0 };
      for (let i = 0; i < 8; i++) {
        await face(i * TURN);
        await sleep(250);
        const now = await drawn();
        most.calls = Math.max(most.calls, now.calls);
        most.triangles = Math.max(most.triangles, now.triangles);
        if (i % 2 === 0) await photo(`${name}-${to.width}-${i * 45}`, to);
      }
      heavy[`${name} ${to.width}x${to.height}`] = most;
    }
    await size(TALL);
  }
  console.log(`   描く量（8 方向の最大）: ${JSON.stringify(heavy)}`);
  for (const { name } of PLACES) for (const to of [TALL, WIDE]) {
    const most = heavy[`${name} ${to.width}x${to.height}`]!;
    check(most.calls <= to.calls && most.triangles <= to.triangles, `${name} の ${to.width}×${to.height} で、描く量が ${to.calls} 回・${to.triangles / 10_000} 万個まで`, most);
  }

  // 建物の出入り
  for (const [hall, outside] of [["tavern", { x: 10, y: 26 }], ["library", { x: 38, y: 22 }]] as const) {
    await walkOnMap(outside);
    await face(0);
    await sleep(300);
    await photo(`${hall}-front`);
    // 酒場はキーで、図書館は扉を押して入る。
    if (hall === "tavern") await through(hall, `${hall} に入る`);
    else {
      await page.tap({ x: 195, y: 440 });
      check(await page.waitFor(`whereAmI()?.map === "${hall}" && town3d.settled()`, 20_000), `${hall} に入る`, await where());
    }
    await sleep(800);
    const at = await eyes(), room = await page.evaluate<{ looks: string[] }>("town3d.room()");
    check(at.on && at.share === 1 && Math.abs(Math.sin(await yaw())) < 0.01 && Math.cos(await yaw()) > 0.99, "目線のまま、部屋の奥を向いて入る", { at, yaw: await yaw() });
    check(await shown("#eyes") && await page.evaluate<boolean>("town3d.fog() === null"), "部屋でも「上から見る」が出て、霧はかからない");
    check(room.looks.every(l => l === "shown"), "壁を消さず、何も透かさない", room.looks.filter(l => l !== "shown").length);
    await measureRoom(hall);
    for (let i = 0; i < 4; i++) {
      await face(i * 2 * TURN);
      await sleep(200);
      await photo(`${hall}-${i * 90}`);
    }
    await face(-TURN);
    await forget();
    await key("KeyW", 400);
    // 家具に沿って逸れることがあるので、向きのずれは 45 度まで許す。
    const indoors = heading((await moved())?.motion.path);
    check(indoors !== undefined && Math.cos(indoors + TURN) > 0.7, "部屋の中でも、見ている向きに歩く", indoors);
    await stopped();
    await photo(`${hall}-walked`);
    // 部屋の中で切り替えても、壊れない。
    await switchInside(hall, "above");
    await above();
    check((await page.evaluate<{ looks: string[] }>("town3d.room()")).looks.some(l => l !== "shown"), "上から見ると、手前の壁を消す");
    await switchInside(hall, "look");
    const inner = TOWN.maps.get(hall as MapId)!, exit = inner.doors.find(({ to }) => to.map === OUTDOOR.id && to.tile.x === outside.x)!;
    const back = { x: exit.tile.x, y: exit.tile.y - 1 };
    await above();
    await page.tap(await page.evaluate<Point>(`tileOnScreen(${JSON.stringify(back)})`));
    await stopped();
    await look();
    await face(Math.PI);
    await sleep(200);
    await photo(`${hall}-door`);
    await through(OUTDOOR.id, "扉へ歩くと外に出る");
    await sleep(500);
    check((await eyes()).on && Math.cos(await yaw()) < -0.99, "目線のまま、扉を背にして出る", await yaw());
    check(await page.evaluate<boolean>("town3d.fog().far === 5600"), "外では、また遠くまで見える");
    await stopped();
    await photo(`${hall}-out`);
  }

  // ほかの部屋も、目線のまま出入りできる。
  for (const [hall, outside, name] of [
    ["harbor-office", { x: 26, y: 36 }, "harbor-office"], ["market", { x: 28, y: 43 }, "market"],
    ["arena", { x: 18, y: 10 }, "arena"], ...shops,
  ] as const) {
    await walkOnMap(outside);
    await face(0);
    await through(hall, `${hall} に入る`);
    await stopped();
    const room = await page.evaluate<{ looks: string[] }>("town3d.room()");
    check((await eyes()).share === 1 && Math.cos(await yaw()) > 0.99 && room.looks.every(l => l === "shown"), `${hall} でも、目線のまま奥を向き、壁を消さない`, { yaw: await yaw(), looks: room.looks });
    await measureRoom(name);
    await photo(hall);
    await face(Math.PI);
    await through(OUTDOOR.id, `${hall} から外に出る`);
    check((await eyes()).on && Math.cos(await yaw()) < -0.99, "扉を背にして出る", await yaw());
    await stopped();
  }

  // 上からに戻す
  await walkOnMap(PLAZA);
  await face(0.3);
  await above();
  check(await page.evaluate<boolean>("town3d.turns() === 0") && await shown("#turn-left"), "いちばん近い 45 度の向きにそろい、回すボタンが戻る");
  const turns = JSON.parse(before.fog)[2] as number;
  for (let i = 0; i < Math.abs(turns); i++) await page.click(turns > 0 ? "#turn-left" : "#turn-right");
  await page.waitFor("town3d.yaw() === town3d.turns() * Math.PI / 4");
  // 半透明にした物が、元の見え方に落ち着くまで。
  await sleep(1500);
  const after = await drawn();
  check(await page.evaluate<string>("JSON.stringify([town3d.fog(), town3d.fov(), town3d.turns(), town3d.eyes().near, town3d.eyes().at])") === before.fog, "霧・画角・カメラの場所が、切り替える前に戻る");
  // ボットが歩くので、画面に映る人の分だけは変わる。
  check(Math.abs(after.calls - before.drawn.calls) <= 2 && Math.abs(after.triangles - before.drawn.triangles) < 20_000, "描く量も、切り替える前に戻る", { before: before.drawn, after });
  await photo("above-again");
  await look();
  await above();
  const held = await memory();
  for (let i = 0; i < 10; i++) {
    await look();
    await above();
  }
  const kept = await memory();
  check(kept.geometries <= held.geometries && kept.textures <= held.textures, "10 回切り替えても、GPU の形と絵が増えない", { held, kept });

  // 夜。2 回目からは、案内を出さない
  await page.loading(() => page.send("Page.navigate", { url: townAt(url, NIGHT) }));
  await page.townReady();
  await press();
  check(await page.waitFor("town3d.eyes().share === 1", 25_000), "夜の町でも、自分の目線になる");
  check(!(await shown("#stick-hint")), "開き直しても、案内は 1 回だけ");
  await sleep(1500);
  for (let i = 0; i < 8; i += 2) {
    await face(i * TURN);
    await sleep(300);
    await photo(`night-${i * 45}`);
  }

  // 目線の間に鐘楼が建っても、目線のまま。見晴らし台は今までのカメラで、降りると目線に戻る。
  for (let i = 0; i < 8; i++) {
    const event = fakeEvent("merged", { id: Number(builder.id), login: builder.login }, Date.now() + 60_000);
    check((await postWebhook({ ...event, town })).status === 202, "マージで資源を積む");
  }
  check(await page.waitFor("town3d.settled() && plazaOnScreen()?.facility !== undefined", 20_000), "鐘楼が育つ");
  await sleep(1500);
  const grown = await eyes();
  check(grown.on && grown.share === 1 && !grown.waiting, "町が育っても、目線のまま", grown);
  await walkOnMap({ x: 17, y: 19 });
  await face(0);
  // 札のすぐ前に立っても、札が画面を覆わない（104×46 CSS px のまま）。
  const sign = await page.evaluate<{ left: number; right: number } | null>("plazaOnScreen()?.facility ?? null");
  check(sign !== null && sign.right - sign.left < 130, "鐘楼の扉の前でも、札が大きくなりすぎない", sign);
  await photo("belfry-front");
  await through("belfry", "鐘楼に入る");
  await stopped();
  check((await eyes()).share === 1 && Math.cos(await yaw()) > 0.99, "鐘楼の下の階でも、目線のまま奥を向く", await yaw());
  await measureRoom("belfry");
  await photo("belfry");
  await face(Math.PI);
  await through(OUTDOOR.id, "鐘楼の下の階から町へ出る");
  await stopped();
  check((await eyes()).share === 1 && Math.cos(await yaw()) < -0.99, "鐘楼を背にして目線のまま町に戻る", await yaw());
  await walkOnMap({ x: 17, y: 19 });
  await face(0);
  await through("belfry", "もう一度鐘楼に入る");
  await stopped();
  await above();
  for (const tile of [{ x: 1, y: 8 }, { x: 1, y: 5 }, { x: 1, y: 2 }, { x: 4, y: 2 }, { x: 8, y: 2 }]) {
    await page.tap(await page.evaluate<Point>(`tileOnScreen(${JSON.stringify(tile)})`));
    const end = await stopped();
    check(end.tile.x === tile.x && end.tile.y === tile.y, `(${tile.x}, ${tile.y}) まで上がる`, end);
  }
  await look();
  await face(0);
  await photo("belfry-landing");
  await through("belfry-top", "見晴らし台への階段を上がる");
  check(await page.waitFor("lookoutYaw?.() === 180", 60_000), "見晴らし台に出て、南を向く", await where());
  check(!(await shown("#eyes")) && await page.evaluate<boolean>('document.querySelector("#eyes-menu").hidden'), "見晴らし台では、切り替えのボタンを出さない");
  await photo("belfry-top");
  await key("ArrowLeft", 50);
  check(await page.waitFor("lookoutYaw() === 135"), "見晴らし台の矢印キーは、今までどおり 45 度ずつ回す");
  await page.click(".lookout-back");
  check(await page.waitFor('whereAmI()?.map === "belfry" && town3d.settled()', 20_000), "見晴らし台から降りる", await where());
  const down = await eyes();
  check(down.on && down.share === 1 && await shown("#eyes") && Math.cos(await yaw()) < -0.99, "降りると、扉を背にした目線に戻る", { down, yaw: await yaw() });
  await photo("belfry-down");

  // 船で着く間は、切り替えられない。
  await page.send("Network.setCookie", { name: SESSION_COOKIE, value: signedSession({ memberId: sailor.id, login: sailor.login, name: sailor.name }), url, httpOnly: true, sameSite: "Lax" });
  await page.loading(() => page.send("Page.navigate", { url: townAt(url, DAY) }));
  if (await page.waitFor('document.querySelector("#welcome").open')) await page.click("#enter");
  check(await page.waitFor("window.loading.over && arrivalOnScreen?.()?.landed === false", 40_000), "船が見える");
  check(!(await shown("#eyes")) && await page.evaluate<boolean>('document.querySelector("#eyes-menu").hidden'), "船で着く間は、切り替えのボタンを出さない");
  check(await page.waitFor("!arrivalOnScreen()") && await page.waitFor('!document.querySelector("#eyes-menu").hidden'), "降りると、メニューに切り替えのボタンが出る");
  await look();
  await photo("pier");
}

addMembers([builder, sailor]);
try {
  const response = await fetch(`${worker}/auth/me/activity`, {
    method: "POST", headers: { Cookie: `${SESSION_COOKIE}=${signedSession({ memberId: builder.id, login: builder.login, name: builder.name })}`, "Content-Type": "application/json" },
    body: JSON.stringify({ optIn: true }),
  });
  check(response.ok, "鐘楼を建てる人が、活動を読む設定にする");
  prepareWorkshops();
  const shops = await ahead();
  await withTownChrome("check-eyes", port => screen(port, shops));
} finally {
  if (added.length) localD1(`DELETE FROM guilds WHERE plot IN (${added.join(",")}) AND name = ${sqlText(town)}`);
  removeMembers([builder, sailor]);
}
