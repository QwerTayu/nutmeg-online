import { pathLength } from "../shared/src/motion.ts";
import { writeFileSync } from "node:fs";
import { findPath } from "../client/src/path.ts";
import { mapOf } from "../shared/src/town-map.ts";
import { is3D, selectTown, Page, withTownChrome, TIMEOUT_MS } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { addMembers, removeMembers } from "./local-d1.ts";
import { Peer, check, sleep } from "./peer.ts";
import { OUTDOOR, TOWN } from "./town.ts";

const townPage = selectTown();

const url = process.env.HARBOR_URL ?? "http://localhost:5173";
const ws = process.env.SYNC_URL ?? "ws://127.0.0.1:8787";
const shots = process.env.HARBOR_SHOTS;
const town = freshTown();
const me = { id: freshMemberId(), name: "旅人", login: "octocat" };
const other = freshMemberId();

async function screen(port: number): Promise<void> {
  const page = await Page.open(port);
  const shot = async (name: string) => {
    if (shots) await page.screenshot(`${shots}/${name}.png`);
  };
  const session = signedSession({ memberId: me.id, login: me.login, name: me.name });
  for (const [name, value] of [[SESSION_COOKIE, session], [DEV_TOWN_COOKIE, town]] as const) {
    await page.send("Network.setCookie", { name, value, url, httpOnly: true, sameSite: "Lax" });
  }
  await page.loading(() => page.send("Page.navigate", { url: townPage(url) }));
  const open = 'document.querySelector("#welcome").open';
  check(await page.waitFor(open + ' && document.querySelectorAll("#welcome :is(#activity-opt-in, #visits-opt-in):checked").length === 2'), "初回は両方にチェックが入る");
  check(await page.evaluate<boolean>('!!document.querySelector("#welcome #read-aloud:checked") && document.querySelector("#welcome #speech-voice")?.value === "mio"'), "初回の画面で声と読み上げを選べる");
  await page.click("#speech-sample");
  check(await page.waitFor('performance.getEntriesByType("resource").some(e => e.name.endsWith("/speech/samples/mio.wav"))'), "試しに聞くで選んだ声の見本を読む");
  await page.click("#welcome #hold");
  await shot("welcome");
  const activity = 'fetch("/auth/me/activity").then(r => r.json())';
  check(await page.evaluate<boolean>(activity + ".then(s => !s.confirmed && s.optedInAt === null)"), "保存前は活動を読まない");
  await page.click("#visits-opt-in");
  await page.click("#enter");
  const first = await page.next("snapshot");
  const self = first?.members.find(m => m.memberId === me.id);
  const start = self?.motion.path[0];
  check(first?.byShip === true && self?.map === OUTDOOR.id && start !== undefined, "船で屋外に着く");
  check(await page.waitFor("window.loading.over && window.arrivalOnScreen?.()?.landed === false", is3D ? 40000 : TIMEOUT_MS), "船が見える");
  await sleep(1100);
  await shot("ship");
  check(await page.waitFor("!window.arrivalOnScreen()"), "船から降りる");
  check(await page.evaluate<boolean>('!document.querySelector("#menu :is(#hold,#read-aloud)") && !!document.querySelector("#speaker-panel #read-aloud:checked")'), "読み上げはスピーカーの欄に移る");
  if (await page.evaluate<boolean>('!!document.querySelector("#mic")')) {
    await page.click("#mic-choose");
    check(await page.waitFor('document.querySelector("#mic-panel:not([hidden]) #hold:checked")'), "初回に選んだ長押しがマイクの欄に残る");
    await page.click("#mic-choose");
  }
  await page.townReady();
  const location = () => page.evaluate<{area: string; bgm: string}>("window.whereAmI()");
  const pier = await location();
  check(pier.area === "船着場" && pier.bgm === "pier", "出発点は船着場で、曲は pier");
  await shot("pier");
  check(await page.evaluate<boolean>(activity + ".then(s => s.confirmed && s.optedInAt !== null)") &&
    await page.evaluate<boolean>('fetch("/auth/me/visits").then(r => r.json()).then(s => !s.optIn)'), "選んだ活動と入退室の設定が残る");
  // 読み込みで忙しい画面をまねて、最初の snapshot を読むのを遅らせる。
  await page.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.WebSocket = class extends WebSocket {
      constructor(...args) {
        super(...args);
        this.addEventListener("message", event => {
          if (typeof event.data !== "string" || !event.data.includes('"snapshot"')) return;
          const end = performance.now() + 300;
          while (performance.now() < end) {}
          window.delayedSnapshot = true;
        });
      }
    }`,
  });
  await page.loading(() => page.send("Page.reload"));
  check((await page.next("snapshot"))?.byShip === false && !(await page.evaluate<boolean>(open)), "次は確認も船もなく入る");
  // 同じ機械の上なので、画面の時計のずれはほぼ 0 のはず。遅れると、歩いている途中のタップで丸が前に跳んでから戻る。
  check(await page.waitFor("window.delayedSnapshot"), "snapshot を読むのを遅らせた");
  await page.waitFor("Math.abs(window.clockOffset()) < 50", 3000);
  const offset = await page.evaluate<number>("window.clockOffset()");
  check(Math.abs(offset) < 50, `画面の時計が、サーバーの時計に合っている（ずれ ${offset} ms）`);

  await page.townReady();
  const door = OUTDOOR.doors[0]!;
  const office = mapOf(TOWN, door.to.map);
  const exit = office.doors[0]!;
  const market = { x: 24, y: 37 };
  const path = findPath(OUTDOOR, start, market);
  check(path !== null, "水辺の建設予定地まで道がある");
  const peer = await Peer.connect(ws, "案内人", other, { town });
  const from = (await peer.next("snapshot")).members.find(m => m.memberId === other)?.motion.path[0];
  const guidePath = from && findPath(OUTDOOR, from, door.tile);
  check(guidePath != null, "案内人も扉まで歩ける");
  const visible = `window.avatarsOnScreen().some(a => a.memberId === "${other}")`;
  check(await page.waitFor(visible), "外で合流する");
  check(await page.waitFor(`(() => { const t = document.getElementById("toast"); return !t.hidden && t.textContent === "案内人さんが船で着きました"; })()`, 8000), "初めて来た人の船が着くと、画面の上に知らせる");
  const dot = `#chart button[data-member-id="${other}"]`;
  const point = `document.querySelector('${dot}').style`;
  check(await page.waitFor('document.querySelectorAll("#map-corner #chart button").length === 2 && document.querySelector("#chart .you")'), "小さい地図に自分と相手の点がある");
  const left = await page.evaluate<string>(point + ".left");
  const x = (door.tile.x + 0.5) * 100 / OUTDOOR.width;
  const y = (door.tile.y + 0.5) * 100 / OUTDOOR.height;
  peer.send({ t: "move", map: OUTDOOR.id, path: guidePath });
  await peer.next("moved");
  check(await page.waitFor(`${point}.left !== "${left}" && ${point}.left !== "${x}%"`), "歩く途中で点が動く");
  check(await page.waitFor("!" + visible, 12000), "中に入った人は外から見えない");
  check(await page.waitFor(`${point}.left === "${x}%" && ${point}.top === "${y}%"`), "中にいる人の点は外の扉に出る");
  await shot("minimap");
  const rect = (id: string) => `document.getElementById("${id}").getBoundingClientRect()`;
  const small = rect("minimap");
  check(await page.evaluate<boolean>(`${small}.width === 120 && ${small}.bottom < ${rect("talk")}.top`), "小さい地図はひとことの欄の上に出る");
  await page.click("#stamp-button");
  check(await page.evaluate<boolean>(`(() => {
    const boxes = [...document.querySelectorAll("#palette button")].map(button => button.getBoundingClientRect());
    const images = [...document.querySelectorAll("#palette button img")];
    const credit = document.querySelector("#palette .credit a");
    return boxes.length === 24 && new Set(boxes.map(box => box.x)).size === 6 &&
      new Set(boxes.map(box => box.y)).size === 4 && boxes.every(box => box.left >= 0 && box.right <= innerWidth) &&
      images.length === 24 && images.every(img => img.complete && img.naturalWidth > 0) &&
      credit?.textContent === "絵文字: Twemoji（CC BY 4.0）" && credit.getAttribute("href") === "/stamps/LICENSE-GRAPHICS.txt";
  })()`), "スタンプ 24 個が 6 列 4 段で SVG と作者名つきで画面の幅に収まる");
  check(await page.evaluate<boolean>(`${small}.bottom < ${rect("palette")}.top`), "スタンプを選ぶ間は地図がパレットの上に出る");
  await page.resize({ width: 1024, height: 700, deviceScaleFactor: 1, mobile: true });
  check(await page.waitFor(`${small}.bottom > ${rect("talk")}.top - 20 && ${small}.left > ${rect("palette")}.right`), "タブレットの幅では、スタンプを選ぶ間も地図はひとことの欄のすぐ上でパレットの横に出る");
  await page.resize({ width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
  await page.click("#stamp-button");
  await page.click("#minimap");
  check(await page.waitFor('document.querySelector("#full-map").open && document.querySelectorAll("#map-list button").length === 2'), "全体マップと一覧が開く");
  const line = 'document.querySelector("#map-picked").textContent';
  await page.click("#map-list .you");
  check(await page.waitFor(line + '.includes("旅人（自分） ・ 船着場")'), "行で名前と区画を選ぶ");
  await page.click(dot);
  check(await page.waitFor(line + '.includes("案内人 ・ 港の案内所の中")'), "点で名前と建物を選ぶ");
  await shot("full-map");
  const close = rect("map-close");
  check(await page.evaluate<boolean>(`${close}.right === ${small}.right && ${close}.bottom === ${small}.bottom`), "閉じるボタンは小さい地図と同じ右下にある");
  await page.click("#map-close");
  check(await page.waitFor('document.querySelector("#map-corner #chart") && !document.querySelector("#full-map").open'), "閉じると小さい地図に戻る");
  check(!await page.next("moved", 500, m => m.memberId === me.id), "点と一覧を押しても歩かない");

  async function walk({ tile: target, to }: typeof door) {
    await page.tap(await page.evaluate<{x: number; y: number}>(`window.tileOnScreen(${JSON.stringify(target)})`));
    const moved = await page.next("moved", 3000, m => m.memberId === me.id);
    check(moved !== undefined, `マス (${target.x}, ${target.y}) へ歩く`);
    check(await page.waitFor(`window.whereAmI()?.map === "${to.map}"`, 10000), "扉をくぐる");
    await page.townReady();
    check(await page.atTile(me.id, to.tile), "扉の先に着く");
  }
  async function onMap(tile: typeof market, destination?: typeof market) {
    await page.click("#minimap");
    const chart = await page.evaluate<{left:number; top:number; width:number; height:number}>(rect("chart") + ".toJSON()");
    await page.tap({
      x: chart.left + (tile.x + 0.5) * chart.width / OUTDOOR.width,
      y: chart.top + (tile.y + 0.5) * chart.height / OUTDOOR.height,
    });
    const move = await page.next("moved", destination ? 3000 : 500, m => m.memberId === me.id);
    const opened = await page.evaluate<boolean>('document.querySelector("#full-map").open');
    if (!destination) {
      check(opened && !move, "屋内では地図が閉じず、歩かない");
      await page.click("#map-close");
      return;
    }
    const end = move?.motion.path.at(-1);
    check(!opened && move !== undefined && end?.x === destination.x && end.y === destination.y, "地図が閉じて目的地へ歩く");
    check(await page.atTile(me.id, destination, pathLength(move.motion.path) * 1000 / move.motion.speed + 5000), "地図で選んだ行き先に着く");
  }
  await onMap(market, market);
  const street = await location();
  check(street.area === "市場通り" && street.bgm === "market", "水辺では市場通りの曲に替わる");
  await shot("market");
  await onMap({ x: 26, y: 31 }, exit.to.tile);
  check((await location()).area === "市場通り", "案内所の前で止まる");
  await walk(door);
  check(await page.waitFor(visible), "案内所に入ると中の人が見える");
  const inside = await location();
  check(inside.area === "港の案内所" && inside.bgm === "harbor-office", "中の区画と曲が案内所になる");
  await peer.close();
  check(await page.waitFor("!" + visible), "案内人が町を出る");
  await shot("office");
  await onMap(start);
  await walk(exit);
  await page.loading(() => page.send("Page.reload"));
  const back = (await page.next("snapshot"))?.members.find(m => m.memberId === me.id);
  const at = back?.motion.path[0];
  check(back?.map === OUTDOOR.id && at?.x === exit.to.tile.x && at.y === exit.to.tile.y, "外の扉の前に戻る");
  const tavern = OUTDOOR.doors.find(d => d.to.map === "tavern")!;
  const outside = mapOf(TOWN, tavern.to.map).doors[0]!;
  await page.townReady();
  await onMap(tavern.tile, outside.to.tile);
  await shot("tavern-outside");
  // 1 マスの大きさ（CSS px）。
  const tileSize = () => page.evaluate<number>("window.tileOnScreen({ x: 1, y: 0 }).x - window.tileOnScreen({ x: 0, y: 0 }).x");
  // 3D は奥行きで同じマスの見かけの幅が変わる。
  const outdoors = is3D ? undefined : await tileSize();
  await walk(tavern);
  check((await location()).area === "酒場", "酒場に入る");
  if (outdoors !== undefined) {
    const indoors = await tileSize();
    check(Math.abs(indoors - outdoors) < 0.01, "酒場の中でも、1 マスが外と同じ大きさに見える", { outdoors, indoors });
  }
  await shot("tavern-inside");
  await walk(outside);
  check(await page.waitFor('window.whereAmI()?.map === "town"'), "酒場を出る");
  if (shots) {
    await page.resize({ width: 2200, height: 2500, deviceScaleFactor: 1, mobile: false });
    await sleep(1200);
    // 3D では地図の左上を起点に正方形を切り出せないので、画面をそのまま撮る。
    if (is3D) return page.screenshot(shots + "/town.png", 2200, 2500);
    const origin = await page.evaluate<{x: number; y: number}>("window.tileOnScreen({x:0,y:0})");
    const result = await page.send("Page.captureScreenshot", {
      format: "png", clip: { x: Math.round(origin.x - 22), y: Math.round(origin.y - 22), width: 2200, height: 2200, scale: 1 },
    }) as {data: string};
    writeFileSync(shots + "/town.png", Buffer.from(result.data, "base64"));
  }
}

addMembers([me]);
try {
  await withTownChrome("check-harbor", screen);
} finally {
  removeMembers([me]);
}
