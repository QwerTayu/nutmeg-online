import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { DEV_TOWN_COOKIE, devVar } from "./dev-session.ts";

// 手元の wrangler dev に、GitHub と同じ形で署名した webhook を送る。payload は shared の見本から作る。
export const WEBHOOK_URL = `${process.env.WEBHOOK_URL ?? "http://127.0.0.1:8787"}/webhooks/github`;

// 偽の活動の種類（pnpm dev:activity の引数）と、その webhook の X-GitHub-Event。
export const FAKE_EVENTS = { push: "push", merged: "pull_request", review: "pull_request_review" } as const;
export type FakeKind = keyof typeof FAKE_EVENTS;

// 活動した人。bot なら GitHub は type を "Bot" にして送る。
export type Actor = { readonly id: number; readonly login: string; readonly bot?: boolean };

type Json = Record<string, unknown>;

function fixture(name: string): Json {
  return JSON.parse(readFileSync(new URL(`../shared/src/fixtures/github/${name}.json`, import.meta.url), "utf8")) as Json;
}

// shared の見本の payload を、actor が at（ミリ秒）にした活動に書き換える。数える相手と時刻は、shared/src/activity.ts が読むところ。
export function fakeEvent(kind: FakeKind, actor: Actor, at: number): { event: string; body: string } {
  const user = { login: actor.login, id: actor.id, type: actor.bot ? "Bot" : "User" };
  const iso = new Date(at).toISOString();
  switch (kind) {
    case "push": {
      const payload = fixture("push");
      // GitHub は push の時刻を秒で送る。
      return { event: FAKE_EVENTS.push, body: JSON.stringify({ ...payload, sender: user, repository: { ...(payload.repository as Json), pushed_at: Math.floor(at / 1000) } }) };
    }
    case "merged": {
      const payload = fixture("pull_request_closed");
      const pr = { ...(payload.pull_request as Json), user, merged_at: iso, closed_at: iso, updated_at: iso };
      return { event: FAKE_EVENTS.merged, body: JSON.stringify({ ...payload, pull_request: pr }) };
    }
    case "review": {
      const payload = fixture("pull_request_review");
      const review = { ...(payload.review as Json), user, submitted_at: iso };
      return { event: FAKE_EVENTS.review, body: JSON.stringify({ ...payload, review, sender: user }) };
    }
  }
}

// GitHub と同じく、本文に webhook の secret で HMAC-SHA256 の署名を付ける。
export function sign(body: string, secret = devVar("GITHUB_WEBHOOK_SECRET")): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

// 送った配達の ID と、Worker の返した status を返す。同じ配達を送り直すときは、deliveryId を渡す。
// town を渡すと、手元の wrangler dev でだけ、その町に届く（dev-session.ts の DEV_TOWN_COOKIE）。signature に null を渡すと、署名を付けない。
export async function postWebhook({
  event,
  body,
  deliveryId = randomUUID(),
  signature = sign(body),
  town,
}: {
  event: string;
  body: string;
  deliveryId?: string;
  signature?: string | null;
  town?: string;
}): Promise<{ status: number; deliveryId: string }> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "GitHub-Hookshot/nutmeg-dev",
    "X-GitHub-Event": event,
    "X-GitHub-Delivery": deliveryId,
  };
  if (signature !== null) headers["X-Hub-Signature-256"] = signature;
  if (town !== undefined) headers.Cookie = `${DEV_TOWN_COOKIE}=${town}`;
  const response = await fetch(WEBHOOK_URL, { method: "POST", headers, body });
  return { status: response.status, deliveryId };
}
