import { clear, distance, pathLength, validatePath } from "../shared/src/motion.ts";
import { isDeepStrictEqual } from "node:util";
import type { Motion, Presence, Tile } from "@nutmeg/shared";
import { findPath } from "../client/src/path.ts";
import { regionAt, tilesIn } from "../shared/src/town-map.ts";
import { SAY_SHOWN_MS, STAMPS, STAMP_IDS, STAMP_SHOWN_MS, TALK_LIMIT, TALK_WINDOW_MS } from "../shared/src/talk.ts";
import { type AvatarOnScreen, is3D, selectTown, type MessageOf, Page, type Point, sleep, tappable, TIMEOUT_MS, type View, withTownChrome } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { Peer } from "./peer.ts";
import { OUTDOOR } from "./town.ts";

const townPage = selectTown();

const PAGE_URL = process.env.REJOIN_URL ?? "http://localhost:5173";
// 何本か同時に走らせても、町にいる人数や吹き出しが混ざらないように、走らせるたびに新しい町（dev-session.ts の freshTown）で確かめる。
// 画面は Cookie で、B は Peer.connect の town で、その町に入る。
const town = freshTown();
// 吹き出しとスタンプが出ている町を PNG にして書く場所。入れたときだけ書く。
const TALK_SCREENSHOT = process.env.TALK_SCREENSHOT;
// 吹き出しとスタンプが消える時刻の、見込みからのずれの幅。画面を 30 ms ごとに読む。
const GONE_EARLY_MS = 100;
const GONE_LATE_MS = 800;
// ログインが切れたあと、つなぎ直しをくり返していないかを見る長さ。画面は 1・2・4 秒あけてつなぎ直すので、これだけ見れば 2 回は打つ。
const RETRY_WATCH_MS = 5000;
// サーバーに届かない間を作る長さ。画面は切れてから 1 秒後と 3 秒後に /auth/me を聞き、次は 7 秒後に聞く。
const OFFLINE_MS = 4500;
// 縦持ちのスマホで、指でタップしやすいマスの大きさ。
const MIN_TILE_CSS_PX = 40;

// condition が TIMEOUT_MS 以内に成り立ったか。
async function until(condition: () => boolean): Promise<boolean> {
  const deadline = Date.now() + TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (condition()) return true;
    await sleep(50);
  }
  return condition();
}

function check(condition: boolean, label: string, detail?: unknown): asserts condition {
  if (!condition) throw new Error(`NG  ${label}${detail === undefined ? "" : `\n    ${JSON.stringify(detail)}`}`);
  console.log(`ok  ${label}`);
}

function you(snapshot: MessageOf<"snapshot"> | undefined): Presence | undefined {
  return snapshot?.members.find((member) => member.memberId === snapshot.you);
}

function tileAroundWalls(from: Tile, view: View): Tile | undefined {
  const candidates = tilesIn({ x: 0, y: 0, width: OUTDOOR.width, height: OUTDOOR.height })
    .filter((to) => OUTDOOR.walkable(to) && tappable(view, to))
    .filter((to) => !clear(OUTDOOR, from, to));
  return candidates.sort((a, b) => distance(from, b) - distance(from, a))[0];
}

function walkDuration(motion: Motion): number {
  return (pathLength(motion.path) / motion.speed) * 1000;
}

const LOGIN_SHOWN = `!document.getElementById("login").hidden`;
// 「GitHub でログイン」のボタンだけが出ていて、町も、つながり具合も、「メニュー」も、吹き出しを打つ欄も出ていない。
const LOGIN_ONLY =
  `${LOGIN_SHOWN} && document.getElementById("login").getAttribute("href") === "/auth/login"` +
  ` && document.getElementById("menu-button").hidden && document.getElementById("menu").hidden && document.querySelector("#game canvas") === null` +
  ` && document.getElementById("status").textContent === "" && document.getElementById("talk").hidden`;
const TALK_STOPPED = `document.getElementById("send").disabled && document.getElementById("stamp-button").disabled`;
const STATUS = `document.getElementById("status").dataset.status`;
const OPEN = `${STATUS} === "open"`;
const REPLACED = `document.getElementById("status").textContent === "ほかの画面で開いています"`;
// メニューの切り替え（client/src/menu.ts の Switch と client/src/push.ts の loadPush）が、サーバーの返事を読み終えた。
// 記録の 2 つは、読んでいる間は止まり、読み終えると使えるか、わけを出す（D1 にいない人は止まったままわけを出す）。通知は、読んでいる間だけ止まる。
const MENU_LOADED =
  `["activity", "visits"].every((name) => !document.getElementById(name + "-opt-in").disabled || !document.getElementById(name + "-error").hidden)` +
  ` && !document.getElementById("push-on").disabled`;
// 段階 0 の画面が localStorage に保存していた、ブラウザで作った仮の ID と、打った名前。
const OLD_KEYS = ["nutmeg-online:id", "nutmeg-online:name"];

