import type { ServerMessage, Visitor } from "@nutmeg/shared";
import { selectTown, Page, withTownChrome } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { type LocalMember as Member, addMembers, removeMembers } from "./local-d1.ts";
import { Peer, check, sleep } from "./peer.ts";

const townPage = selectTown();

// 段階 6 の終わりの条件（2 人が町に出入りすると、どちらの画面でも、今日来た人と時刻が出る。画面を消して 1 分で戻っても、
// 行は増えない。記録を切った人は、一覧に出ない）を確かめる。サーバーの受け持ちは仮のメンバーの WebSocket で、
// 画面（町にいる人の一覧の「今日来た人」と、右上のメニューの切り替え）はヘッドレスの Chrome で見る。
// 走らせるたびに新しい町（dev-session.ts の freshTown）で確かめる。仮のメンバーは D1 に足し、終わったら消す。
// 24 時間より前の回をまとめるところは、時刻を進められないので、shared/src/visits.test.ts でだけ確かめる。

const WORKER_URL = process.env.VISITS_WORKER_URL ?? "http://127.0.0.1:8787";
const WS_URL = WORKER_URL.replace(/^http/, "ws");
const PAGE_URL = process.env.VISITS_URL ?? "http://localhost:5173";
// 今日来た人の一覧を開いた画面と、メニューを開いた画面を PNG にして書く場所。入れたときだけ書く。
const PANEL_SCREENSHOT = process.env.VISITS_PANEL_SCREENSHOT;
const MENU_SCREENSHOT = process.env.VISITS_MENU_SCREENSHOT;
// 届かないことを確かめるときに待つ長さ。
const QUIET_MS = 500;
// 「09:05」。画面とサーバーのコードを借りずに、日本時間の時刻を書く。
const CLOCK = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function member(name: string): Member {
  const id = freshMemberId();
  return { id, login: `test-visits-${id}`, name };
}

function sessionCookie(m: Member): string {
  return `${SESSION_COOKIE}=${signedSession({ memberId: m.id, login: m.login, name: m.name })}`;
}

// その人のログインの Cookie で、町に来た時刻を記録するかを読む（optIn を渡すと、切り替える）。切り替えは town の町に伝わる。
async function setting(m: Member | null, town: string, optIn?: boolean, body?: string): Promise<{ status: number; optIn: boolean | null }> {
  const cookies = [`${DEV_TOWN_COOKIE}=${town}`];
  if (m !== null) cookies.push(sessionCookie(m));
  const headers: Record<string, string> = { Cookie: cookies.join("; ") };
  const init: RequestInit =
    optIn === undefined && body === undefined
      ? { headers }
      : {
          method: "POST",
          headers: { ...headers, "Content-Type": body === undefined ? "application/json" : "application/x-www-form-urlencoded" },
          body: body ?? JSON.stringify({ optIn }),
        };
  const response = await fetch(`${WORKER_URL}/auth/me/visits`, init);
  return { status: response.status, optIn: response.ok ? ((await response.json()) as { optIn: boolean }).optIn : null };
}

const isHistory = (message: ServerMessage) => message.t === "history";

// 画面と同じく、今日来た人を頼んで受け取る。
async function historyAt(peer: Peer): Promise<readonly Visitor[]> {
  peer.send({ t: "history" });
  return (await peer.next("history")).visitors;
}

function visitorOf(visitors: readonly Visitor[], m: Member): Visitor | undefined {
  return visitors.find((visitor) => visitor.memberId === m.id);
}

function between(at: number | null | undefined, from: number, to: number): boolean {
  return typeof at === "number" && at >= from && at <= to;
}

