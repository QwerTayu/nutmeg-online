import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { findPath } from "../client/src/path.ts";
import { Page, withChrome } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { addMembers, localD1, removeMembers } from "./local-d1.ts";
import { Peer, check, sleep } from "./peer.ts";
import { fakeEvent, postWebhook } from "./webhook.ts";
import { OUTDOOR } from "./town.ts";
const WORKER_URL = process.env.GROW_WORKER_URL ?? "http://127.0.0.1:8787";
const WS_URL = WORKER_URL.replace(/^http/, "ws");
const PAGE_URL = process.env.GROW_URL ?? "http://localhost:5173";
const town = freshTown();
const m = { id: freshMemberId(), login: "octocat", name: "旅人" };
const shots = process.env.WORKSHOP_SHOTS;

async function screen(port: number, x: number, y: number) {
  const peer = await Peer.connect(WS_URL, m.name, m.id, { town });
  const from = (await peer.next("snapshot")).members.find((presence) => presence.memberId === m.id)?.motion.path[0];
  const path = from && findPath(OUTDOOR, from, {x,y});
  check(path != null, "撮影地点まで歩ける", { from });
  peer.send({ t: "move", map: OUTDOOR.id, path });
  await peer.next("moved", (message) => message.memberId === m.id);
  await peer.close();
  const page = await Page.open(port);
  await page.loading(() => page.send("Page.navigate", { url: PAGE_URL }));
  const session = signedSession({ memberId: m.id, login: m.login, name: m.name });
  for (const [name, value] of [[SESSION_COOKIE, session], [DEV_TOWN_COOKIE, town]] as const) {
    await page.send("Network.setCookie", { name, value, url: PAGE_URL, httpOnly: true, sameSite: "Lax" });
  }
  await page.loading(() => page.send("Page.reload"));
  assert(await page.waitFor("!!window.whereAmI?.()"));
  await sleep(600);
  return page;
}

async function run(port: number) {
  const observer = await Peer.connect(WS_URL, "確認", freshMemberId(), { town });
  await observer.next("snapshot");
  let page = await screen(port, 20, 20);
  const capture = async (stage: number) => {
    if (!shots) return;
    assert(await page.waitFor(`window.plazaOnScreen()?.facility.label === "鐘楼 ${stage}/5"`));
    await sleep(1000);
    await page.screenshot(`${shots}/tower-${stage}.png`);
  };
  await capture(0);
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
execFileSync(process.execPath, [path("./guilds.ts"), path("../guilds.example.json")]);
try {
  addMembers([m]);
  localD1(`UPDATE members SET settings_confirmed=1, activity_opt_in=1, opted_in_at=1 WHERE github_id=${Number(m.id)}`);
  await withChrome("workshops", run);
} finally {
  localD1("DELETE FROM guild_repositories; DELETE FROM guilds");
  removeMembers([m]);
}