async function run(port: number): Promise<void> {
  const page = await Page.open(port);
  // 町の Cookie はログアウトでは消えないので、最初に 1 回入れれば、別のタブもログインし直したあとも同じ町に入る。
  await page.send("Network.setCookie", { name: DEV_TOWN_COOKIE, value: town, url: PAGE_URL, httpOnly: true, sameSite: "Lax" });
  await page.loading(() => page.send("Page.navigate", { url: townPage(PAGE_URL) }));
  check(await page.waitFor(LOGIN_ONLY), "ログインの Cookie がなければ、「GitHub でログイン」のボタンだけが出る");
  await homeScreen(page);

  await page.evaluate(OLD_KEYS.map((key) => `localStorage.setItem(${JSON.stringify(key)}, "old")`).join(";"));
  // GitHub を通らずに、ログインしたあとと同じ Cookie を入れる。手元の SESSION_SECRET で、仮のメンバーとして作る。
  const memberId = freshMemberId();
  await page.send("Network.setCookie", {
    name: SESSION_COOKIE,
    value: signedSession({ memberId, login: "test-a", name: "テスト A" }),
    url: PAGE_URL,
    httpOnly: true,
    sameSite: "Lax",
  });
  await page.loading(() => page.send("Page.reload"));
  const loginAtLoad = await page.evaluate<boolean>(LOGIN_SHOWN);
  check(await page.waitFor(OPEN), "ログインの Cookie があれば、町に入ってつながる");
  const loginWhenOpen = await page.evaluate<boolean>(LOGIN_SHOWN);
  check(!loginAtLoad && !loginWhenOpen, "ログインしていれば、ログインのボタンは出ない", { loginAtLoad, loginWhenOpen });
  await page.townReady();
  await safeArea(page);
  check(
    await until(() => page.pingsSent > 0 && page.pongsReceived > 0),
    "つながると、画面が生存確認の ping を送り、サーバーから pong が返る",
    { pings: page.pingsSent, pongs: page.pongsReceived },
  );
  const oldKeys = await page.evaluate<(string | null)[]>(`${JSON.stringify(OLD_KEYS)}.map((key) => localStorage.getItem(key))`);
  check(
    oldKeys.every((value) => value === null),
    "段階 0 の画面が保存した仮の ID と名前は、開いたときに消える",
    oldKeys,
  );

  const first = await page.next("snapshot");
  const firstSelf = you(first);
  check(
    first !== undefined && firstSelf !== undefined && first.you === memberId && firstSelf.name === "テスト A",
    "入ると、snapshot に、Cookie の ID と名前で自分の丸がいる",
    first,
  );
  const from = firstSelf.motion.path[0];
  const target = [
    { x: from.x + 3, y: from.y },
    { x: from.x - 3, y: from.y },
    { x: from.x, y: from.y + 3 },
    { x: from.x, y: from.y - 3 },
  ].find(OUTDOOR.walkable);
  check(target !== undefined, "入ったマスから 3 マス先に、歩けるマスがある", from);
  const firstView = await page.view(from);
  check(firstView !== undefined, "町の画面が、カメラを自分の丸に合わせて映す");
  check(
    firstView.width === 390 && firstView.tilePx >= MIN_TILE_CSS_PX,
    `幅 390 px の縦持ちの画面で、1 マスが ${MIN_TILE_CSS_PX} CSS px 以上の大きさに出る`,
    { width: firstView.width, height: firstView.height, tilePx: firstView.tilePx },
  );
  // 確かめる Chrome は、端末の px が CSS px の 3 倍の画面（Page.open の deviceScaleFactor）。
  const canvas = await page.evaluate<{ width: number; height: number; cssWidth: number; cssHeight: number; ratio: number }>(
    `(() => { const c = document.querySelector("#game canvas"); const r = c.getBoundingClientRect();` +
      ` return { width: c.width, height: c.height, cssWidth: r.width, cssHeight: r.height, ratio: devicePixelRatio }; })()`,
  );
  // 3D は掲示板に寄ったとき以外、描く細かさの上限が 2 倍。
  const ratio = is3D ? 2 : 3;
  check(
    canvas.ratio === 3 &&
      canvas.cssWidth === firstView.width &&
      canvas.cssHeight === firstView.height &&
      canvas.width === canvas.cssWidth * ratio &&
      canvas.height === canvas.cssHeight * ratio,
    `端末の px が CSS px の 3 倍の画面では、町の canvas は画面いっぱいの大きさで、中は ${ratio} 倍の細かさで描く`,
    canvas,
  );
  const bars = await page.evaluate<{ top: number; talkTop: number }>(
    `(() => { const rect = (id) => document.getElementById(id).getBoundingClientRect();` +
      ` return { top: Math.max(rect("status").bottom, rect("menu-button").bottom, rect("online").bottom), talkTop: rect("talk").top }; })()`,
  );
  const middle = (bars.top + bars.talkTop) / 2;
  // 3D のカメラは足元の少し上（390×844 の画面で約 10 px）を向くので、足元は真ん中より少し下に映る。
  const me = firstView.at(from);
  check(
    is3D ? Math.abs(me.x - firstView.width / 2) <= 2 && me.y > middle && me.y - middle < 16 : Math.abs(me.y - middle) <= 2,
    "カメラは、自分の丸を、上のつながり具合と「メニュー」の段・町にいる人の段と、下の吹き出しを打つ欄に隠れない範囲の真ん中に置く",
    { me, middle, ...bars },
  );
  const walked = await page.walkTo(target, first.you, firstView);
  check(
    walked !== undefined && isDeepStrictEqual(walked.motion.path.at(-1), target),
    "マスをタップすると、自分の丸がそこまで歩く",
    { from, target, walked },
  );
  check(await page.atTile(first.you, target, walkDuration(walked.motion) + TIMEOUT_MS), "タップしたマスに着く");

  await page.loading(() => page.send("Page.reload"));
  const shownAtLoad = await page.evaluate<boolean>(LOGIN_SHOWN);
  const opened = await page.waitFor(OPEN);
  const shownWhenOpen = await page.evaluate<boolean>(LOGIN_SHOWN);
  check(!shownAtLoad && !shownWhenOpen, "読み直しても、ログインのボタンは出ない", { shownAtLoad, shownWhenOpen });
  check(opened, "読み直したあと、ログインの Cookie でつながる");

  const second = await page.next("snapshot");
  // 丸の色は ID から決まる（client/src/town-scene.ts の colorOf）。同じ ID なら同じ色になる。
  check(second?.you === first.you, "読み直しても同じ ID でつながり、自分の丸は同じ色になる", {
    before: first.you,
    after: second?.you,
  });
  check(
    isDeepStrictEqual(you(second)?.motion.path, [target]),
    "読み直しても、自分の丸は読み直す前に止まったマスにいる",
    { target, after: you(second)?.motion },
  );

  const view = await page.view(target);
  check(view !== undefined, "読み直したあとも、カメラが自分の丸に合う");
  await talk(page, first.you, target, view);
  await rename(page, first.you);
  const far = tileAroundWalls(target, view);
  check(far !== undefined, "画面に、まっすぐ行くと歩けないマスにぶつかるマスが映っている", { target });
  const around = await page.walkTo(far, first.you, view);
  const path = around?.motion.path;
  check(
    around !== undefined &&
      path !== undefined &&
      isDeepStrictEqual(path[0], target) &&
      isDeepStrictEqual(path.at(-1), far) &&
      path.length > 2 && validatePath(OUTDOOR, path) === undefined,
    "遠くのそのマスをタップすると、歩けないマスを通らずに回り込んでそこまで歩く",
    { from: target, far, path },
  );
  await sleep(walkDuration(around.motion) + 200);

  // 同じブラウザの別のタブは Cookie が同じなので、同じ ID でつなぎ、前のタブの socket を置き換える。
  const other = await Page.open(port, townPage(PAGE_URL));
  // 3D では、前のタブも描いている間に組み立てるので、ソフトウェアで描くヘッドレスの Chrome では 5 秒を超える。
  check(await other.waitFor(OPEN, is3D ? 40000 : TIMEOUT_MS), "同じブラウザの別のタブで開くと、そのタブがつながる");
  check(await page.waitFor(REPLACED), "前のタブには「ほかの画面で開いています」と出る", await page.evaluate(STATUS));
  // 切れたときは 1 秒後からつなぎ直す。それより長く待っても、前のタブはつなぎ直さない。
  await sleep(3000);
  const tabs = {
    oldTab: await page.evaluate<string>(STATUS),
    oldTabVisibility: await page.evaluate<string>("document.visibilityState"),
    newTab: await other.evaluate<string>(STATUS),
  };
  check(
    tabs.oldTab === "replaced" && tabs.oldTabVisibility === "visible" && tabs.newTab === "open",
    "見えている前のタブもつなぎ直さず、あとのタブがつながったまま",
    tabs,
  );

  // 前のタブの用は済んだ。3D では、残すと 2 つの町を描き続け、このあとのつなぎ直しの時間に、描く遅さが混ざる。
  if (is3D) await page.loading(() => page.send("Page.navigate", { url: "about:blank" }));
  await other.townReady();
  await other.click("#menu-button");
  // メニューは開くたびに切り替えの値をサーバーに聞き、返事でわけ（仮のメンバーは D1 にいないので 404）や通知の説明を出す。
  // そのたびに「ログアウト」が下にずれるので、読み終わるのを待ってから位置を測って押す。待たずに押すと、ずれる前の位置
  // （「通知」の見出し）を押し、ページが読み直されない。
  check(await other.waitFor(MENU_LOADED), "「メニュー」を開くと、切り替えの値を読み終える");
  await other.evaluate('document.querySelector("#logout").scrollIntoView({ block: "nearest" })');
  await other.loading(() => other.click("#logout"));
  check(await other.waitFor(LOGIN_ONLY), "「メニュー」を開いて「ログアウト」を押すと、「GitHub でログイン」のボタンだけが出る");
  const { cookies } = (await other.send("Network.getCookies", { urls: [PAGE_URL] })) as { cookies: { name: string }[] };
  check(
    !cookies.some((cookie) => cookie.name === SESSION_COOKIE),
    "ログアウトすると、ブラウザからログインの Cookie が消える",
    cookies.map((cookie) => cookie.name),
  );

  // 接続が切れたとき。画面が開発中だけ置く window.dropSocket は、pong が来なかったときと同じく接続を捨てる。
  const later = freshMemberId();
  await other.send("Network.setCookie", {
    name: SESSION_COOKIE,
    value: signedSession({ memberId: later, login: "test-b", name: "テスト B" }),
    url: PAGE_URL,
    httpOnly: true,
    sameSite: "Lax",
  });
  await other.loading(() => other.send("Page.reload"));
  check(await other.waitFor(OPEN) && (await snapshotOf(other, later)) !== undefined, "もう一度ログインすると、町に入ってつながる");
  await other.townReady();
  await other.evaluate("window.dropSocket()");
  const dropped = await other.waitFor(`${STATUS} === "closed"`);
  const rejoined = await other.waitFor(OPEN);
  check(
    dropped && rejoined && (await snapshotOf(other, later)) !== undefined,
    "接続が切れても、ログインしたままなら、同じ ID でつなぎ直す",
    { dropped, rejoined },
  );

  // サーバーに届かない間（/auth/me が通信の失敗になる）は、ログインの画面に戻らず、1・2 秒とあけて聞き直す。届くようになったら、つなぎ直す。
  await other.send("Fetch.enable", { patterns: [{ urlPattern: "*/auth/me" }] });
  const offline = { ...other.calls };
  await other.evaluate("window.dropSocket()");
  await sleep(OFFLINE_MS);
  const tries = { ws: other.calls.ws - offline.ws, me: other.calls.me - offline.me };
  const inTown = await other.evaluate<boolean>(`!${LOGIN_SHOWN} && document.querySelector("#game canvas") !== null`);
  await other.send("Fetch.disable");
  const back = await other.waitFor(OPEN);
  check(
    tries.ws === 0 && tries.me === 2 && inTown && back,
    `サーバーに届かない ${OFFLINE_MS / 1000} 秒の間は、ログインの画面に戻らず /auth/me を 2 回聞き直し、届くようになるとつなぎ直す`,
    { tries, inTown, back },
  );

  // ほかのタブでログアウトしたとき（期限が切れたときも同じ）。開いたままのタブの接続が、そのあとで切れる。
  await other.send("Network.deleteCookies", { name: SESSION_COOKIE, url: PAGE_URL });
  const before = { ...other.calls };
  const reloaded = await other.reloads(() => other.evaluate("window.dropSocket()"), RETRY_WATCH_MS);
  const loginOnly = reloaded && (await other.waitFor(LOGIN_ONLY));
  const atLogin = { ws: other.calls.ws - before.ws, me: other.calls.me - before.me };
  await sleep(RETRY_WATCH_MS);
  const afterLogin = { ws: other.calls.ws - before.ws - atLogin.ws, me: other.calls.me - before.me - atLogin.me };
  check(
    loginOnly,
    "ログインが切れたあとで接続が切れると、つなぎ直さずに、「GitHub でログイン」のボタンだけに戻る",
    { reloaded, atLogin, afterLogin },
  );
  check(
    atLogin.ws === 0 && atLogin.me <= 2 && afterLogin.ws === 0 && afterLogin.me === 0,
    `ログインの画面に戻るまで /ws をつなごうとせず、戻ったあと ${RETRY_WATCH_MS / 1000} 秒待っても、/ws も /auth/me も打たない`,
    { atLogin, afterLogin },
  );
}