// サーバーの受け持ち。終わったとき、町には A と C がいて、B は出ている。A と C の WebSocket を返す。
async function server(town: string, a: Member, b: Member, c: Member): Promise<Peer[]> {
  const anonymous = await setting(null, town);
  check(anonymous.status === 401, "ログインの Cookie がなければ、/auth/me/visits は 401", anonymous);
  const stranger = member("テスト D1 にいない人");
  const [strangerRead, strangerWrite] = [await setting(stranger, town), await setting(stranger, town, false)];
  check(
    strangerRead.status === 404 && strangerWrite.status === 404,
    "D1 の members にいない人（GitHub を通らない仮のメンバー）は、読むのも切り替えるのも 404",
    { read: strangerRead.status, write: strangerWrite.status },
  );
  const initial = await setting(a, town);
  check(initial.status === 200 && initial.optIn === true, "町に来た時刻の記録は、初めはオン", initial);
  const formPost = await setting(a, town, undefined, "optIn=false");
  check(formPost.status === 400, "フォームの形で送った切り替えは断る（JSON だけを受ける）", formPost);

  const aBefore = Date.now();
  const a1 = await Peer.connect(WS_URL, a.name, a.id, { town });
  const snapshot = await a1.next("snapshot");
  check(!("visitors" in snapshot), "snapshot には、今日来た人を入れない", Object.keys(snapshot));
  const b1 = await Peer.connect(WS_URL, b.name, b.id, { town });
  await b1.next("snapshot");
  const bothIn = Date.now();

  const seenByA = await historyAt(a1);
  await sleep(QUIET_MS);
  check(!b1.has(isHistory), "今日来た人は、頼んだ画面にだけ届く");
  const seenByB = await historyAt(b1);
  // 合わせた時間は頼んだ時刻までなので、2 人の画面で少し違う。
  const visitsOf = (visitors: readonly Visitor[]) => JSON.stringify(visitors.map((v) => [v.memberId, v.name, v.visits, v.days]));
  const aVisit = visitorOf(seenByA, a)?.visits;
  const bVisit = visitorOf(seenByA, b)?.visits;
  check(
    visitsOf(seenByA) === visitsOf(seenByB) &&
      seenByA.length === 2 &&
      seenByA.every((v) => v.days === 1) &&
      aVisit?.length === 1 &&
      between(aVisit[0]?.enteredAt, aBefore, bothIn) &&
      aVisit[0]?.leftAt === null &&
      bVisit?.length === 1 &&
      between(bVisit[0]?.enteredAt, aBefore, bothIn) &&
      bVisit[0]?.leftAt === null,
    "A と B が入ると、2 人の画面に同じく、2 人とも 1 回ずつ、入った時刻と「まだいる」と、これまで 1 日で出る",
    { seenByA, seenByB },
  );
  const aEnteredAt = aVisit[0]?.enteredAt;

  const closing = Date.now();
  await a1.close();
  await b1.next("left", (message) => message.memberId === a.id);
  const afterLeft = await historyAt(b1);
  const aLeft = visitorOf(afterLeft, a)?.visits;
  check(
    afterLeft.map((v) => v.memberId).join() === [b.id, a.id].join() &&
      aLeft?.length === 1 &&
      aLeft[0]?.enteredAt === aEnteredAt &&
      between(aLeft[0]?.leftAt, closing, Date.now()),
    "A が出ると、B の画面に A の出た時刻が出て、まだいる B が先に並ぶ",
    afterLeft,
  );

  const a2 = await Peer.connect(WS_URL, a.name, a.id, { town });
  await a2.next("snapshot");
  const back = visitorOf(await historyAt(a2), a)?.visits;
  check(
    back?.length === 1 && back[0]?.enteredAt === aEnteredAt && back[0].leftAt === null,
    "A が 2 分たたずに戻ると、前の回の続きになり、行は増えず、出た時刻が消える",
    back,
  );

  const a3 = await Peer.connect(WS_URL, a.name, a.id, { town });
  await a3.next("snapshot");
  const replaced = await a2.closed;
  check(replaced.code === 4000, "A がほかの画面を開くと、前の画面は 4000 で閉じられる", { code: replaced.code });
  await sleep(QUIET_MS);
  const afterReplace = visitorOf(await historyAt(a3), a)?.visits;
  check(
    afterReplace?.length === 1 && afterReplace[0]?.enteredAt === aEnteredAt && afterReplace[0].leftAt === null &&
      !b1.has((message) => message.t === "left" && message.memberId === a.id),
    "ほかの画面に替わっても、前の画面が閉じたあとも、A は出たことにならない",
    afterReplace,
  );

  const c1 = await Peer.connect(WS_URL, c.name, c.id, { town });
  await c1.next("snapshot");
  check(visitorOf(await historyAt(b1), c) !== undefined, "C が入ると、今日来た人に C が出る");
  const off = await setting(c, town, false);
  check(off.status === 200 && off.optIn === false, "C は記録を切れる", off);
  const [byB, byC] = [await historyAt(b1), await historyAt(c1)];
  check(
    visitorOf(byB, c) === undefined && visitorOf(byC, c) === undefined && visitorOf(byB, a) !== undefined,
    "記録を切った C は、ほかの人の画面にも自分の画面にも出ない（A と B は残る）",
    { byB, byC },
  );
  check((await setting(c, town)).optIn === false, "切ったことは、読み直しても残っている");
  await c1.close();
  await b1.next("left", (message) => message.memberId === c.id);
  const c2 = await Peer.connect(WS_URL, c.name, c.id, { town });
  await c2.next("snapshot");
  check(visitorOf(await historyAt(b1), c) === undefined, "記録を切った C が出て入り直しても、記録しない");

  const onAt = Date.now();
  const on = await setting(c, town, true);
  check(on.status === 200 && on.optIn === true, "C は記録を入れ直せる", on);
  const asked = Date.now();
  const again = visitorOf(await historyAt(b1), c);
  check(
    again?.visits.length === 1 &&
      between(again.visits[0]?.enteredAt, onAt, asked) &&
      again.visits[0]?.leftAt === null &&
      again.days === 1 &&
      again.totalMs <= Date.now() - onAt,
    "入れ直すと、町にいる C をそのときから記録し、切る前の回と時間は戻らない",
    again,
  );

  const x = await Peer.connect(WS_URL, stranger.name, stranger.id, { town });
  await x.next("snapshot");
  check(visitorOf(await historyAt(b1), stranger) === undefined, "D1 にいない人（仮のメンバー）は記録しない");
  await x.close();

  const bClosing = Date.now();
  await b1.close();
  await a3.next("left", (message) => message.memberId === b.id);
  const bLeft = visitorOf(await historyAt(a3), b)?.visits;
  check(between(bLeft?.[0]?.leftAt, bClosing, Date.now()), "B が出ると、A の画面に B の出た時刻が出る", bLeft);
  return [a3, c2];
}

