import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { findPath } from "../client/src/path.ts";
import { is3D, selectTown, Page, withTownChrome } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { addMembers, localD1, removeMembers } from "./local-d1.ts";
import { Peer, check, sleep } from "./peer.ts";
import { fakeEvent, postWebhook } from "./webhook.ts";
import { mapOf, withBuildings, workshopId } from "../shared/src/town-map.ts";
import { OUTDOOR, TOWN } from "./town.ts";

const townPage = selectTown();
const WORKER_URL = process.env.GROW_WORKER_URL ?? "http://127.0.0.1:8787";
const WS_URL = WORKER_URL.replace(/^http/, "ws");
const PAGE_URL = process.env.GROW_URL ?? "http://localhost:5173";
const town = freshTown();
const m = { id: freshMemberId(), login: "octocat", name: "旅人" };
const visitor = { id: freshMemberId(), login: "example", name: "見学" };
const shots = process.env.WORKSHOP_SHOTS;

async function screen(port: number, x: number, y: number, member = m) {
  const peer = await Peer.connect(WS_URL, member.name, member.id, { town });
  const snapshot = await peer.next("snapshot");
  const map = mapOf(withBuildings(TOWN, snapshot.facility.stage, snapshot.workshops), OUTDOOR.id);
  const from = snapshot.members.find((presence) => presence.memberId === member.id)?.motion.path[0];
  const path = from && findPath(map, from, {x,y});
  check(path != null, "撮影地点まで歩ける", { from });
  peer.send({ t: "move", map: OUTDOOR.id, path });
  await peer.next("moved", (message) => message.memberId === member.id);
  await peer.close();
  const page = await Page.open(port);
  const session = signedSession({ memberId: member.id, login: member.login, name: member.name });
  for (const [name, value] of [[SESSION_COOKIE, session], [DEV_TOWN_COOKIE, town]] as const) {
    await page.send("Network.setCookie", { name, value, url: PAGE_URL, httpOnly: true, sameSite: "Lax" });
  }
  await page.loading(() => page.send("Page.navigate", { url: townPage(PAGE_URL) }));
  await page.townReady();
  assert(await page.waitFor("!!window.whereAmI?.()"));
  return Object.assign(page, { memberId: member.id });
}

// 画面に見えているマスを押して歩く。部屋は画面より広いので、遠いマスへは、途中のマスを挟んで呼ぶ。
async function go(page: Awaited<ReturnType<typeof screen>>, x: number, y: number, map: string, tx = x, ty = y) {
  // 部屋の中のマスは、右下の小さい地図の下に来ることがある。出口のほかは、小さい地図を押さずに通す。
  if (tx === x && ty === y) await page.evaluate('document.querySelector("#minimap").style.pointerEvents = "none"');
  await page.tap(await page.evaluate<{x: number; y: number}>(`window.tileOnScreen({x:${x},y:${y}})`));
  await page.evaluate('document.querySelector("#minimap").style.pointerEvents = ""');
  check(await page.waitFor(`window.whereAmI()?.map === "${map}" && window.whereAmI().tile.x === ${tx} && window.whereAmI().tile.y === ${ty}`, 6000),
    `${map} の ${tx},${ty} に着く`, await page.evaluate("window.whereAmI()"));
  await page.townReady();
  assert(await page.atTile(page.memberId, { x: tx, y: ty }));
}

async function shot(page: Page, name: string) {
  if (shots) await page.screenshot(`${shots}/${name}.png`);
}

