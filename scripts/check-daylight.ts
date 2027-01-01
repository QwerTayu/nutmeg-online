import { mkdirSync } from "node:fs";
import type { MapId, Tile } from "@nutmeg/shared";
import { findPath } from "../client/src/path.ts";
import { DAYLIGHT } from "../shared/src/design-tokens.ts";
import { walkEndsAt } from "../shared/src/motion.ts";
import { mapOf, withBuildings } from "../shared/src/town-map.ts";
import { Page, is3D, selectTown, townAt, withTownChrome } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { addMembers, removeMembers } from "./local-d1.ts";
import { Peer, check, sleep } from "./peer.ts";
import { OUTDOOR, TOWN } from "./town.ts";
import { fakeEvent, postWebhook } from "./webhook.ts";

// 3D の町が、時刻の光で描かれるか。URL の ?at= で時刻を決め、塗ってある色と明るさを、design-tokens の値と比べる。

selectTown();
if (!is3D) throw new Error("check:daylight は 3D の町だけを見る");
const url = process.env.DAYLIGHT_URL ?? "http://localhost:5173";
const worker = process.env.GROW_WORKER_URL ?? "http://127.0.0.1:8787";
const shots = process.env.DAYLIGHT_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

// 冬至のころの、光が混ざっていない時刻（日本時間）。
const TIMES = { morning: "2026-12-21T07:05", day: "2026-12-21T12:00", dusk: "2026-12-21T16:20", night: "2026-12-21T22:00" } as const;
type Time = keyof typeof TIMES;
const ALL: readonly Time[] = ["morning", "day", "dusk", "night"], ENDS: readonly Time[] = ["day", "night"];

// 見晴らし台に上がれる段まで、鐘楼を育てた町で見る。
const STAGE = 4, town = freshTown(), layout = withBuildings(TOWN, STAGE, []);
const doorTo = (from: MapId, to: string) => mapOf(layout, from).doors.find(door => door.to.map === to)!;
// 船着場から歩く先。建物の中は、扉のマスまで歩いてから、中を歩く。
type Leg = readonly [map: MapId, to: Tile];
const indoors = (hall: string, to: Tile): Leg[] => {
  const door = doorTo(OUTDOOR.id, hall);
  return [[OUTDOOR.id, door.tile], [door.to.map, to]];
};
const PLACES: readonly { readonly name: string; readonly legs: readonly Leg[]; readonly times: readonly Time[] }[] = [
  { name: "plaza", legs: [[OUTDOOR.id, { x: 30, y: 27 }]], times: ALL },
  { name: "port", legs: [[OUTDOOR.id, { x: 28, y: 43 }]], times: ALL },
  { name: "library", legs: indoors("library", { x: 8, y: 4 }), times: ENDS },
  { name: "tavern", legs: indoors("tavern", { x: 8, y: 10 }), times: ENDS },
  { name: "lookout", legs: indoors("belfry", { x: 8, y: 1 }), times: ENDS },
];

const connect = (name: string, id: string) => Peer.connect(worker.replace(/^http/, "ws"), name, id, { town });

// 画面を開く前に、見る場所まで歩かせておく。
async function ahead(id: string, legs: readonly Leg[]): Promise<void> {
  const peer = await connect("旅人", id);
  try {
    const snapshot = await peer.next("snapshot");
    let from = snapshot.members.find(m => m.memberId === id)!.motion.path[0]!;
    for (const [map, to] of legs) {
      const path = findPath(mapOf(layout, map), from, to);
      check(path !== null, `${map} の (${to.x}, ${to.y}) まで道がある`);
      peer.send({ t: "move", map, path });
      const { motion } = await peer.next("moved", m => m.memberId === id);
      await sleep(walkEndsAt(motion) - peer.serverNow() + 200);
      from = mapOf(layout, map).doors.find(({ tile }) => tile.x === to.x && tile.y === to.y)?.to.tile ?? to;
    }
  } finally {
    await peer.close();
  }
}