const OPEN = `document.getElementById("status").dataset.status === "open"`;
const MENU_SHOWN = `!document.getElementById("menu").hidden`;
const VISITS_OPT_IN = `document.getElementById("visits-opt-in")`;
const READY = `!document.getElementById("activity-opt-in").disabled && !${VISITS_OPT_IN}.disabled`;
const PANEL_SHOWN = `!document.getElementById("online-list").hidden`;

type Row = { id: string; who: string; spans: string[]; total: string };

async function rows(page: Page): Promise<Row[]> {
  return page.evaluate<Row[]>(
    `[...document.querySelectorAll("#visit-rows li")].map((li) => ({ id: li.dataset.memberId, who: li.querySelector(".who").textContent,
      spans: [...li.querySelectorAll(".spans span")].map((span) => span.textContent), total: li.querySelector(".total").textContent }))`,
  );
}

// 一覧を開き、画面が頼んだ今日来た人が届いて、一覧に出るまで待つ。届いたものを返す。
async function openPanel(page: Page): Promise<readonly Visitor[]> {
  await page.click("#online");
  await page.click("#today-tab");
  const history = await page.next("history");
  check(history !== undefined, "町にいる人の一覧を開くと、画面が今日来た人を頼み、サーバーが返す");
  const ids = JSON.stringify(history.visitors.map((v) => v.memberId));
  check(
    await page.waitFor(`${PANEL_SHOWN} && JSON.stringify([...document.querySelectorAll("#visit-rows li")].map((li) => li.dataset.memberId)) === ${JSON.stringify(ids)}`),
    "一覧の「今日来た人」に、届いた順に人が並ぶ",
    { ids, shown: await rows(page) },
  );
  return history.visitors;
}

async function closePanel(page: Page): Promise<void> {
  await page.click("#online-close");
  await page.waitFor(`!(${PANEL_SHOWN})`);
}