async function buildOnSite(port: number, second: number) {
  const dir = process.env.EMPTY_LOT_SHOTS;
  if (dir) {
    const cape = await screen(port, 44, 42);
    await cape.screenshot(dir + "/lighthouse.png");
  }
  const page = await screen(port, 44, 30);
  const other = await screen(second, 44, 31, visitor);
  if (dir) {
    await page.screenshot(dir + "/site.png");
    await page.click("#minimap");
    await sleep(300);
    await page.screenshot(dir + "/map.png");
    await page.click("#map-close");
  }
  await page.tap(await page.evaluate<{x: number; y: number}>("window.tileOnScreen({x:47,y:30})"));
  await sleep(420);
  if (dir) await page.screenshot(dir + "/walking.png");
  check(await page.waitFor("window.whereAmI().tile.x === 47 && window.whereAmI().tile.y === 30"), "空き区画を通る道を町が受ける");
  assert(await page.atTile(m.id, { x: 47, y: 30 }));
  await go(page, 45, 30, OUTDOOR.id);
  execFileSync(process.execPath, [path("./guilds.ts"), path("../guilds.example.json")]);
  const reload = await Peer.connect(WS_URL, "確認", freshMemberId(), { town });
  await reload.next("snapshot");
  check(await page.waitFor("window.workshopSigns().length === 3 && window.whereAmI().tile.x === 45 && window.whereAmI().tile.y === 29"),
    "工房が建つと隣のマスに移る");
  check(await other.atTile(m.id, { x: 45, y: 29 }), "別の画面でも同じマスに移る");
  await reload.close();
}