type Size = { width: number; height: number };
type ManifestIcon = Size & { src: string; sizes: string; purpose?: string };
type HomeScreen = {
  manifest: { status: number; type: string | null; json: Record<string, unknown> | null; icons: ManifestIcon[] } | null;
  appleIcon: Size | null;
  meta: Record<string, string | null>;
};

// ホーム画面に追加するときにブラウザが読むもの。index.html が指す manifest と、そこに並べたアイコン（画像として開いた大きさ）と、
// iPhone 向けのアイコンと meta。
const HOME_SCREEN = `(async () => {
  const size = async (href) => {
    const image = new Image();
    image.src = href;
    await image.decode().catch(() => {});
    return { width: image.naturalWidth, height: image.naturalHeight };
  };
  const names = ["theme-color", "apple-mobile-web-app-capable", "apple-mobile-web-app-status-bar-style", "apple-mobile-web-app-title"];
  const meta = Object.fromEntries(names.map((name) => [name, document.querySelector('meta[name="' + name + '"]')?.content ?? null]));
  const apple = document.querySelector('link[rel="apple-touch-icon"]');
  const appleIcon = apple === null ? null : await size(apple.href);
  const link = document.querySelector('link[rel="manifest"]');
  if (link === null) return { manifest: null, appleIcon, meta };
  const response = await fetch(link.href);
  let json = null;
  try { json = JSON.parse(await response.text()); } catch {}
  const listed = Array.isArray(json?.icons) ? json.icons : [];
  const icons = await Promise.all(listed.map(async (icon) => ({ ...icon, ...(await size(new URL(icon.src, link.href).href)) })));
  return { manifest: { status: response.status, type: response.headers.get("content-type"), json, icons }, appleIcon, meta };
})()`;

