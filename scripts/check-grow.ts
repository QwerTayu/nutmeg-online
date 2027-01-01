import type { PlazaOnScreen } from "../client/src/town-screen.ts";
import type { Facility, ServerMessage, Tile, TileRect } from "@nutmeg/shared";
import { findPath } from "../client/src/path.ts";
import { type AvatarOnScreen, is3D, selectTown, Page, tappable, TIMEOUT_MS, type View, withTownChrome } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { type LocalMember as Member, addMembers, localD1, removeMembers } from "./local-d1.ts";
import { type MessageOf, Peer, check, sleep } from "./peer.ts";
import { type Actor, type FakeKind, fakeEvent, postWebhook } from "./webhook.ts";
import { OUTDOOR, TOWN } from "./town.ts";

const townPage = selectTown();

// 段階 4 の終わりの条件（希望した人が PR をマージすると、町にいる人の画面で設備の段が上がり、速報が出る。
// 希望していない人の活動は数えない）を、署名した偽の webhook で確かめる。サーバーの受け持ちは仮のメンバーの WebSocket で、
// 画面（鐘楼・モニター・上に出る速報・右上のメニュー）はヘッドレスの Chrome で確かめる。
// 手元の町の鐘楼を建て終えないように、走らせるたびに新しい町（dev-session.ts の freshTown）で確かめる。
// 仮のメンバーは D1 に足し、終わったら消す。

const WORKER_URL = process.env.GROW_WORKER_URL ?? "http://127.0.0.1:8787";
const WS_URL = WORKER_URL.replace(/^http/, "ws");
const PAGE_URL = process.env.GROW_URL ?? "http://localhost:5173";
// となりの 2 人の吹き出しと、上に出た速報が映った画面を PNG にして書く場所。入れたときだけ書く。
const GROW_SCREENSHOT = process.env.GROW_SCREENSHOT;
// 鐘楼とモニターだけが映った画面を PNG にして書く場所。入れたときだけ書く。
const PLAZA_SCREENSHOT = process.env.PLAZA_SCREENSHOT;
// 流れなかったことを確かめるときに待つ長さ。Worker は町に知らせ終わってから 202 を返すので、届くならこれより早く届く。
const QUIET_MS = 500;
const MINUTE_MS = 60_000;
// 画面の上に出る速報が見えている長さの見込み（client/src/toast.ts）。
const TOAST_MIN_MS = 3000;
const TOAST_MAX_MS = 6000;
// 鐘楼とモニターがどちらも映る、広場のマス。鐘楼とモニターの 2 マス下。
const PLAZA_VIEWPOINT: Tile = { x: 20, y: 20 };

type Setting = { readonly optedInAt: number | null; readonly org: string };

function member(login: string, name: string): Member {
  return { id: freshMemberId(), login, name };
}

function actor(m: Member, bot = false): Actor {
  return { id: Number(m.id), login: m.login, bot };
}

// その人のログインの Cookie で、活動を読む希望を読む（optIn を渡すと、切り替える）。
async function setting(m: Member | null, optIn?: boolean, body?: string): Promise<{ status: number; setting: Setting | null }> {
  const headers: Record<string, string> = {};
  if (m !== null) headers.Cookie = `${SESSION_COOKIE}=${signedSession({ memberId: m.id, login: m.login, name: m.name })}`;
  const init: RequestInit =
    optIn === undefined && body === undefined
      ? { headers }
      : {
          method: "POST",
          headers: { ...headers, "Content-Type": body === undefined ? "application/json" : "application/x-www-form-urlencoded" },
          body: body ?? JSON.stringify({ optIn }),
        };
  const response = await fetch(`${WORKER_URL}/auth/me/activity`, init);
  return { status: response.status, setting: response.ok ? ((await response.json()) as Setting) : null };
}

async function send(kind: FakeKind, who: Actor, at: number, town: string, deliveryId?: string) {
  const { event, body } = fakeEvent(kind, who, at);
  const sent = await postWebhook({ event, body, town, ...(deliveryId === undefined ? {} : { deliveryId }) });
  return { ...sent, event, body };
}

const isGrew = (message: ServerMessage) => message.t === "grew";

