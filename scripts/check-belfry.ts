import { mkdirSync } from "node:fs";
import type { Tile } from "@nutmeg/shared";
import { findPath } from "../client/src/path.ts";
import { mapIdIn, mapOf, withBuildings } from "../shared/src/town-map.ts";
import { walkEndsAt } from "../shared/src/motion.ts";
import { Page, is3D, selectTown, withTownChrome } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { addMembers, removeMembers } from "./local-d1.ts";
import { Peer, check, sleep } from "./peer.ts";
import { OUTDOOR, TOWN } from "./town.ts";
import { fakeEvent, postWebhook } from "./webhook.ts";

const townPage = selectTown(), town = freshTown();
const url = process.env.BELFRY_URL ?? "http://localhost:5173";
const worker = process.env.GROW_WORKER_URL ?? "http://127.0.0.1:8787";
const shots = process.env.BELFRY_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const me = { id: freshMemberId(), login: "test-belfry", name: "旅人" };
const guest = { id: freshMemberId(), login: "test-lookout", name: "船乗り" };
const session = signedSession({ memberId: me.id, login: me.login, name: me.name });
const front = { x: 17, y: 19 }, door = { x: 17, y: 18 };

// 先に扉の前まで歩き、同じ人で画面を開く。
async function ahead() {
  const peer = await Peer.connect(worker.replace(/^http/, "ws"), me.name, me.id, { town });
  try {
    const snapshot = await peer.next("snapshot");
    const from = snapshot.members.find(m => m.memberId === me.id)!.motion.path[0]!;
    const path = findPath(OUTDOOR, from, front);
    check(path !== null, "船着場から鐘楼まで道がある");
    peer.send({ t: "move", map: OUTDOOR.id, path });
    const { motion } = await peer.next("moved", m => m.memberId === me.id);
    await sleep(walkEndsAt(motion) - peer.serverNow() + 200);
  } finally {
    await peer.close();
  }
}

async function greeting(page: Page, whileTogether: () => Promise<void>) {
  const peer = (await Peer.connect(worker.replace(/^http/, "ws"), guest.name, guest.id, { town })).stay();
  try {
    const layout = withBuildings(TOWN, 5, []);
    const snapshot = await peer.next("snapshot");
    const spawn = snapshot.members.find(m => m.memberId === guest.id)!.motion.path[0]!;
    for (const [map, from, to] of [[OUTDOOR.id, spawn, door], [mapIdIn(layout, "belfry")!, { x: 4, y: 8 }, { x: 8, y: 1 }]] as const) {
      const path = findPath(mapOf(layout, map), from, to);
      check(path !== null, `もう一人が ${map} の扉まで歩ける`);
      peer.send({ t: "move", map, path });
      const { motion } = await peer.next("moved", m => m.memberId === guest.id);
      await sleep(walkEndsAt(motion) - peer.serverNow() + 200);
    }
    peer.send({ t: "say", text: "海が見える" });
    check(await page.waitFor(`document.querySelector(".lookout-lines div:not([hidden])")?.innerText.includes("船乗り　海が見える")`), "上の人の名前とひとことが出る");
    await whileTogether();
  } finally {
    await peer.close();
  }
}