async function run(port: number, second: number) {
  const observer = (await Peer.connect(WS_URL, "確認", freshMemberId(), { town })).stay();
  await observer.next("snapshot");
  let page = await screen(port, 20, 20);
  const capture = async (stage: number) => {
    if (!shots) return;
    assert(await page.waitFor(`window.plazaOnScreen()?.facility${stage === 5 ? " === null" : `?.label === "鐘楼 ${stage}/5"`}`));
    await sleep(1000);
    await page.screenshot(`${shots}/tower-${stage}.png`);
  };
  await capture(0);
  const inside = await screen(second, 46, 33, visitor);
  await inside.click("#minimap");
  await shot(inside, "guide");
  await inside.click("#map-close");
  const shop = workshopId(4);
  await go(inside, 46, 32, shop, 9, 10);
  // 3D では手前の段の 4 マス先が画面の外に出るので、通路を経由する。
  if (is3D) await go(inside, 7, 11, shop);
  await go(inside, 5, 11, shop);
  await shot(inside, "inside-1");
  await inside.click("#minimap");
  await shot(inside, "guide-inside");
  await inside.click("#map-close");
  check(await page.waitFor(`!window.avatarsOnScreen().some(a => a.memberId === "${visitor.id}") &&
    [...document.querySelectorAll("#chart button")].some(d => d.ariaLabel === "見学" && d.style.left === "93%" && d.style.top === "65%") &&
    document.querySelector("#map-list").textContent.includes("青葉の工房の中")`), "外からは丸が消え、地図の点が扉に出る");
  await go(inside, 8, 10, shop);
  await go(inside, 9, 11, OUTDOOR.id, 46, 33);
  await go(inside, 46, 32, shop, 9, 10);
  const probe = await Peer.connect(WS_URL, visitor.name, visitor.id, { town });
  const state = await probe.next("snapshot");
  assert.equal(state.members.find(p => p.memberId === visitor.id)?.map, shop);
  probe.send({ t: "move", map: shop, path: [{x:9,y:10},{x:10,y:10},{x:11,y:10},{x:11,y:11},{x:12,y:11}] });
  await assert.rejects(probe.next("moved", msg => msg.memberId === visitor.id, 500), /届かない/);
  check(await probe.ping(), "1 段目では展示室への道を断る");
  await probe.close();
  await inside.loading(() => inside.send("Page.reload"));
  await inside.townReady();
  assert(await inside.waitFor('window.whereAmI?.()?.map === "workshop-4"'));
  const pj = "octocat/Hello-World";
  const b = "octocat/Spoon-Knife";
  const repos = ["octocat/example","octocat/other",pj,pj,pj,pj,b,b,b,b];
  for (const [i, repo] of repos.entries()) {
    const event = fakeEvent("merged", { id: Number(m.id), login: m.login }, Date.now());
    const body = JSON.stringify({ ...JSON.parse(event.body), repository: { full_name: repo } });
    const request = { event: event.event, body, town };
    const sent = await postWebhook(request);
    assert.equal(sent.status, 202);
    const step = await observer.next("grew");
    assert.equal(step.facility.stage * 10 + step.facility.progress, (i+1)*5);
    const built = Math.min(20, Math.max(0, (i-1)*5));
    assert.deepEqual(step.workshops.map(s => s.plot), [4,6,8]);
    assert.deepEqual(step.workshops.map(s => s.built), [built,Math.max(0,(i-5)*5),0]);
    if (i === 1) check(true, "TM と対応のない活動は鐘楼だけに積む");
    if (i === 2) {
      assert.equal((await postWebhook({...request, deliveryId: sent.deliveryId})).status, 202);
      const late = await Peer.connect(WS_URL, "再読込", freshMemberId(), { town });
      const state = await late.next("snapshot");
      check(state.workshops[0]?.built === 5 && state.facility.progress === 5 && state.facility.stage === 1, "再配達で二重に積まない");
      await late.close();
    }
    if (i === 3 || i === 5) {
      const stage = i === 3 ? 2 : 3;
      assert.equal(step.workshops[0]?.stage, stage);
      check(step.headline && await page.waitFor(`!document.querySelector("#toast").hidden && document.querySelector("#toast").textContent.includes("青葉の工房が ${stage} 段")`), `工房の ${stage} 段目の速報が出る`);
      await capture(stage);
      check(await inside.waitFor(`window.workshopSigns().some(([name, level]) => name === "青葉" && level === ${stage})`),
        `室内の画面にも工房の ${stage} 段目が反映される`);
      if (stage === 2) {
        await shot(inside, "workshop-16");
        if (is3D) await go(inside, 11, 11, shop);
        await go(inside, 13, 11, shop);
      } else await go(inside, 14, 9, shop);
      await shot(inside, "inside-" + stage);
      if (stage === 3) {
        await inside.loading(() => inside.send("Page.reload"));
        await inside.townReady();
        check(await inside.waitFor('window.whereAmI?.()?.map === "workshop-4" && window.whereAmI().tile.y === 9'), "開き直しても展示室にいる");
        await go(inside, 12, 11, shop);
        await go(inside, 9, 11, OUTDOOR.id, 46, 33);
        await go(inside, 44, 37, OUTDOOR.id);
        await go(inside, 46, 40, workshopId(8), 9, 5);
        check(await inside.waitFor('window.workshopSigns().some(([name, stage]) => name === "小麦" && stage === 1)'), "TM は増築しない");
        await shot(inside, "workshop-8");
        if (is3D) await go(inside, 7, 6, workshopId(8));
        await go(inside, 5, 6, workshopId(8));
        await go(inside, 3, 6, workshopId(8));
      }
    }
    if (i === 7) {
      page = await screen(port, 45, 37);
      const signs = JSON.stringify([["青葉",3],["空",2],["小麦",1]]);
      check(await page.waitFor(`JSON.stringify(window.workshopSigns()) === ${JSON.stringify(signs)}`), "開き直しても工房の札と段が残る");
      if (shots) await page.screenshot(shots + "/street.png");
    }
  }
  if (shots) {
    page = await screen(port, 20, 20);
    await capture(5);
  }
  await observer.close();
}

assert(!localD1("SELECT plot FROM guilds LIMIT 1")[0]?.length, "ギルドが空の手元の D1 で試してください");
const path = (file: string) => fileURLToPath(new URL(file, import.meta.url));
try {
  addMembers([m, visitor]);
  localD1(`UPDATE members SET settings_confirmed=1, activity_opt_in=1, opted_in_at=1 WHERE github_id IN (${Number(m.id)},${Number(visitor.id)})`);
  await withTownChrome("site", port => withTownChrome("neighbor", second => buildOnSite(port, second)));
  await withTownChrome("workshops", port => withTownChrome("inside", second => run(port, second)));
} finally {
  localD1("DELETE FROM guild_repositories; DELETE FROM guilds");
  removeMembers([m, visitor]);
}