async function homeScreen(page: Page): Promise<void> {
  const { manifest, appleIcon, meta } = await page.evaluate<HomeScreen>(HOME_SCREEN);
  check(
    manifest !== null && manifest.status === 200 && manifest.type?.includes("manifest+json") === true && manifest.json !== null,
    "index.html の manifest のリンクが開けて、manifest の JSON として読める",
    manifest && { status: manifest.status, type: manifest.type },
  );
  const { json, icons } = manifest;
  check(
    json.name === "nutmeg-online" &&
      json.start_url === "/" &&
      json.display === "standalone" &&
      typeof json.theme_color === "string" &&
      typeof json.background_color === "string",
    "manifest に、名前（nutmeg-online）・開く URL（/）・ホーム画面から全画面で開くこと（standalone）・色が書いてある",
    json,
  );
  const opens = (size: number, purpose: string) =>
    icons.some((icon) => icon.sizes === `${size}x${size}` && (icon.purpose ?? "any") === purpose && icon.width === size && icon.height === size);
  check(
    opens(192, "any") && opens(512, "any") && opens(512, "maskable"),
    "manifest のアイコン（192 px・512 px・切り抜いてよい maskable の 512 px）が、書いた大きさの画像として開ける",
    icons,
  );
  check(
    appleIcon?.width === 180 &&
      appleIcon.height === 180 &&
      meta["apple-mobile-web-app-capable"] === "yes" &&
      meta["apple-mobile-web-app-status-bar-style"] === "black-translucent" &&
      meta["apple-mobile-web-app-title"] === "nutmeg-online" &&
      meta["theme-color"] === json.theme_color,
    "iPhone のホーム画面に置くアイコン（180 px）と、ホーム画面から全画面で開く meta がある",
    { appleIcon, meta },
  );
}

