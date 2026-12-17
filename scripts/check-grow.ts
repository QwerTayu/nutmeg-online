import type { Facility, ServerMessage } from "@nutmeg/shared";
import { SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { localD1, sqlText } from "./local-d1.ts";
import { type MessageOf, Peer, check, sleep } from "./peer.ts";
import { type Actor, type FakeKind, fakeEvent, postWebhook } from "./webhook.ts";

// 段階 4 の終わりの条件（希望した人が PR をマージすると、町にいる人の画面で設備の段が上がり、速報が出る。
// 希望していない人の活動は数えない）を、署名した偽の webhook で確かめる。
// 手元の町の時計塔を建て終えないように、走らせるたびに新しい町（dev-session.ts の freshTown）で確かめる。
// 仮のメンバーは D1 に足し、終わったら消す。

const WORKER_URL = process.env.GROW_WORKER_URL ?? "http://127.0.0.1:8787";
const WS_URL = WORKER_URL.replace(/^http/, "ws");
// 流れなかったことを確かめるときに待つ長さ。Worker は町に知らせ終わってから 202 を返すので、届くならこれより早く届く。
const QUIET_MS = 500;
const MINUTE_MS = 60_000;

type Member = { readonly id: string; readonly login: string; readonly name: string };
type Setting = { readonly optedInAt: number | null; readonly org: string };

function member(login: string, name: string): Member {
  return { id: freshMemberId(), login, name };
}

function actor(m: Member, bot = false): Actor {
  return { id: Number(m.id), login: m.login, bot };
}

// ログインしたときと同じく、D1 の members に足す。活動を読む希望は、初めの値（オフ）のまま。
function addMembers(members: readonly Member[]): void {
  const now = Date.now();
  localD1(
    members
      .map(
        (m) =>
          `INSERT INTO members (github_id, login, name, avatar_url, first_seen_at, last_login_at) ` +
          `VALUES (${Number(m.id)}, ${sqlText(m.login)}, ${sqlText(m.name)}, '', ${now}, ${now})`,
      )
      .join("; "),
  );
}

function removeMembers(members: readonly Member[]): void {
  const ids = members.map((m) => Number(m.id)).join(", ");
  localD1(`DELETE FROM activities WHERE member_id IN (${ids}); DELETE FROM members WHERE github_id IN (${ids})`);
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

// 1 つの町で、希望の切り替えと、数える活動・数えない活動を確かめる。終わったときの時計塔は 15 資源（1/5、次の段まで 5/10）。
async function counting(town: string, a: Member, c: Member): Promise<void> {
  const o = await Peer.connect(WS_URL, "テスト 見る人 O", freshMemberId(), { town });
  const first = await o.next("snapshot");
  check(
    same(first.facility, { stage: 0, progress: 0 }) && first.news.length === 0,
    "新しい町の snapshot には、時計塔が 0/5 で、速報がない",
    { facility: first.facility, news: first.news },
  );
  const p = await Peer.connect(WS_URL, "テスト 見る人 P", freshMemberId(), { town });
  await p.next("snapshot");

  const anonymous = await setting(null);
  check(anonymous.status === 401, "ログインの Cookie がなければ、/auth/me/activity は 401", anonymous);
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
      half.atA.news.text === "テスト A さんの PR がマージされ、時計塔に資源が 5 届いた（次の段まで 5/10）",
    "希望した A の PR がマージされると、町にいる 2 人に同じ grew が届き、時計塔に 5 資源積まれる",
    half,
  );
  const second = await send("merged", actor(a), later, town);
  const built = await grewAtBoth(o, p);
  check(
    same(built.atA, built.atB) &&
      same(built.atA.facility, { stage: 1, progress: 0 }) &&
      built.atA.news.text === "テスト A さんの PR がマージされ、時計塔が 1 段建った（1/5）",
    "もう 1 件マージされると、時計塔が 1 段建ち（1/5）、町にいる 2 人に速報が出る",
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
      review.news.text === "テスト C さんがレビューし、時計塔に資源が 2 届いた（次の段まで 2/10）",
    "希望した C のレビューは、2 資源を積む",
    review,
  );
  await send("push", actor(a), later, town);
  const { atA: push, atB: pushAtP } = await grewAtBoth(o, p);
  check(
    same(push, pushAtP) &&
      same(push.facility, { stage: 1, progress: 3 }) &&
      push.news.text === "テスト A さんが push し、時計塔に資源が 1 届いた（次の段まで 3/10）",
    "希望した A の push は、1 資源を積む",
    push,
  );

  const lateJoiner = await Peer.connect(WS_URL, "テスト あとから来た人", freshMemberId(), { town });
  const late = await lateJoiner.next("snapshot");
  const texts = [half, built].map((g) => g.atA.news.text).concat(review.news.text, push.news.text);
  check(
    same(late.facility, { stage: 1, progress: 3 }) && same(late.news.map((item) => item.text), texts),
    "あとから入った人の snapshot に、今の時計塔（1/5、3/10）と、それまでの速報が古い順に入っている",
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
      tenth?.news.text === "テスト C さんの PR がマージされ、時計塔ができあがった（5/5）",
    "50 資源で、時計塔ができあがる（5/5）",
    tenth,
  );
  check(
    same(eleventh?.facility, { stage: 5, progress: 0 }) && eleventh?.news.text === "テスト C さんの PR がマージされた",
    "できあがったあとの活動は、資源を積まず、速報だけを出す",
    eleventh,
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
  const mainBefore = await mainTownFacility();
  addMembers([a, c]);
  try {
    await counting(freshTown(), a, c);
    await finishing(freshTown(), c);
  } finally {
    removeMembers([a, c]);
  }
  const mainAfter = await mainTownFacility();
  check(same(mainBefore, mainAfter), "Cookie で町を選ばない手元の町の時計塔は、確かめる前と変わらない", { mainBefore, mainAfter });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
