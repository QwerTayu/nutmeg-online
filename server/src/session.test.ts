import { githubMemberId } from "@nutmeg/shared";
import { describe, expect, test } from "vitest";
import { type Session, sessionOf, signSession, verifySession } from "./session";

const secret = "a-session-secret-for-tests";
const now = Date.parse("2026-12-16T12:00:00Z");
const memberId = githubMemberId(583231);
if (memberId === null) throw new Error("octocat の ID が MemberId にならない");
const session: Session = { memberId, login: "octocat", name: "The Octocat", exp: now + 60_000 };

describe("signSession and verifySession", () => {
  test("a signed session reads back as the same session", async () => {
    expect(await verifySession(await signSession(session, secret), secret, now)).toEqual(session);
  });

  test("keeps a display name outside ASCII", async () => {
    const japanese = { ...session, name: "テスト A" };
    expect(await verifySession(await signSession(japanese, secret), secret, now)).toEqual(japanese);
  });

  test("rejects a session whose contents were changed after signing", async () => {
    const [, signature] = (await signSession(session, secret)).split(".");
    const [otherPayload] = (await signSession({ ...session, memberId: "1" as Session["memberId"] }, secret)).split(".");
    expect(await verifySession(`${otherPayload}.${signature}`, secret, now)).toBeNull();
  });

  test("rejects a session signed with another secret", async () => {
    expect(await verifySession(await signSession(session, "another secret"), secret, now)).toBeNull();
  });

  test("rejects a session once it has expired", async () => {
    const value = await signSession(session, secret);
    expect(await verifySession(value, secret, session.exp - 1)).toEqual(session);
    expect(await verifySession(value, secret, session.exp)).toBeNull();
  });

  test.each([
    ["no cookie", null],
    ["an empty cookie", ""],
    ["a cookie without a signature", "eyJhIjoxfQ"],
    ["a cookie with an extra part", "a.b.c"],
    ["a cookie that is not base64url", "!!!.???"],
  ])("rejects %s", async (_, value) => {
    expect(await verifySession(value, secret, now)).toBeNull();
  });

  test("rejects a signed payload that is not a session", async () => {
    const notSession = { ...session, memberId: "not-a-number" } as unknown as Session;
    expect(await verifySession(await signSession(notSession, secret), secret, now)).toBeNull();
  });

  test("never verifies when the secret is not set", async () => {
    expect(await verifySession(await signSession(session, secret), "", now)).toBeNull();
  });
});

describe("sessionOf", () => {
  test("reads the session cookie among other cookies", async () => {
    const value = await signSession(session, secret);
    const request = new Request("https://example.com/ws", { headers: { Cookie: `theme=dark; session=${value}; lang=ja` } });
    expect(await sessionOf(request, secret, now)).toEqual(session);
  });

  test("is null without a session cookie", async () => {
    const request = new Request("https://example.com/ws", { headers: { Cookie: "theme=dark" } });
    expect(await sessionOf(request, secret, now)).toBeNull();
  });
});