async function grow(): Promise<void> {
  const me = { id: freshMemberId(), login: "test-daylight", name: "旅人" };
  addMembers([me]);
  try {
    const Cookie = `${SESSION_COOKIE}=${signedSession({ memberId: me.id, login: me.login, name: me.name })}`;
    const response = await fetch(`${worker}/auth/me/activity`, { method: "POST", headers: { Cookie, "Content-Type": "application/json" }, body: JSON.stringify({ optIn: true }) });
    check(response.ok, "仮のメンバーが活動を読む設定にする");
    const peer = await connect(me.name, me.id);
    try {
      await peer.next("snapshot");
      let stage = 0;
      // 1 段に、マージが 2 つ要る。
      for (let i = 0; i < STAGE * 2; i++) {
        const event = fakeEvent("merged", { id: Number(me.id), login: me.login }, Date.now() + 60_000);
        check((await postWebhook({ ...event, town })).status === 202, "マージで資源を積む");
        stage = (await peer.next("grew")).facility.stage;
      }
      check(stage === STAGE, `鐘楼が ${STAGE} 段になる`, stage);
    } finally {
      await peer.close();
    }
  } finally {
    removeMembers([me]);
  }
}

type Sky = { back: string | null; fog: string | null; dome?: string; clouds?: string };
type Glow = { pane: number; halo: number; pool: number };
type Room = { light: { glass: string; glow: number } } | null;

async function look(port: number, { name, times }: (typeof PLACES)[number], session: string): Promise<void> {
  const page = await Page.open(port);
  for (const [cookie, value] of [[SESSION_COOKIE, session], [DEV_TOWN_COOKIE, town]] as const)
    await page.send("Network.setCookie", { name: cookie, value, url, httpOnly: true, sameSite: "Lax" });
  const fits = async (what: string, most: { calls: number; triangles: number }) => {
    const { calls, triangles } = await page.evaluate<{ calls: number; triangles: number }>("(({ calls, triangles }) => ({ calls, triangles }))(town3d.info())");
    check(calls <= most.calls && triangles <= most.triangles, `${what}: 描くのは ${calls} 回・${triangles} 三角形`, most);
  };
  const photo = async (time: Time, width = 390, height = 844) => {
    if (shots) await page.screenshot(`${shots}/daylight-${name}${width > height ? "-wide" : ""}-${time}.png`, width, height);
  };
  const fogs = new Set<string | null>(), glows: number[] = [];
  for (const time of times) {
    const what = `${name} ${TIMES[time]}`, mid = DAYLIGHT[time].mid.slice(1), { pane, lamp } = DAYLIGHT[time];
    await page.loading(() => page.send("Page.navigate", { url: townAt(url, TIMES[time]) }));
    if (name === "lookout") check(await page.waitFor("window.lookoutYaw?.() === 180 && townWorld.ready() !== null", 60_000), `${what}: 見晴らし台に立つ`);
    else await page.townReady();
    // 影の絵と、半透明にした物が落ち着くまで。
    await sleep(1500);
    const sky = await page.evaluate<Sky>("town3d.sky()"), glow = await page.evaluate<Glow>("townWorld.glow()"), room = await page.evaluate<Room>("town3d.room()");
    check(glow.pane === pane && glow.halo > 0 === lamp > 0 && glow.pool > 0 === lamp > 0, `${what}: 窓の灯りと街灯が、時刻どおりにともる`, glow);
    if (name === "lookout") {
      check(sky.dome === mid && (sky.clouds === "ffffff") === (time === "day"), `${what}: 空と雲が、時刻どおりの色になる`, sky);
      fogs.add(sky.fog);
      for (const [width, height, calls, triangles] of [[844, 390, 140, 1_300_000], [390, 844, 100, 650_000]] as const) {
        await page.resize({ width, height, deviceScaleFactor: 3, mobile: true });
        await sleep(600);
        await fits(`${what} ${width}×${height}`, { calls, triangles });
        await photo(time, width, height);
      }
    } else if (room === null) {
      check(name === "plaza" || name === "port", `${what}: 部屋の中にいる`);
      check(sky.back === mid, `${what}: 空が、時刻どおりの色になる`, sky);
      fogs.add(sky.fog);
      await fits(what, { calls: 100, triangles: 550_000 });
      await photo(time);
    } else {
      check(room.light.glass === mid, `${what}: 窓の外が、時刻どおりの色になる`, room.light);
      glows.push(room.light.glow);
      await photo(time);
    }
  }
  if (glows.length > 0) check(glows.length === times.length && glows[1]! > glows[0]!, `${name}: 夜は、部屋の灯りが昼より明るい`, glows);
  else check(fogs.size === times.length, `${name}: 霧の色が、時刻ごとに違う`, [...fogs]);
}

await grow();
for (const place of PLACES) {
  const id = freshMemberId();
  await ahead(id, place.legs);
  await withTownChrome("check-daylight", port => look(port, place, signedSession({ memberId: id, login: "octocat", name: "旅人" })));
}