// iPhone の切り欠き（上 47 px）とホームのバー（下 34 px）がある画面と同じにして、上のつながり具合と「メニュー」、
// 下の吹き出しを打つ欄が、隠れないところに出るかを見る。見たあとは、切り欠きのない画面に戻す。
const NOTCH = { top: 47, bottom: 34, left: 0, right: 0 };

async function safeArea(page: Page): Promise<void> {
  // 町は、つながったときではなく、絵を読み込んでから描き始め、そのときに上下の欄の高さを測る（client/src/town-scene.ts の frame）。
  // 画面の大きさが変わらないので、作った切り欠きを測ったまま残らないよう、描き始めてから切り欠きを作る。
  check(await page.waitFor("typeof window.tileOnScreen === 'function'"), "町を描き始める");
  await page.send("Emulation.setSafeAreaInsetsOverride", { insets: NOTCH });
  const shown = await page.evaluate<{ status: number; menuButton: number; online: number; say: number; talk: number; height: number }>(
    `(() => {
      const rect = (id) => document.getElementById(id).getBoundingClientRect();
      return { status: rect("status").top, menuButton: rect("menu-button").top, online: rect("online").top, say: rect("say").bottom, talk: rect("talk").bottom, height: innerHeight };
    })()`,
  );
  await page.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 0, bottom: 0, left: 0, right: 0 } });
  check(
    shown.status >= NOTCH.top && shown.menuButton >= NOTCH.top && shown.online >= NOTCH.top && shown.say <= shown.height - NOTCH.bottom && shown.talk === shown.height,
    "切り欠きのある iPhone でも、つながり具合と「メニュー」・町にいる人の段は切り欠きの下に、吹き出しを打つ欄はホームのバーの上に出る（欄の背景は下の端まで）",
    shown,
  );
}

// point が、丸の頭の上（丸の上の端より上で、丸の真ん中の真上）にあるか。
function overHead(point: Point, avatar: AvatarOnScreen): boolean {
  return Math.abs(point.x - avatar.headX) < 1 && point.y < avatar.body.y - avatar.radius;
}

