import type { ClientMessage, ServerMessage } from "@nutmeg/shared";
import { MAX_SAY_LENGTH, STAMP_IDS, TALK_LIMIT, TALK_WINDOW_MS } from "../shared/src/talk.ts";
import { freshMemberId } from "./dev-session.ts";
import { Peer, check, sleep } from "./peer.ts";

// 段階 3 の吹き出しとスタンプのうち、サーバーが受け持つところ（届け先・整え方・断るもの・連投の上限・残さないこと）を確かめる。
// 画面の頭の上に出るところは、check-rejoin が確かめる。

const BASE_URL = process.env.SYNC_URL ?? "ws://127.0.0.1:8787";
// 流れなかったことを確かめるときに待つ長さ。
const QUIET_MS = 500;
// 確かめるスクリプトとサーバーの時計のずれの見込み。どちらも手元の同じ時計で、snapshot から取ったずれを足している。
const CLOCK_SLACK_MS = 200;

type Talk = Extract<ServerMessage, { t: "said" | "stamped" }>;

function isTalkFrom(memberId: string): (message: ServerMessage) => message is Talk {
  return (message): message is Talk => (message.t === "said" || message.t === "stamped") && message.memberId === memberId;
}

async function main(): Promise<void> {
  const aId = freshMemberId();
  const bId = freshMemberId();
  const a = await Peer.connect(BASE_URL, "テスト A", aId);
  await a.next("snapshot");
  const b = await Peer.connect(BASE_URL, "テスト B", bId);
  await b.next("snapshot");
  await a.next("joined", (message) => message.presence.memberId === bId);

  const sentAt = a.serverNow();
  a.send({ t: "say", text: "  こんにちは\n\n  みなさん\t" });
  const saidAtB = await b.next("said", (message) => message.memberId === aId);
  check(saidAtB.text === "こんにちは みなさん", "A の吹き出しが、改行と前後の空白を整えた文で B に届く", saidAtB);
  const saidAtA = await a.next("said", (message) => message.memberId === aId);
  check(
    saidAtA.text === saidAtB.text && saidAtA.at === saidAtB.at,
    "話した A 自身にも、B と同じ said（同じ文・同じ at）が届く",
    { saidAtA, saidAtB },
  );
  check(
    saidAtB.at >= sentAt - CLOCK_SLACK_MS && saidAtB.at <= b.serverNow() + CLOCK_SLACK_MS,
    "said の at は、サーバーが受けた時刻",
    { sentAt, at: saidAtB.at, receivedAt: b.serverNow() },
  );

  a.send({ t: "say", text: "" });
  a.send({ t: "say", text: " \n\t　 " });
  a.send({ t: "say", text: "あ".repeat(MAX_SAY_LENGTH + 1) });
  a.send({ t: "say", text: "区切り" });
  const afterIgnored = await b.next("said", (message) => message.memberId === aId);
  check(
    afterIgnored.text === "区切り",
    `空の吹き出し・空白だけの吹き出し・${MAX_SAY_LENGTH} 字を超える吹き出しは流れず、B に次に届く said はそのあとの吹き出し`,
    afterIgnored,
  );

  a.send({ t: "stamp", id: "clap" });
  const stampedAtB = await b.next("stamped", (message) => message.memberId === aId);
  check(stampedAtB.stampId === "clap", "一覧にあるスタンプが B に届く", stampedAtB);
  const stampedAtA = await a.next("stamped", (message) => message.memberId === aId);
  check(stampedAtA.at === stampedAtB.at, "スタンプを送った A 自身にも、同じ stamped が届く", { stampedAtA, stampedAtB });
  a.sendRaw(JSON.stringify({ t: "stamp", id: "unknown" }));
  a.sendRaw(JSON.stringify({ t: "stamp", id: "__proto__" }));
  a.send({ t: "stamp", id: "done" });
  const afterUnknown = await b.next("stamped", (message) => message.memberId === aId);
  check(afterUnknown.stampId === "done", "一覧にないスタンプは流れず、B に次に届く stamped はそのあとのスタンプ", afterUnknown);

  // 連投の上限。C が吹き出しとスタンプを交互に TALK_LIMIT 回送り、続けてもう 2 回送る。A はここまでに 4 回話している。
  const cId = freshMemberId();
  const c = await Peer.connect(BASE_URL, "テスト C", cId);
  await c.next("snapshot");
  await b.next("joined", (message) => message.presence.memberId === cId);
  const burst: ClientMessage[] = Array.from({ length: TALK_LIMIT }, (_, i) =>
    i % 2 === 0 ? { t: "say", text: `連投 ${i + 1}` } : { t: "stamp", id: STAMP_IDS[i % STAMP_IDS.length] ?? "clap" },
  );
  for (const message of burst) c.send(message);
  c.send({ t: "say", text: "上限を超えた吹き出し" });
  c.send({ t: "stamp", id: "sweat" });
  const accepted: Talk[] = [];
  for (const sent of burst) {
    accepted.push(sent.t === "say" ? await b.next("said", (m) => m.memberId === cId) : await b.next("stamped", (m) => m.memberId === cId));
  }
  check(
    accepted.every((talk, i) => {
      const sent = burst[i];
      return talk.t === "said" ? sent?.t === "say" && talk.text === sent.text : sent?.t === "stamp" && talk.stampId === sent.id;
    }),
    `C が続けて送った吹き出しとスタンプのうち、${TALK_LIMIT} 回目までは B に届く`,
    accepted,
  );
  await sleep(QUIET_MS);
  check(
    !b.has(isTalkFrom(cId)),
    `${TALK_WINDOW_MS / 1000} 秒のうちに ${TALK_LIMIT + 1} 回目からの吹き出しとスタンプは、サーバーが捨てる`,
  );

  a.send({ t: "say", text: "A はまだ話せる" });
  const fromA = await b.next("said", (message) => message.memberId === aId);
  check(fromA.text === "A はまだ話せる", "上限は 1 人ずつ数える。C が上限に当たっている間も、A の吹き出しは届く", fromA);

  const [first] = accepted;
  if (first === undefined) throw new Error("C の吹き出しが 1 つも届いていない");
  await sleep(first.at + TALK_WINDOW_MS - c.serverNow() + CLOCK_SLACK_MS);
  c.send({ t: "say", text: "窓が開いたあと" });
  const reopened = await b.next("said", (message) => message.memberId === cId);
  check(
    reopened.text === "窓が開いたあと" && !b.has(isTalkFrom(cId)),
    `最初の 1 回から ${TALK_WINDOW_MS / 1000} 秒たつと、C の吹き出しがまた届く（捨てた分は、あとからも届かない）`,
    reopened,
  );

  // 吹き出しとスタンプは残さない。あとから入った人には見えない。
  const spoken = [saidAtB.text, afterIgnored.text, fromA.text, reopened.text, ...burst.flatMap((m) => (m.t === "say" ? [m.text] : []))];
  const d = await Peer.connect(BASE_URL, "テスト D", freshMemberId());
  const dSnapshot = await d.next("snapshot");
  // voyage は、D が港の船に乗れたときだけ付く。
  const keys = { snapshot: Object.keys(dSnapshot).filter((key) => key !== "voyage").sort(), members: [...new Set(dSnapshot.members.flatMap((m) => Object.keys(m)))].sort() };
  const json = JSON.stringify(dSnapshot);
  check(
    JSON.stringify(keys) === JSON.stringify({ snapshot: ["byShip", "facility", "members", "news", "serverNow", "t", "workshops", "you"], members: ["map", "memberId", "motion", "name"] }) &&
      !spoken.some((text) => json.includes(text)),
    "あとから入った D の snapshot に、吹き出しもスタンプも入っていない",
    keys,
  );
  await sleep(QUIET_MS);
  check(
    ![aId, bId, cId].some((memberId) => d.has(isTalkFrom(memberId))),
    "あとから入った D に、前の吹き出しとスタンプは流れない",
  );

  await Promise.all([a.close(), b.close(), c.close(), d.close()]);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
