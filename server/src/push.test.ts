import { expect, it, vi } from "vitest";
import type { Env } from "./env";
import { due, eligible, pushApi } from "./push";
import { decode, deliver, encode, encrypt } from "./web-push";
import { signSession } from "./session";
import { githubMemberId } from "@nutmeg/shared";

const device = {
  endpoint: "https://example.com",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
};

it("RFC 8291 Appendix A", async () => {
  const raw = decode("BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8");
  const alg = { name: "ECDH", namedCurve: "P-256" };
  const publicKey = await crypto.subtle.importKey("raw", raw, alg, true, []);
  const privateKey = await crypto.subtle.importKey("jwk", {
    kty: "EC", crv: "P-256", x: encode(raw.slice(1, 33)), y: encode(raw.slice(33)),
    d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  }, alg, false, ["deriveBits"]);
  const body = await encrypt(device, "When I grow up, I want to be a watermelon", decode("DGv6ra1nlYgDCS1FRnbzlw"), { publicKey, privateKey });
  expect(encode(body.slice(86))).toBe("8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ");
});

it("本人・在室中・ボット・選択外を除き、日本時間で判定する", () => {
  const accepts = (hour: number, visitor = "2", selected: string | null = null, start = 8, end = 23, here: string[] = []) =>
    eligible({ member: 1, selected, start, end }, visitor, new Set(here), Date.UTC(2026, 0, 1, hour - 9));
  expect([7, 8, 22, 23].map(h => accepts(h))).toEqual([false, true, true, false]);
  expect([21, 22, 0, 5].map(h => accepts(h, "2", '["2"]', 22, 5))).toEqual([false, true, true, false]);
  expect(accepts(9, "1")).toBe(false);
  expect(accepts(9, "bot:1")).toBe(false);
  expect(accepts(9, "2", '["3"]')).toBe(false);
  expect(accepts(9, "2", null, 8, 23, ["1"])).toBe(false);
});

it("30 分ちょうどで再開", () => {
  expect(due(undefined, 1)).toBe(true);
  expect(due(1, 1800000)).toBe(false);
  expect(due(1, 1800001)).toBe(true);
});

it.each([404, 410, 429, 201])("宛先の失効判定 %i", async status => {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
  const run = vi.fn();
  const DB = { prepare: vi.fn(() => ({ bind: () => ({ run }) })) };
  const secret = await crypto.subtle.exportKey("pkcs8", pair.privateKey) as ArrayBuffer;
  vi.stubGlobal("fetch", async (_url: string, options: RequestInit) => {
    const authorization = new Headers(options.headers).get("Authorization")!;
    const [header, claims, signature] = authorization.slice(8).split(",")[0]!.split(".");
    expect(JSON.parse(new TextDecoder().decode(decode(claims!))).aud).toBe("https://example.com");
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pair.publicKey,
      decode(signature!), new TextEncoder().encode(header + "." + claims))).toBe(true);
    return new Response(null, { status });
  });
  try {
    await deliver({ DB, VAPID_PRIVATE_KEY: encode(new Uint8Array(secret)) } as unknown as Env, device, "test");
    expect(run).toHaveBeenCalledTimes(status === 404 || status === 410 ? 1 : 0);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("URL や本文に他人の ID を入れても本人の設定だけを読む・書く", async () => {
  const cookie = "session=" + await signSession({ memberId: githubMemberId(1)!, name: "octocat", login: "octocat", exp: Date.now() + 60000 }, "test");
  const bind = vi.fn(() => ({ first: () => null, all: () => ({ results: [] }), run: vi.fn() }));
  const env = { SESSION_SECRET: "test", DB: { prepare: () => ({ bind }) } } as unknown as Env;
  const url = "https://example.com/auth/me/push?member=2";
  const headers = { cookie, "Content-Type": "application/json" };
  expect((await pushApi(new Request(url), env)).status).toBe(401);
  expect((await pushApi(new Request(url, { headers }), env)).status).toBe(200);
  expect(bind).toHaveBeenNthCalledWith(1, 1);
  const body = JSON.stringify({ member: 2, selected: null, start: 9, end: 22 });
  expect((await pushApi(new Request(url, { headers, body, method: "PUT" }), env)).status).toBe(204);
  expect(bind).toHaveBeenLastCalledWith(1, null, 9, 22);
});