// memberId の丸の、shown で選んだもの（吹き出しかスタンプ）が消えるのを、timeoutMs まで見る。見始めたときに出ていたかと、
// 消えたのを見た時刻（消えなければ undefined）を返す。ほかの操作の間に見続けられるよう、待たずに呼んで、あとで await する。
function watchGone(
  page: Page,
  memberId: string,
  shown: (avatar: AvatarOnScreen) => object | null,
  timeoutMs: number,
): Promise<{ shownAtStart: boolean; goneAt: number | undefined }> {
  const watching = (async () => {
    const atStart = (await page.avatars()).find((avatar) => avatar.memberId === memberId);
    const gone = await page.avatarUntil(memberId, (avatar) => shown(avatar) === null, timeoutMs);
    return { shownAtStart: atStart !== undefined && shown(atStart) !== null, goneAt: gone === undefined ? undefined : Date.now() };
  })();
  // 見ている間に、ほかの check が先に落ちたときに、この Promise の失敗で落ちたわけが隠れないようにする。await すれば失敗は届く。
  watching.catch(() => {});
  return watching;
}

// 段階 3 の吹き出しとスタンプ。ほかの人（B）は、仮のメンバーの WebSocket でつなぎ、自分の丸の近くまで歩いてくる。
async function talk(page: Page, me: string, standing: Tile, view: View): Promise<void> {
  const SAY = `document.getElementById("say")`;
  check(
    await page.evaluate<boolean>(`!document.getElementById("talk").hidden && !(${TALK_STOPPED})`),
    "町に入ってつながると、下に吹き出しを打つ欄とスタンプのボタンが出て、使える",
  );
  const fontPx = await page.evaluate<number>(`parseFloat(getComputedStyle(${SAY}).fontSize)`);
  check(fontPx >= 16, "吹き出しを打つ欄の文字は 16 px 以上（iOS の Safari が寄せて拡大しない）", fontPx);

  const bId = freshMemberId();
  const b = await Peer.connect(PAGE_URL.replace(/^http/, "ws"), "テスト B", bId, { town });
  const bFrom = (await b.next("snapshot")).members.find((member) => member.memberId === bId)?.motion.path[0];
  if (bFrom === undefined) throw new Error("B の snapshot に B がいない");
  // 自分の丸から 2〜3 マス横（画面の端の近く）の、画面に映るマス。互いの吹き出しが重ならないように、なるべく 2 段上か下にする。
  const spot = [-3, 3, -2, 2]
    .flatMap((dx) => [-2, 2, -1, 1, 0].map((dy) => ({ x: standing.x + dx, y: standing.y + dy })))
    .find((tile) => OUTDOOR.walkable(tile) && tappable(view, tile) && findPath(OUTDOOR, bFrom, tile) !== null);
  check(spot !== undefined, "自分の丸の近くに、B が立てるマスが映っている", { standing });
  const path = findPath(OUTDOOR, bFrom, spot);
  if (path !== null && path.length > 1) {
    b.send({ t: "move", map: OUTDOOR.id, path });
    await b.next("moved", (message) => message.memberId === bId);
  }
  check(await page.atTile(bId, spot, 15000), "B が近くのマスに着く");

  const others = await onlineList(page, me, bId, spot);

  await page.click("#say");
  await page.send("Input.insertText", { text: "やあ" });
  const sentAt = Date.now();
  await page.pressEnter();
  const said = await page.next("said", TIMEOUT_MS, (message) => message.memberId === me);
  check(said?.text === "やあ", "欄に打って Enter を押すと、自分の吹き出しが町に流れる", said);
  check((await page.evaluate<string>(`${SAY}.value`)) === "", "送ると、欄が空になる");
  const mine = await page.avatarUntil(me, (avatar) => avatar.bubble !== null);
  check(
    mine?.bubble?.text === "やあ" && overHead(mine.bubble, mine),
    "自分の丸の頭の上に、吹き出しが出る",
    mine,
  );

  const later = "あとから来た吹き出しは、前のものに替わる";
  b.send({ t: "say", text: "前の吹き出し" });
  b.send({ t: "say", text: later });
  b.send({ t: "stamp", id: "clap" });
  const bStamped = await b.next("stamped", (message) => message.memberId === bId);
  const other = await page.avatarUntil(bId, (avatar) => avatar.stamp?.hasImage === true && avatar.bubble?.text.replaceAll("\n", "") === later);
  const inPage = (point: Point) => point.x > 0 && point.x < view.width && point.y > 0 && point.y < view.height;
  check(
    other?.stamp?.stampId === "clap" && other.stamp.emoji === STAMPS.clap.emoji && other.stamp.hasImage && overHead(other.stamp, other) && inPage(other.stamp),
    "ほかの人（B）のスタンプが、B の丸の頭の上に、画面の中に出る",
    other,
  );
  check(
    other.bubble !== null && overHead(other.bubble, other) && other.stamp.y <= other.bubble.top + 1,
    "B の吹き出しも B の頭の上に出て、あとの吹き出しが前のものに替わる。スタンプは吹き出しの上に出る",
    other,
  );
  // B は自分の丸から 2〜3 マス横（画面の端の近く）に立つ。吹き出しは、しっぽを B に向けたまま、画面の中に寄る。
  check(
    other.bubble.left >= 0 && other.bubble.right <= view.width,
    "画面の端の近くの人の吹き出しも、画面からはみ出さない",
    { bubble: other.bubble, body: other.body, width: view.width },
  );
  if (TALK_SCREENSHOT !== undefined) {
    // スタンプは、出てから 0.15 秒かけて大きくなる。大きくなりきってから撮る。
    await sleep(300);
    await page.screenshot(TALK_SCREENSHOT);
    console.log(`    吹き出しとスタンプの出ている画面を ${TALK_SCREENSHOT} に書いた`);
  }

  // B のスタンプと自分の吹き出しが消えるのを、パレットで送るより前に見始め、パレットのあとで結果を読む。パレットを送り終えてから
  // 見始めると、パレットに時間がかかった（遅い機械など）ときに、見始める前に B のスタンプが消えていて、消えた時刻が遅れて測れる。
  const stampGone = watchGone(page, bId, (avatar) => avatar.stamp, STAMP_SHOWN_MS + 2000);
  const bubbleGone = watchGone(page, me, (avatar) => avatar.bubble, SAY_SHOWN_MS + 2000);

  // パレットから、上限まで残りの回数だけスタンプを送る。最初の吹き出しが連投を数える窓（画面では TALK_WINDOW_MS より 0.5 秒長い）から出る前に送り切るよう、
  // 吹き出しとスタンプが消えるのを待つより先に送る。消えるのを待ってから送ると、最初の吹き出しが窓から出かかっていて、
  // 5 回目が窓の外になることがある（吹き出しの消える SAY_SHOWN_MS と窓の長さが同じため）。
  const chosen = STAMP_IDS.slice(0, TALK_LIMIT - 1);
  const closedAfterChoosing: boolean[] = [];
  for (const id of chosen) {
    await page.click("#stamp-button");
    await page.click(`#palette button[data-stamp="${id}"]`);
    closedAfterChoosing.push(await page.evaluate<boolean>(`document.getElementById("palette").hidden`));
  }
  const fromPalette: (MessageOf<"stamped"> | undefined)[] = [];
  for (const id of chosen) {
    fromPalette.push(await page.next("stamped", TIMEOUT_MS, (message) => message.memberId === me && message.stampId === id));
  }
  check(
    fromPalette.every((stamped) => stamped !== undefined) && closedAfterChoosing.every(Boolean),
    "スタンプのボタンでパレットを開いて選ぶと、自分のスタンプが町に流れ、パレットは閉じる",
    { chosen, fromPalette, closedAfterChoosing },
  );
  check(!page.has((message) => message.t === "moved" && message.memberId === me), "欄やパレットをタップしても、自分の丸は歩かない");

  check(
    await page.waitFor(TALK_STOPPED),
    `${TALK_WINDOW_MS / 1000} 秒のうちに ${TALK_LIMIT} 回話すと、送るボタンとスタンプのボタンが止まる`,
  );
  await page.click("#say");
  await page.send("Input.insertText", { text: "まだ" });
  await page.pressEnter();
  const early = await page.next("said", 700, (message) => message.memberId === me);
  check(
    early === undefined && (await page.evaluate<string>(`${SAY}.value`)) === "まだ",
    "止まっている間は、Enter を押しても送らず、打った文は欄に残る",
    early,
  );

  const stamp = await stampGone;
  const stampGoneAfter = stamp.goneAt === undefined ? undefined : stamp.goneAt - bStamped.at;
  check(
    stamp.shownAtStart &&
      stampGoneAfter !== undefined &&
      stampGoneAfter >= STAMP_SHOWN_MS - GONE_EARLY_MS &&
      stampGoneAfter <= STAMP_SHOWN_MS + GONE_LATE_MS,
    `スタンプは、出てから約 ${STAMP_SHOWN_MS / 1000} 秒で消える`,
    { shownAtStart: stamp.shownAtStart, stampGoneAfter },
  );
  const bubble = await bubbleGone;
  const bubbleGoneAfter = bubble.goneAt === undefined ? undefined : bubble.goneAt - said.at;
  check(
    bubble.shownAtStart &&
      bubbleGoneAfter !== undefined &&
      bubbleGoneAfter >= SAY_SHOWN_MS - GONE_EARLY_MS &&
      bubbleGoneAfter <= SAY_SHOWN_MS + GONE_LATE_MS,
    `吹き出しは、出てから約 ${SAY_SHOWN_MS / 1000} 秒で消える`,
    { shownAtStart: bubble.shownAtStart, bubbleGoneAfter },
  );

  const reopened = await page.waitFor(`!(${TALK_STOPPED})`, TALK_WINDOW_MS + 3000);
  const reopenedAfter = Date.now() - sentAt;
  check(
    reopened && reopenedAfter >= TALK_WINDOW_MS && reopenedAfter <= TALK_WINDOW_MS + 1500,
    `最初に話してから約 ${TALK_WINDOW_MS / 1000} 秒で、ボタンがまた使えるようになる`,
    { reopenedAfter },
  );
  await page.pressEnter();
  const late = await page.next("said", TIMEOUT_MS, (message) => message.memberId === me);
  check(late?.text === "まだ", "使えるようになってから Enter を押すと、欄に残っていた文が流れる", late);
  await b.close();
  const left = await page.waitFor(
    `!document.querySelector('#online-rows li[data-member-id="${bId}"]') && document.getElementById("online-count").textContent === "町に ${others} 人"`,
  );
  check(left, "B が町を出ると、上の段の人数が減り、一覧から B が消える");
}