async function screen(port: number) {
  const page = await Page.open(port);
  for (const [name, value] of [[SESSION_COOKIE, session], [DEV_TOWN_COOKIE, town]] as const)
    await page.send("Network.setCookie", { name, value, url, httpOnly: true, sameSite: "Lax" });
  await page.loading(() => page.send("Page.navigate", { url: townPage(url) }));
  check(await page.waitFor('document.querySelector("#welcome").open'), "初回の設定が開く");
  await page.click("#enter");
  await page.townReady();
  check(await page.atTile(me.id, front), "鐘楼の前に立つ");

  const photo = async (name: string, width = 390, height = 844) => { if (shots) await page.screenshot(`${shots}/belfry-${is3D ? "3d" : "2d"}-${name}.png`, width, height); };
  const tap = async (tile: Tile) => page.tap(await page.evaluate<Tile>(`window.tileOnScreen(${JSON.stringify(tile)})`));
  const grow = async (stage: number) => {
    for (let i = 0; i < 2; i++) {
      const event = fakeEvent("merged", { id: Number(me.id), login: me.login }, Date.now() + 60000);
      check((await postWebhook({ ...event, town })).status === 202, "マージで資源を積む");
      const grew = await page.next("grew");
      check(grew?.facility.stage === stage - 1 + i, "同じ画面に段の数が届く", grew);
    }
    if (stage < 5) await page.townReady();
  };
  for (let stage = 1; stage <= 3; stage++) await grow(stage);
  await tap(door);
  check(!await page.next("moved", 1000, m => m.memberId === me.id) && await page.atTile(me.id, front), "3 段では入れない");
  await grow(4);
  await photo("door");

  const outside = () => page.evaluate<string>("JSON.stringify([town3d.fog(), town3d.fov(), town3d.turns()])");
  const original = is3D ? await outside() : undefined;
  const step = async (x: number, y: number, map: string, to: Tile = { x, y }) => {
    if (x === 0 && y === 1) await page.click(".lookout-back");
    else await tap({ x, y });
    const moved = await page.next("moved", 3000, m => m.memberId === me.id);
    const end = moved?.motion.path.at(-1);
    check(end?.x === x && end.y === y, `押したマス (${x}, ${y}) まで歩く`, end);
    check(await page.waitFor(`window.whereAmI()?.map === "${map}"`, 10000), `${map} にいる`);
    if (map === "belfry-top") {
      check(await page.waitFor("window.lookoutYaw?.() === 180 && !window.avatarsOnScreen().length", 60000), "南を向き、人は描かない");
      return;
    }
    await page.townReady();
    check(await page.atTile(me.id, to, 12000), `(${to.x}, ${to.y}) に着く`);
  };
  await step(17, 18, "belfry", { x: 4, y: 8 });
  await photo("inside");
  await step(1, 8, "belfry");
  await step(1, 5, "belfry");
  await step(1, 2, "belfry");
  await photo("corner");
  await step(4, 2, "belfry");
  await step(8, 2, "belfry");
  await photo("landing");
  const up = () => step(8, 1, "belfry-top");
  const down = () => step(0, 1, "belfry", { x: 8, y: 2 });
  await up();
  if (is3D) {
    check(await page.evaluate("town3d.info().triangles > 100000 && town3d.fog()?.far === 5600"), "遠景と町を描く");
  } else {
    check(await page.waitFor('document.querySelector(".lookout-drag").style.backgroundImage'), "一周分の絵を出す");
    check(await page.evaluate(`(async () => {
      const image = new Image();
      image.src = getComputedStyle(document.querySelector(".lookout-drag")).backgroundImage.slice(5, -2);
      await image.decode();
      return image.naturalWidth === 6144 && image.naturalHeight === 1024;
    })()`), "一周分の絵を読み込めた");
  }
  const key = async (code: string) => {
    for (const type of ["keyDown", "keyUp"]) await page.send("Input.dispatchKeyEvent", { type, key: code, code });
  };
  for (const side of ["Left", "Right"]) {
    const yaw = side === "Left" ? 135 : 180;
    await page.click(`.lookout-controls [aria-label="${side === "Left" ? "左" : "右"}へ45度"]`);
    check(await page.waitFor(`lookoutYaw() === ${yaw}`), `ボタンで ${yaw} 度を向く`);
  }
  for (const [code, yaw] of [["ArrowRight", 225], ["ArrowLeft", 180]] as const) {
    await key(code);
    check(await page.waitFor(`lookoutYaw() === ${yaw}`), `${code} で ${yaw} 度を向く`);
  }
  if (is3D) for (const [width, height, calls, triangles] of [[844, 390, 140, 1_300_000], [390, 844, 100, 650_000]] as const) {
    await page.resize({ width, height, deviceScaleFactor: 3, mobile: true });
    await sleep(400);
    for (let i = 1; i <= 8; i++) {
      const yaw = (180 + i * 45) % 360;
      await key("ArrowRight");
      check(await page.waitFor(`lookoutYaw() === ${yaw}`), `${width}×${height} で ${yaw} 度を向く`);
      const drawn = await page.evaluate<{ calls: number; triangles: number }>("town3d.info()");
      check(drawn.calls <= calls && drawn.triangles <= triangles, `${width}×${height} の ${yaw} 度で、描く量が ${calls} 回・${triangles / 10000} 万個まで`, drawn);
    }
  }
  const sent = page.movesSent;
  await key("ArrowDown");
  await page.drag({ x: 130, y: 400 }, { x: 230, y: 400 });
  check(await page.waitFor("lookoutYaw() < 180"), "右になぞると左を向く");
  check(!await page.next("moved", 1000, m => m.memberId === me.id) && sent === page.movesSent, "下キーとなぞる操作では歩かない");
  await grow(5);
  check(await page.waitFor("lookoutYaw() < 180 && (!window.town3d || townWorld.ready() !== null)"), "5 段になっても眺めを保つ");
  await greeting(page, async () => {
    for (const [width, height] of [[844, 390], [390, 844]] as const) {
      await page.resize({ width, height, deviceScaleFactor: 3, mobile: true });
      await sleep(400);
      check(await page.evaluate(`(() => {
        const rect = s => document.querySelector(s).getBoundingClientRect();
        const bar = rect(".lookout-controls"), lines = rect(".lookout-lines");
        return bar.width && !rect("#turn").width && bar.bottom <= rect("#talk").top &&
          Math.max(lines.right, bar.right) < rect("#minimap").left &&
          lines.bottom <= bar.top && lines.top > Math.max(rect("#online").bottom, rect("#toast").bottom);
      })()`), `${width}×${height} で欄や地図に重ならない`);
      await photo("top-" + width, width, height);
    }
  });
  await down();
  if (is3D) {
    const memory = () => page.evaluate<{ geometries: number; textures: number }>("town3d.memory()");
    const before = await memory();
    for (let i = 0; i < 10; i++) {
      await up();
      await down();
    }
    const after = await memory();
    check(after.geometries <= before.geometries && after.textures <= before.textures, "10 往復で GPU の形と絵が増えない", { before, after });
  }
  await step(4, 2, "belfry");
  await step(1, 2, "belfry");
  await step(1, 5, "belfry");
  await step(1, 8, "belfry");
  await step(4, 9, "town", front);
  // 2D で null になるのは、5 段の鐘楼を描いたあとだけ。描く前は undefined。
  check(await page.waitFor("window.plazaOnScreen()?.facility === null"), "建ち終わった鐘楼には、段の札を出さない");
  await photo("done");
  if (is3D) check(await outside() === original, "町の霧・画角・回した数が戻る");
}

addMembers([me, guest]);
try {
  const response = await fetch(`${worker}/auth/me/activity`, {
    method: "POST", headers: { Cookie: `${SESSION_COOKIE}=${session}`, "Content-Type": "application/json" },
    body: JSON.stringify({ optIn: true }),
  });
  check(response.ok, "仮のメンバーが活動を読む設定にする");
  await ahead();
  await withTownChrome("check-belfry", screen);
} finally {
  removeMembers([me, guest]);
}