// 2 人の画面に、同じ grew が届いたか。届いたものを返す。
async function grewAtBoth(a: Peer, b: Peer): Promise<{ atA: MessageOf<"grew">; atB: MessageOf<"grew"> }> {
  return { atA: await a.next("grew"), atB: await b.next("grew") };
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

async function nothingGrew(label: string, sent: { status: number }, ...peers: Peer[]): Promise<void> {
  await sleep(QUIET_MS);
  check(sent.status === 202 && !peers.some((peer) => peer.has(isGrew)), label, { status: sent.status });
}

// 1 つの町で、希望の切り替えと、数える活動・数えない活動を確かめる。終わったときの鐘楼は 15 資源（1/5、次の段まで 5/10）。
// いちばん新しい速報の文を返す。
async function counting(town: string, a: Member, c: Member): Promise<string> {
  const o = await Peer.connect(WS_URL, "テスト 見る人 O", freshMemberId(), { town });
  const first = await o.next("snapshot");
  check(
    same(first.facility, { stage: 0, progress: 0 }) && first.news.length === 0,
    "新しい町の snapshot には、鐘楼が 0/5 で、速報がない",
    { facility: first.facility, news: first.news },
  );
  const p = await Peer.connect(WS_URL, "テスト 見る人 P", freshMemberId(), { town });
  await p.next("snapshot");

  const anonymous = await setting(null);
  check(anonymous.status === 401, "ログインの Cookie がなければ、/auth/me/activity は 401", anonymous);
  const stranger = member(`test-grow-${freshMemberId()}`, "テスト D1 にいない人");
  const [strangerRead, strangerWrite] = [await setting(stranger), await setting(stranger, true)];
  check(
    strangerRead.status === 404 && strangerWrite.status === 404,
    "D1 の members にいない人（GitHub を通らない仮のメンバー）は、読むのも切り替えるのも 404",
    { read: strangerRead.status, write: strangerWrite.status },
  );
  const initial = await setting(a);
  check(initial.status === 200 && initial.setting?.optedInAt === null, "活動を読む希望は、初めはオフ", initial);
  check(initial.setting?.org === "nutfes", "何を読むかを伝えるために、読む Organization の名前を返す", initial.setting);

  await nothingGrew("希望していない A の PR がマージされても、町は育たない", await send("merged", actor(a), Date.now(), town), o, p);

  const formPost = await setting(a, undefined, "optIn=true");
  check(formPost.status === 400, "フォームの形で送った切り替えは断る（JSON だけを受ける）", formPost);
  const before = Date.now();
  const on = await setting(a, true);
  const optedInAt = on.setting?.optedInAt ?? null;
  check(
    on.status === 200 && optedInAt !== null && optedInAt >= before && optedInAt <= Date.now(),
    "オンにすると、オンにした時刻が入る",
    { before, on },
  );
  const again = await setting(a, true);
  check(again.setting?.optedInAt === optedInAt, "オンのままもう一度オンにしても、オンにした時刻は変わらない", again);
  check((await setting(a)).setting?.optedInAt === optedInAt, "オンにしたことは、読み直しても残っている");

  // ここから送る活動の時刻は、オンにした 1 分後にする（GitHub の push の時刻は秒で、すぐに送ると、オンにした時刻より前になりうる）。
  const later = optedInAt + MINUTE_MS;
  await send("merged", actor(a), later, town);
  const half = await grewAtBoth(o, p);
  check(
    same(half.atA, half.atB) &&
      same(half.atA.facility, { stage: 0, progress: 5 }) &&
      half.atA.news.text === "テスト A さんの PR がマージされ、鐘楼に資源が 5 届いた（次の段まで 5/10）",
    "希望した A の PR がマージされると、町にいる 2 人に同じ grew が届き、鐘楼に 5 資源積まれる",
    half,
  );
  const second = await send("merged", actor(a), later, town);
  const built = await grewAtBoth(o, p);
  check(
    same(built.atA, built.atB) &&
      same(built.atA.facility, { stage: 1, progress: 0 }) &&
      built.atA.news.text === "テスト A さんの PR がマージされ、鐘楼が 1 段建った（1/5）",
    "もう 1 件マージされると、鐘楼が 1 段建ち（1/5）、町にいる 2 人に速報が出る",
    built,
  );

  const redelivered = await postWebhook({ event: second.event, body: second.body, deliveryId: second.deliveryId, town });
  await nothingGrew("同じ配達（X-GitHub-Delivery）を送り直しても、町は育たない", redelivered, o, p);
  await nothingGrew(
    "オンにした時刻より前の活動は、あとから届いても数えない",
    await send("merged", actor(a), optedInAt - MINUTE_MS, town),
    o,
    p,
  );
  await nothingGrew("D1 にいない人の活動は数えない", await send("push", { id: Number(freshMemberId()), login: "test-unknown" }, later, town), o, p);

  await setting(c, true);
  await nothingGrew("bot として届いた活動は、その ID の人が希望していても数えない", await send("merged", actor(c, true), later, town), o, p);
  await send("review", actor(c), later, town);
  const { atA: review, atB: reviewAtP } = await grewAtBoth(o, p);
  check(
    same(review, reviewAtP) &&
      same(review.facility, { stage: 1, progress: 2 }) &&
      review.news.text === "テスト C さんがレビューし、鐘楼に資源が 2 届いた（次の段まで 2/10）",
    "希望した C のレビューは、2 資源を積む",
    review,
  );
  await send("push", actor(a), later, town);
  const { atA: push, atB: pushAtP } = await grewAtBoth(o, p);
  check(
    same(push, pushAtP) &&
      same(push.facility, { stage: 1, progress: 3 }) &&
      push.news.text === "テスト A さんが push し、鐘楼に資源が 1 届いた（次の段まで 3/10）",
    "希望した A の push は、1 資源を積む",
    push,
  );
  check(
    half.atA.headline && built.atA.headline && !review.headline && !push.headline,
    "PR のマージと段が建ったときの速報は画面の上にも出し（headline）、段が建たないレビューと push は出さない",
    { merged: half.atA.headline, built: built.atA.headline, review: review.headline, push: push.headline },
  );

  const lateJoiner = await Peer.connect(WS_URL, "テスト あとから来た人", freshMemberId(), { town });
  const late = await lateJoiner.next("snapshot");
  const texts = [half, built].map((g) => g.atA.news.text).concat(review.news.text, push.news.text);
  check(
    same(late.facility, { stage: 1, progress: 3 }) && same(late.news.map((item) => item.text), texts),
    "あとから入った人の snapshot に、今の鐘楼（1/5、3/10）と、それまでの速報が古い順に入っている",
    { facility: late.facility, news: late.news },
  );

  const off = await setting(a, false);
  check(off.status === 200 && off.setting?.optedInAt === null, "オフに戻せる", off);
  await nothingGrew("オフに戻した A の PR がマージされても、町は育たない", await send("merged", actor(a), Date.now() + MINUTE_MS, town), o, p);
  const afterOff = await Peer.connect(WS_URL, "テスト オフのあとに来た人", freshMemberId(), { town });
  check(
    same((await afterOff.next("snapshot")).facility, { stage: 1, progress: 3 }),
    "オフに戻しても、それまでに建てた分は残っている",
  );

  const rows = localD1(`SELECT member_id, kind FROM activities WHERE member_id IN (${a.id}, ${c.id}) ORDER BY id`)[0];
  check(
    same(rows, [
      { member_id: Number(a.id), kind: "pull_request_merged" },
      { member_id: Number(a.id), kind: "pull_request_merged" },
      { member_id: Number(c.id), kind: "pull_request_review" },
      { member_id: Number(a.id), kind: "push" },
    ]),
    "D1 の activities には、数えた 4 件だけが入り、希望していない・前の・bot の活動と送り直しは入らない",
    rows,
  );

  await send("review", actor(c), later, town);
  const fifteen = await o.next("grew");
  check(same(fifteen.facility, { stage: 1, progress: 5 }), "C のレビューをもう 1 件積み、次の段まで 5/10 にしておく", fifteen);
  await Promise.all([o, p, lateJoiner, afterOff].map((peer) => peer.close()));
  return fifteen.news.text;
}

// ここで見る町は、鐘楼がまだ建ち終わっていないので、札がある。
type Growing = PlazaOnScreen & { facility: NonNullable<PlazaOnScreen["facility"]> };
// 画面が開発中だけ置く window.plazaOnScreen が返す、鐘楼の札・進み具合の棒・モニターの文と、ページの上の位置（CSS px）。
type Box = { left: number; top: number; right: number; bottom: number };

const OPEN = `document.getElementById("status").dataset.status === "open"`;
const MENU_SHOWN = `!document.getElementById("menu").hidden`;
const OPT_IN = `document.getElementById("activity-opt-in")`;
const OPT_IN_READY = `!${OPT_IN}.disabled`;
const TOAST = `document.getElementById("toast")`;

// 折り返しで行の端の空白が落ちるので、空白を除いて比べる。
const squeeze = (text: string) => text.replace(/\s+/g, "");

async function plaza(page: Page): Promise<Growing | null> {
  return page.evaluate<Growing | null>("window.plazaOnScreen ? window.plazaOnScreen() : null");
}

function inside(box: Box, view: View): boolean {
  return box.left >= 0 && box.top >= view.topBarBottom && box.right <= view.width && box.bottom <= view.talkBarTop;
}

// マスの四角が、ページのどこ（CSS px）に描かれているか。view.at はマスの真ん中を返す。
function rectOnScreen(rect: TileRect, view: View): Box {
  const topLeft = view.at({ x: rect.x, y: rect.y });
  const half = view.tilePx / 2;
  return {
    left: topLeft.x - half,
    top: topLeft.y - half,
    right: topLeft.x - half + rect.width * view.tilePx,
    bottom: topLeft.y - half + rect.height * view.tilePx,
  };
}

type Bubble = NonNullable<AvatarOnScreen["bubble"]>;

// 2 つの吹き出しの枠（しっぽの先まで）が、重なっていないか。y はしっぽの先。
function apart(a: Bubble, b: Bubble): boolean {
  return a.right <= b.left || b.right <= a.left || a.y <= b.top || b.y <= a.top;
}

// となりのマスに立つ 2 人が続けて話すと、吹き出しが重ならず、あとから話した人の吹き出しが上に積まれる。
// となりの人（B）は仮のメンバーの WebSocket でつなぐ。返す B は、上の速報を撮り終えてから閉じる。
async function neighbours(page: Page, m: Member, town: string, view: View): Promise<Peer> {
  const bId = freshMemberId();
  const b = await Peer.connect(WS_URL, "テスト となりの人", bId, { town });
  const bFrom = (await b.next("snapshot")).members.find((presence) => presence.memberId === bId)?.motion.path[0];
  const beside = [1, -1]
    .map((dx) => ({ x: PLAZA_VIEWPOINT.x + dx, y: PLAZA_VIEWPOINT.y }))
    .find((tile) => OUTDOOR.walkable(tile) && tappable(view, tile));
  const path = bFrom && beside && findPath(OUTDOOR, bFrom, beside);
  check(beside !== undefined && path != null, "自分の丸のとなりに、B が歩いて立てるマスが映っている", { bFrom, beside });
  if (path.length > 1) {
    b.send({ t: "move", map: OUTDOOR.id, path });
    await b.next("moved", (message) => message.memberId === bId);
  }
  check(await page.atTile(bId, beside, 15000), "B がとなりのマスに着く");
  await page.click("#say");
  await page.send("Input.insertText", { text: "となりの人と話す" });
  await page.pressEnter();
  const said = await page.next("said", TIMEOUT_MS, (message) => message.memberId === m.id);
  check(said !== undefined, "自分の吹き出しが町に流れる");
  b.send({ t: "say", text: "吹き出しは重ならない" });
  const theirs = await page.avatarUntil(bId, (avatar) => avatar.bubble !== null);
  const mine = (await page.avatars()).find((avatar) => avatar.memberId === m.id);
  check(
    theirs?.bubble != null && mine?.bubble != null && apart(mine.bubble, theirs.bubble),
    "となりのマスに立つ 2 人の吹き出しは、重ならない",
    { mine, theirs },
  );
  check(
    theirs.bubble.y <= mine.bubble.top &&
      Math.abs(theirs.bubble.x - theirs.headX) < 1 &&
      Math.abs(mine.bubble.x - mine.headX) < 1,
    "あとから話した B の吹き出しが、自分の吹き出しの上に積まれ、どちらのしっぽも話した人の真上にある",
    { mine, theirs },
  );
  return b;
}

// 鐘楼とモニターのマスは歩けない。それぞれのまん中に近いマスをタップしても、自分の丸は歩かない。
async function tapStructures(page: Page, me: string, view: View): Promise<void> {
  const tiles = Object.values(TOWN.structures).map((rect) => ({
    x: rect.x + Math.floor(rect.width / 2),
    y: rect.y + Math.floor(rect.height / 2),
  }));
  check(tiles.every((tile) => tappable(view, tile)), "鐘楼とモニターのマスが、タップできるところに映っている", tiles.map(view.at));
  for (const tile of tiles) await page.tap(view.at(tile));
  const moved = await page.next("moved", 1000, (message) => message.memberId === me);
  check(moved === undefined, "鐘楼とモニターのマスをタップしても、自分の丸は歩かない", moved);
}

// 画面で、鐘楼・モニター・上に出る速報・右上のメニューを確かめる。町は counting のあと（1/5、次の段まで 5/10）。
// 画面を開く前に、仮のメンバーの WebSocket で、船着場から広場のマスまで歩かせておく。町は歩き終えるマスを保存するので、
// 開いた画面は、船で着かずに広場のマスから始まる。
async function walkToPlaza(town: string, m: Member): Promise<void> {
  const peer = await Peer.connect(WS_URL, m.name, m.id, { town });
  const from = (await peer.next("snapshot")).members.find((presence) => presence.memberId === m.id)?.motion.path[0];
  const path = from && findPath(OUTDOOR, from, PLAZA_VIEWPOINT);
  check(path != null, "船着場から、鐘楼とモニターが映る広場のマスまで歩ける", { from });
  peer.send({ t: "move", map: OUTDOOR.id, path });
  await peer.next("moved", (message) => message.memberId === m.id);
  await peer.close();
}

async function screen(port: number, town: string, m: Member, latestNews: string): Promise<void> {
  await walkToPlaza(town, m);
  const page = await Page.open(port);
  await page.loading(() => page.send("Page.navigate", { url: townPage(PAGE_URL) }));
  const session = signedSession({ memberId: m.id, login: m.login, name: m.name });
  for (const [name, value] of [[SESSION_COOKIE, session], [DEV_TOWN_COOKIE, town]] as const) {
    await page.send("Network.setCookie", { name, value, url: PAGE_URL, httpOnly: true, sameSite: "Lax" });
  }
  await page.loading(() => page.send("Page.reload"));
  check(await page.waitFor('document.querySelector("#welcome").open'), "初回の設定が開く");
  await page.click("#activity-opt-in");
  await page.click("#enter");
  check(await page.waitFor(OPEN), "ログインの Cookie と町の Cookie で開くと、その町に画面がつながる");
  const snapshot = await page.next("snapshot");
  const standing = snapshot?.members.find((presence) => presence.memberId === m.id)?.motion.path[0];
  check(
    snapshot?.byShip === false && standing?.x === PLAZA_VIEWPOINT.x && standing.y === PLAZA_VIEWPOINT.y,
    "前に広場まで歩いた人は、船で着かず、広場のマスに立つ",
    { standing },
  );
  const view = await page.view(PLAZA_VIEWPOINT);
  check(view !== undefined, "カメラが、広場のマスに立つ自分の丸に合う");
  const before = await plaza(page);
  check(
    before !== null && before.facility.label === "鐘楼 1/5" && before.facility.bar === 0.5 && inside(before.facility, view),
    "広場に鐘楼が描かれ、札に「鐘楼 1/5」、棒に次の段までの進み具合（5/10）が出る",
    before,
  );
  check(
    squeeze(before.monitor.text).includes(squeeze(latestNews)) && inside(before.monitor, view),
    "広場のモニターに、いちばん新しい速報が出る",
    { monitor: before.monitor, latestNews },
  );
  // 3D は地面に対して掲示板が立ち、鐘楼の札を塔の手前に置く。地面の四角と一致するのは 2D だけ。
  if (!is3D) {
    const { tower, monitor } = TOWN.structures;
    const monitorTiles = rectOnScreen(monitor, view);
    check(
      (["left", "top", "right", "bottom"] as const).every((side) => Math.abs(before.monitor[side] - monitorTiles[side]) <= 1),
      "モニターは、地図の monitor の四角（歩けないマス）いっぱいに描かれる",
      { drawn: before.monitor, tiles: monitorTiles },
    );
    const towerTiles = rectOnScreen(tower, view);
    check(
      before.facility.left >= towerTiles.left &&
        before.facility.right <= towerTiles.right &&
        before.facility.top >= towerTiles.top &&
        before.facility.bottom <= towerTiles.bottom,
      "鐘楼は、札と棒も含めて、地図の tower の四角（歩けないマス）の中に描かれる",
      { drawn: before.facility, tiles: towerTiles },
    );
  }
  await tapStructures(page, m.id, view);
  if (PLAZA_SCREENSHOT !== undefined) {
    await page.screenshot(PLAZA_SCREENSHOT);
    console.log(`    鐘楼とモニターが映った画面を ${PLAZA_SCREENSHOT} に書いた`);
  }

  await page.click("#menu-button");
  check(await page.waitFor(`${MENU_SHOWN} && ${OPT_IN_READY}`), "右上の「メニュー」を押すと、活動を読む希望の切り替えが出る");
  const menu = await page.evaluate<{ checked: boolean; note: string }>(
    `({ checked: ${OPT_IN}.checked, note: document.getElementById("activity-note").textContent })`,
  );
  check(!menu.checked, "活動を読む希望は、初めはオフ", menu);
  check(
    ["GitHub", "push", "マージ", "レビュー", "nutfes"].every((word) => menu.note.includes(word)),
    "何を読むか（nutfes の Organization の、GitHub の push・PR のマージ・レビュー）が短く書いてある",
    menu.note,
  );
  await page.click("#activity-opt-in");
  check(await page.waitFor(`${OPT_IN}.checked && ${OPT_IN_READY}`), "押すとオンになる");
  check((await setting(m)).setting?.optedInAt !== null, "オンにしたことが、サーバーに残る");
  await page.loading(() => page.send("Page.reload"));
  check(await page.waitFor(OPEN), "読み直しても、町につながる");
  await page.click("#menu-button");
  check(
    (await page.waitFor(`${MENU_SHOWN} && ${OPT_IN_READY}`)) && (await page.evaluate<boolean>(`${OPT_IN}.checked`)),
    "読み直してメニューを開いても、オンのまま",
  );
  await page.click("#menu-button");
  check(await page.waitFor(`!(${MENU_SHOWN})`), "もう一度「メニュー」を押すと、閉じる");

  const view2 = await page.view(PLAZA_VIEWPOINT);
  check(view2 !== undefined, "読み直したあとも、カメラが自分の丸に合う");
  const neighbour = await neighbours(page, m, town, view2);
  await send("merged", actor(m), Date.now() + MINUTE_MS, town);
  const grew = await page.next("grew");
  const text = "テスト 画面 さんの PR がマージされ、鐘楼が 1 段建った（2/5）";
  check(grew?.news.text === text, "画面のメンバーの PR がマージされると、画面に grew が届く", grew);
  const shownAt = Date.now();
  check(
    await page.waitFor(`!${TOAST}.hidden && ${TOAST}.textContent === ${JSON.stringify(text)}`),
    "画面の上に、速報が出る",
    await page.evaluate(`({ hidden: ${TOAST}.hidden, text: ${TOAST}.textContent })`),
  );
  const after = await page.waitFor(`window.plazaOnScreen().facility.label === "鐘楼 2/5"`);
  const grown = await plaza(page);
  check(after && grown?.facility.bar === 0, "鐘楼の札が「鐘楼 2/5」になり、棒が空に戻る", grown?.facility);
  check(squeeze(grown.monitor.text).includes(squeeze(text)), "モニターに、新しい速報が出る", grown.monitor);
  if (GROW_SCREENSHOT !== undefined) {
    // 上に出る速報は、0.2 秒かけて濃くなる。濃くなりきってから撮る。
    await sleep(400);
    await page.screenshot(GROW_SCREENSHOT);
    console.log(`    となりの 2 人の吹き出しと上の速報が映った画面を ${GROW_SCREENSHOT} に書いた`);
  }
  await neighbour.close();
  const hidden = await page.waitFor(`${TOAST}.hidden`, TOAST_MAX_MS + 1000);
  const shownFor = Date.now() - shownAt;
  check(
    hidden && shownFor >= TOAST_MIN_MS && shownFor <= TOAST_MAX_MS,
    `上に出た速報は、${TOAST_MIN_MS / 1000}〜${TOAST_MAX_MS / 1000} 秒で消える`,
    { shownFor },
  );

  // push は、段が建たなければ、モニターにだけ出し、画面の上には出さない。
  await send("push", actor(m), Date.now() + MINUTE_MS, town);
  const pushed = await page.next("grew");
  const pushText = "テスト 画面 さんが push し、鐘楼に資源が 1 届いた（次の段まで 1/10）";
  check(pushed?.news.text === pushText && pushed.headline === false, "画面のメンバーの push が届く（headline でない）", pushed);
  const onMonitor = await page.waitFor(
    `window.plazaOnScreen().monitor.text.replace(/\\s+/g, "").includes(${JSON.stringify(squeeze(pushText))})`,
  );
  const toastAfterPush = await page.waitFor(`!${TOAST}.hidden`, QUIET_MS * 2);
  check(onMonitor && !toastAfterPush, "push の速報はモニターに出て、画面の上には出ない", { onMonitor, toastAfterPush });
  await scrollMonitor(page, m, town);

  await page.click("#menu-button");
  await page.waitFor(`${MENU_SHOWN} && ${OPT_IN_READY}`);
  await page.click("#activity-opt-in");
  check(
    (await page.waitFor(`!${OPT_IN}.checked && ${OPT_IN_READY}`)) && (await setting(m)).setting?.optedInAt === null,
    "メニューからオフに戻せる",
  );
}

// モニターに入りきらない速報を、なぞって・ホイールで送って読めるか。送っている間とタップでは、丸が歩かないか。
async function scrollMonitor(page: Page, m: Member, town: string): Promise<void> {
  const MONITOR = "window.plazaOnScreen().monitor";
  const shown = await plaza(page);
  check(
    shown !== null && shown.monitor.scroll.max > 0 && shown.monitor.scroll.offset === 0,
    "速報がモニターに入りきらないときも、初めはいちばん新しい速報を上にして見せる",
    shown?.monitor,
  );
  const { left, right, top, bottom } = shown.monitor;
  const middle = { x: (left + right) / 2, y: (top + bottom) / 2 };
  const notWalked = async () => (await page.next("moved", 600, (message) => message.memberId === m.id)) === undefined;

  await page.drag({ x: middle.x, y: bottom - 8 }, { x: middle.x, y: top + 8 });
  const dragged = (await plaza(page))?.monitor.scroll;
  check(
    dragged !== undefined && dragged.offset > 0 && (await notWalked()),
    "モニターを指で上になぞると、文が上に流れて古い速報が読め、自分の丸は歩かない",
    dragged,
  );
  await page.tap(middle);
  check(await notWalked(), "モニターをタップしても、自分の丸は歩かない");

  // 3D ではタップで掲示板に寄る。元の位置に戻ってから同じ面を送る。
  if (is3D) {
    check(await page.waitFor("window.display3d.closeUp().still", 10000), "掲示板に寄る");
    await page.click("#board-back");
    await page.townReady();
  }
  await page.wheel(middle, 2000);
  await page.waitFor(`${MONITOR}.scroll.offset === ${MONITOR}.scroll.max`);
  const wheeled = (await plaza(page))?.monitor.scroll;
  check(wheeled !== undefined && wheeled.offset === wheeled.max, "モニターの上でホイールを下に回すと、いちばん古い速報まで送る", wheeled);

  // 下を読んでいる間に速報が届いても、読んでいる行は動かない（上に足された分だけ送る）。
  // 3D の offset は板の絵の px。ホイールは CSS px なので、画面の高さから送り幅を決める。
  await page.wheel(middle, -Math.ceil(is3D ? (bottom - top) / 2 : wheeled.max / 2));
  check(await page.waitFor(`${MONITOR}.scroll.offset < ${wheeled.max}`), "途中の速報まで戻る");
  const reading = (await plaza(page))?.monitor.scroll;
  await send("push", actor(m), Date.now() + MINUTE_MS, town);
  check((await page.next("grew")) !== undefined, "下を読んでいる間に、新しい速報が届く");
  const kept = await page.waitFor(`${MONITOR}.scroll.offset > ${reading?.offset ?? 0}`);
  check(
    reading !== undefined && reading.offset > 0 && kept,
    "下を読んでいる間に届いた速報では、読んでいるところが動かない",
    { reading, after: (await plaza(page))?.monitor.scroll },
  );

  await page.drag({ x: middle.x, y: top + 8 }, { x: middle.x, y: bottom + 400 });
  const back = (await plaza(page))?.monitor.scroll;
  check(back?.offset === 0, "下になぞると、いちばん上（新しい速報）に戻り、それより上には行かない", back);
  await send("push", actor(m), Date.now() + MINUTE_MS, town);
  const newest = await page.next("grew");
  const topNews = await page.waitFor(`${MONITOR}.text.replace(/\\s+/g, "").includes(${JSON.stringify(squeeze(newest?.news.text ?? "?"))})`);
  const atTop = (await plaza(page))?.monitor.scroll;
  check(topNews && atTop?.offset === 0, "いちばん上を見ている間に届いた速報は、上に出る", atTop);
}

// 建ち終わったあとは積まない。新しい町で、マージを 10 件積んで建て終え、11 件目も送る。
async function finishing(town: string, c: Member): Promise<void> {
  const o = await Peer.connect(WS_URL, "テスト 見る人", freshMemberId(), { town });
  await o.next("snapshot");
  const later = Date.now() + MINUTE_MS;
  const grew: MessageOf<"grew">[] = [];
  for (let i = 0; i < 11; i++) {
    await send("merged", actor(c), later, town);
    grew.push(await o.next("grew"));
  }
  const [tenth, eleventh] = [grew[9], grew[10]];
  check(
    same(tenth?.facility, { stage: 5, progress: 0 }) &&
      tenth?.news.text === "テスト C さんの PR がマージされ、鐘楼ができあがった（5/5）",
    "50 資源で、鐘楼ができあがる（5/5）",
    tenth,
  );
  check(
    same(eleventh?.facility, { stage: 5, progress: 0 }) && eleventh?.news.text === "テスト C さんの PR がマージされた",
    "できあがったあとの活動は、資源を積まず、速報だけを出す",
    eleventh,
  );
  check(
    tenth?.headline === true && eleventh?.headline === true,
    "できあがったときと、できあがったあとのマージの速報も、画面の上に出す",
    { tenth: tenth?.headline, eleventh: eleventh?.headline },
  );
  const late = await Peer.connect(WS_URL, "テスト あとから来た人", freshMemberId(), { town });
  const snapshot = await late.next("snapshot");
  check(
    same(snapshot.facility, { stage: 5, progress: 0 }) && snapshot.news.length === 10 && snapshot.news.at(-1)?.text === eleventh?.news.text,
    "速報は、新しい 10 件だけを残す",
    { facility: snapshot.facility, news: snapshot.news.length },
  );
  await Promise.all([o.close(), late.close()]);
}

async function mainTownFacility(): Promise<Facility> {
  const peer = await Peer.connect(WS_URL, "テスト 手元の町", freshMemberId());
  const { facility } = await peer.next("snapshot");
  await peer.close();
  return facility;
}

async function main(): Promise<void> {
  const a = member("test-grow-a", "テスト A");
  const c = member("test-grow-c", "テスト C");
  const m = member("test-grow-screen", "テスト 画面");
  const mainBefore = await mainTownFacility();
  addMembers([a, c, m]);
  try {
    const town = freshTown();
    const latestNews = await counting(town, a, c);
    await withTownChrome("check-grow", (port) => screen(port, town, m, latestNews));
    await finishing(freshTown(), c);
  } finally {
    removeMembers([a, c, m]);
  }
  const mainAfter = await mainTownFacility();
  check(same(mainBefore, mainAfter), "Cookie で町を選ばない手元の町の鐘楼は、確かめる前と変わらない", { mainBefore, mainAfter });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