// 上の段の、町にいる人の人数と名前と、押すと開く一覧。B は spot に立っている。返すのは、B を除いた人数。
async function onlineList(page: Page, me: string, bId: string, spot: Tile): Promise<number> {
  type Shown = { count: string; chips: number; more: string | null; clipped: boolean; rows: { id: string; text: string }[]; panel: boolean };
  const read = () =>
    page.evaluate<Shown>(
      `(() => { const byId = (id) => document.getElementById(id); const online = byId("online");
        return { count: byId("online-count").textContent, chips: [...byId("online-names").children].filter((c) => !c.hidden).length,
          more: byId("online-more").hidden ? null : byId("online-more").textContent,
          clipped: [...byId("online-names").children].some((c) => !c.hidden && c.getBoundingClientRect().right > byId("online-names").getBoundingClientRect().right + 0.5),
          rows: [...document.querySelectorAll("#online-rows li")].map((li) => ({ id: li.dataset.memberId, text: li.textContent })),
          panel: !byId("online-list").hidden }; })()`,
    );
  check(await page.waitFor(`!!document.querySelector('#online-rows li[data-member-id="${bId}"]')`), "B が町に入ると、町にいる人の一覧に B が足される");
  const shown = await read();
  const total = shown.rows.length;
  const hiddenCount = shown.more === null ? 0 : Number(shown.more.match(/\d+/)?.[0]);
  check(
    shown.count === `町に ${total} 人` && shown.chips + hiddenCount === total && !shown.clipped,
    "上の段に町にいる人数が出て、名前は 1 行に入るだけ出し、入らない人は「ほか N 人」にまとめる（名前が切れて出ない）",
    shown,
  );
  await page.click("#online");
  const area = regionAt(OUTDOOR, spot).name;
  const opened = await read();
  const bRow = opened.rows.find((row) => row.id === bId);
  check(
    opened.panel && opened.rows[0]?.id === me && opened.rows[0].text.includes("（自分）") && bRow?.text === `テスト B${area}`,
    "上の段を押すと、自分を先頭に、町にいる全員の名前と今いる区画の一覧が開く",
    { opened, area },
  );
  const box = await page.evaluate<{ top: number; bottom: number; header: number; talk: number }>(
    `(() => { const rect = (id) => document.getElementById(id).getBoundingClientRect();
      return { top: rect("online-list").top, bottom: rect("online-list").bottom, header: rect("online").bottom, talk: rect("talk").top }; })()`,
  );
  check(box.top >= box.header && box.bottom <= box.talk, "一覧は、上の段の下、吹き出しを打つ欄の上に出る", box);
  await page.click("#online-close");
  check(await page.waitFor(`document.getElementById("online-list").hidden`), "「閉じる」を押すと、一覧が閉じて町に戻る");
  return total - 1;
}

