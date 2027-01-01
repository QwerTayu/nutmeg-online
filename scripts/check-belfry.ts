import { mkdirSync } from "node:fs";
import type { Tile } from "@nutmeg/shared";
import { findPath } from "../client/src/path.ts";
import { walkEndsAt } from "../shared/src/motion.ts";
import { Page, is3D, selectTown, withTownChrome } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { addMembers, removeMembers } from "./local-d1.ts";
import { Peer, check, sleep } from "./peer.ts";
import { OUTDOOR } from "./town.ts";
import { fakeEvent, postWebhook } from "./webhook.ts";

const townPage = selectTown(), town = freshTown();
const url = process.env.BELFRY_URL ?? "http://localhost:5173";
const worker = process.env.GROW_WORKER_URL ?? "http://127.0.0.1:8787";
const shots = process.env.BELFRY_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const me = { id: freshMemberId(), login: "test-belfry", name: "旅人" };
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

async function screen(port: number) {
  const page = await Page.open(port);
  for (const [name, value] of [[SESSION_COOKIE, session], [DEV_TOWN_COOKIE, town]] as const)
    await page.send("Network.setCookie", { name, value, url, httpOnly: true, sameSite: "Lax" });
  await page.loading(() => page.send("Page.navigate", { url: townPage(url) }));
  check(await page.waitFor('document.querySelector("#welcome").open'), "初回の設定が開く");
  await page.click("#enter");
  await page.townReady();
  check(await page.atTile(me.id, front), "鐘楼の前に立つ");

  const photo = async (name: string) => { if (shots) await page.screenshot(`${shots}/belfry-${is3D ? "3d" : "2d"}-${name}.png`); };
  const tap = async (tile: Tile) => page.tap(await page.evaluate<Tile>(`window.tileOnScreen(${JSON.stringify(tile)})`));
  const grow = async (stage: number) => {
    for (let i = 0; i < 2; i++) {
      const event = fakeEvent("merged", { id: Number(me.id), login: me.login }, Date.now() + 60000);
      check((await postWebhook({ ...event, town })).status === 202, "マージで資源を積む");
      const grew = await page.next("grew");
      check(grew?.facility.stage === stage - 1 + i, "同じ画面に段の数が届く", grew);
    }
    await page.townReady();
  };
  for (let stage = 1; stage <= 3; stage++) await grow(stage);
  await tap(door);
  check(!await page.next("moved", 1000, m => m.memberId === me.id) && await page.atTile(me.id, front), "3 段では入れない");
  await grow(4);
  await photo("door");

  const step = async (x: number, y: number, map: string, to: Tile = { x, y }) => {
    await tap({ x, y });
    const moved = await page.next("moved", 3000, m => m.memberId === me.id);
    const end = moved?.motion.path.at(-1);
    check(end?.x === x && end.y === y, `押したマス (${x}, ${y}) まで歩く`, end);
    check(await page.waitFor(`window.whereAmI()?.map === "${map}"`, 10000), `${map} にいる`);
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
  await step(8, 1, "belfry-top", { x: 0, y: 0 });
  await step(0, 1, "belfry", { x: 8, y: 2 });
  await step(4, 2, "belfry");
  await step(1, 2, "belfry");
  await step(1, 5, "belfry");
  await step(1, 8, "belfry");
  await step(4, 9, "town", front);
}

addMembers([me]);
try {
  const response = await fetch(`${worker}/auth/me/activity`, {
    method: "POST", headers: { Cookie: `${SESSION_COOKIE}=${session}`, "Content-Type": "application/json" },
    body: JSON.stringify({ optIn: true }),
  });
  check(response.ok, "仮のメンバーが活動を読む設定にする");
  await ahead();
  await withTownChrome("check-belfry", screen);
} finally {
  removeMembers([me]);
}