async function screen(port: number, town: string, m: Member, a: Member, b: Member, c: Member): Promise<void> {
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

  await page.townReady();
  const visitors = await openPanel(page);
  const shown = await rows(page);
  const row = (x: Member) => shown.find((r) => r.id === x.id);
  const visitorFor = (x: Member) => visitorOf(visitors, x);
  const span = (enteredAt: number | undefined, leftAt: number | null | undefined) =>
    `${CLOCK.format(enteredAt ?? 0)}〜${leftAt === null ? "いる" : CLOCK.format(leftAt ?? 0)}`;
  const bVisit = visitorFor(b)?.visits[0];
  check(
    [m, a, c].every((x) => row(x)?.spans.join() === span(visitorFor(x)?.visits[0]?.enteredAt, null)) &&
      row(b)?.spans.join() === span(bVisit?.enteredAt, bVisit?.leftAt) &&
      bVisit?.leftAt !== null,
    "今日来た 4 人が、来た時刻（日本時間の 時:分）と、帰った時刻か「いる」で出る",
    { shown, visitors },
  );
  check(
    row(m)?.who === `${m.name}（自分）` && shown.at(-1)?.id === b.id,
    "自分には「（自分）」が付き、帰った B は、まだいる人のあとに並ぶ",
    shown,
  );
  check(
    shown.every((r) => /^これまで 1 日・合わせて (1 分未満|\d+ 分)$/.test(r.total)),
    "どの人にも「これまで 1 日・合わせて …」が出る",
    shown.map((r) => r.total),
  );
  const box = await page.evaluate<{ top: number; bottom: number; header: number; talk: number; overflow: number }>(
    `(() => { const rect = (id) => document.getElementById(id).getBoundingClientRect(); const body = document.getElementById("online-body");
      return { top: rect("online-list").top, bottom: rect("online-list").bottom, header: rect("online").bottom, talk: rect("talk").top,
        overflow: body.scrollWidth - body.clientWidth }; })()`,
  );
  check(
    box.top >= box.header && box.bottom <= box.talk && box.overflow <= 0,
    "幅 390 px の画面で、一覧は上の段と下の欄の間に収まり、横にはみ出さない",
    box,
  );
  if (PANEL_SCREENSHOT !== undefined) {
    await page.screenshot(PANEL_SCREENSHOT);
    console.log(`    今日来た人を開いた画面を ${PANEL_SCREENSHOT} に書いた`);
  }
  await closePanel(page);

  await page.click("#menu-button");
  check(await page.waitFor(`${MENU_SHOWN} && ${READY}`), "右上の「メニュー」を押すと、活動の希望と、町に来た時刻の記録の切り替えが出る");
  const menu = await page.evaluate<{ checked: boolean; label: string; note: string }>(
    `({ checked: ${VISITS_OPT_IN}.checked, label: ${VISITS_OPT_IN}.parentElement.textContent,
        note: document.getElementById("visits-note").textContent })`,
  );
  check(menu.checked && menu.label === "町に来た時刻を記録する", "町に来た時刻の記録は、初めはオン", menu);
  check(
    ["入った・出た時刻", "24 時間", "来た日数", "消"].every((word) => menu.note.includes(word)),
    "何を記録し、誰に見せ、切ると消えるかが短く書いてある",
    menu.note,
  );
  if (MENU_SCREENSHOT !== undefined) {
    await page.screenshot(MENU_SCREENSHOT);
    console.log(`    メニューを開いた画面を ${MENU_SCREENSHOT} に書いた`);
  }
  await page.click("#visits-opt-in");
  check(
    (await page.waitFor(`!${VISITS_OPT_IN}.checked && !${VISITS_OPT_IN}.disabled`)) && (await setting(m, town)).optIn === false,
    "押すとオフになり、サーバーに残る",
  );
  await page.click("#menu-button");
  const withoutMe = await openPanel(page);
  check(visitorOf(withoutMe, m) === undefined && visitorOf(withoutMe, a) !== undefined, "オフにすると、一覧から自分が消える", withoutMe);
  await closePanel(page);

  await page.click("#menu-button");
  await page.waitFor(`${MENU_SHOWN} && ${READY}`);
  await page.click("#visits-opt-in");
  check(
    (await page.waitFor(`${VISITS_OPT_IN}.checked && !${VISITS_OPT_IN}.disabled`)) && (await setting(m, town)).optIn === true,
    "もう一度押すとオンに戻る",
  );
  await page.click("#menu-button");
  const withMe = await openPanel(page);
  const mine = (await rows(page)).find((r) => r.id === m.id);
  check(
    visitorOf(withMe, m)?.visits.length === 1 && mine?.spans.length === 1 && mine.spans[0]?.endsWith("〜いる") === true,
    "オンに戻すと、そのときから記録し、一覧に自分が「いる」で出る",
    mine,
  );
}

async function main(): Promise<void> {
  const a = member("テスト A");
  const b = member("テスト B");
  const c = member("テスト C");
  const m = member("テスト 画面");
  addMembers([a, b, c, m]);
  const peers: Peer[] = [];
  try {
    const town = freshTown();
    peers.push(...(await server(town, a, b, c)));
    await withTownChrome("check-visits", (port) => screen(port, town, m, a, b, c));
  } finally {
    await Promise.all(peers.map((peer) => peer.close()));
    removeMembers([a, b, c, m]);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
