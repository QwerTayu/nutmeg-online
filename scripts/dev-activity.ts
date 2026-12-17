import { localD1, sqlText } from "./local-d1.ts";
import { FAKE_EVENTS, type FakeKind, fakeEvent, postWebhook } from "./webhook.ts";

// 手元の wrangler dev に、GitHub と同じ形で署名した偽の webhook を 1 通送り、手元の町に活動を届ける。
// 使い方: pnpm dev:activity <push|merged|review> [--login <GitHub のログイン名>]
// --login を付けなければ、手元の D1 でいちばん最近ログインしたメンバー（dev:guest などの仮のメンバーは除く）の活動にする。
// 活動の時刻は今。活動を読む希望がオフの人の活動は、送っても数えない（画面の右上のメニューでオンにできる）。

const USAGE = "使い方: pnpm dev:activity <push|merged|review> [--login <GitHub のログイン名>]";
// GitHub のログイン名の形。SQL に入れる前に確かめる。
const LOGIN = /^[A-Za-z0-9-]{1,39}$/;
// freshMemberId（dev-session.ts）が作る仮のメンバーの ID は、これ以上。
const FAKE_MEMBER_ID = 10 ** 12;

type Member = { id: number; login: string; name: string; optedInAt: number | null };

function parseArgs(args: readonly string[]): { kind: FakeKind; login: string | null } {
  const [kind, flag, login, ...rest] = args;
  if (kind === undefined || !Object.hasOwn(FAKE_EVENTS, kind) || rest.length > 0) throw new Error(USAGE);
  if (flag === undefined) return { kind: kind as FakeKind, login: null };
  if (flag !== "--login" || login === undefined || !LOGIN.test(login)) throw new Error(USAGE);
  return { kind: kind as FakeKind, login };
}

function findMember(login: string | null): Member {
  const where = login === null ? `github_id < ${FAKE_MEMBER_ID}` : `login = ${sqlText(login)}`;
  const [rows] = localD1(
    `SELECT github_id AS id, login, name, opted_in_at AS optedInAt FROM members WHERE ${where} ORDER BY last_login_at DESC LIMIT 1`,
  );
  const member = rows?.[0] as Member | undefined;
  if (member !== undefined) return member;
  throw new Error(
    login === null
      ? "手元の D1 にメンバーがいない。先に画面から GitHub でログインする"
      : `手元の D1 に ${login} がいない。その人が画面から GitHub でログインするか、--login を外す`,
  );
}

async function main(): Promise<void> {
  const { kind, login } = parseArgs(process.argv.slice(2));
  const member = findMember(login);
  if (member.optedInAt === null) {
    console.log(`${member.login} は活動を読む希望がオフなので、送っても数えない。画面の右上の「メニュー」でオンにできる。`);
  }
  const { event, body } = fakeEvent(kind, { id: member.id, login: member.login }, Date.now());
  const { status, deliveryId } = await postWebhook({ event, body });
  if (status !== 202) throw new Error(`Worker が ${status} を返した。pnpm dev:server のログを見る`);
  const [rows] = localD1(`SELECT COUNT(*) AS n FROM activities WHERE delivery_id = ${sqlText(deliveryId)}`);
  const counted = (rows?.[0] as { n: number } | undefined)?.n ?? 0;
  console.log(
    counted > 0
      ? `${member.name}（${member.login}）の ${kind} を送り、町の資源にした（配達 ${deliveryId}）。`
      : `${member.name}（${member.login}）の ${kind} を送ったが、数えなかった（配達 ${deliveryId}）。`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