// GitHub で表示名を変えてログインし直したときと同じく、同じ ID・新しい名前の Cookie でつなぎ直す。名前の札も書き直す。
async function rename(page: Page, me: string): Promise<void> {
  await page.send("Network.setCookie", {
    name: SESSION_COOKIE,
    value: signedSession({ memberId: me, login: "test-a", name: "テスト A（新しい名前）" }),
    url: PAGE_URL,
    httpOnly: true,
    sameSite: "Lax",
  });
  await page.evaluate("window.dropSocket()");
  const renamed = await page.avatarUntil(me, (avatar) => avatar.name === "テスト A（新しい名前）");
  check(
    renamed !== undefined && (await snapshotOf(page, me)) !== undefined,
    "名前を変えてつなぎ直すと、自分の丸の名前の札が新しい名前になる",
    (await page.avatars()).find((avatar) => avatar.memberId === me),
  );
}

// 町の socket が受けた snapshot のうち、memberId として入ったもの。
async function snapshotOf(page: Page, memberId: string): Promise<MessageOf<"snapshot"> | undefined> {
  for (;;) {
    const snapshot = await page.next("snapshot");
    if (snapshot === undefined || snapshot.you === memberId) return snapshot;
  }
}

async function main(): Promise<void> {
  await withTownChrome("check-rejoin", run);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
