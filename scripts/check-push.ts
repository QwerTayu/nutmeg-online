import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createECDH, createDecipheriv, hkdfSync, randomBytes, createPublicKey, verify } from "node:crypto";
import { freshMemberId, freshTown, signedSession, devVar } from "./dev-session.ts";
import { addMembers, removeMembers } from "./local-d1.ts";
import { Peer, sleep } from "./peer.ts";

const base = "http://127.0.0.1:8797";
const sink = "http://127.0.0.1:8798";
const town = freshTown();
const members = Array.from({ length: 4 }, (_, i) => ({ id: freshMemberId(), name: "octocat" + i, login: "octocat" + i }));
const visitor = members[3]!;
const receiver = createECDH("prime256v1");
const pub = receiver.generateKeys();
const auth = randomBytes(16);
const messages: string[] = [];
const server = createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk);
  const data = Buffer.concat(chunks);
  const sender = data.subarray(21, 86);
  const shared = receiver.computeSecret(sender);
  const info = Buffer.concat([Buffer.from("WebPush: info\0"), pub, sender]);
  const ikm = hkdfSync("sha256", shared, auth, info, 32);
  const derive = (label: string, length: number) =>
    Buffer.from(hkdfSync("sha256", Buffer.from(ikm), data.subarray(0, 16), "Content-Encoding: " + label + "\0", length));
  const cipher = createDecipheriv("aes-128-gcm", derive("aes128gcm", 16), derive("nonce", 12));
  cipher.setAuthTag(data.subarray(-16));
  const plain = Buffer.concat([cipher.update(data.subarray(86, -16)), cipher.final()]);
  assert.equal(plain.at(-1), 2);
  const [header, claims, signature] = req.headers.authorization!.split(",")[0]!.slice(8).split(".");
  const key = Buffer.from(devVar("VAPID_PUBLIC_KEY"), "base64url");
  const publicKey = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256",
    x: key.subarray(1, 33).toString("base64url"), y: key.subarray(33).toString("base64url") } });
  assert(verify("sha256", Buffer.from(header + "." + claims), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature!, "base64url")));
  assert.equal(JSON.parse(Buffer.from(claims!, "base64url").toString()).aud, sink);
  messages.push(req.url + ":" + JSON.parse(plain.subarray(0, -1).toString()).body);
  res.writeHead(201).end();
});
await new Promise<void>(resolve => server.listen(8798, "127.0.0.1", resolve));
const connect = (m: typeof visitor) => Peer.connect(base.replace("http", "ws"), m.name, m.id, { town });
addMembers(members);
try {
  const hour = (new Date().getUTCHours() + 9) % 24;
  for (const [i, m] of members.slice(0, 3).entries()) {
    const cookie = "session=" + signedSession({ ...m, memberId: m.id });
    const send = async (method: string, data: unknown) => {
      const result = await fetch(base + "/auth/me/push", {
        method, headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify(data),
      });
      assert.equal(result.status, 204);
    };
    await send("PUT", { selected: [visitor.id], start: (hour + (i === 2 ? 3 : 23)) % 24, end: (hour + (i === 2 ? 4 : 2)) % 24 });
    await send("POST", { endpoint: sink + "/" + i, keys: { auth: auth.toString("base64url"), p256dh: pub.toString("base64url") } });
  }
  const here = await connect(members[1]!);
  try {
    const expected = ["/0:" + visitor.name + "さんが町に来ました"];
    for (let i = 0; i < 2; i++) {
      const peer = await connect(visitor);
      await peer.close();
      await sleep(1200);
      assert.deepEqual(messages, expected);
    }
    console.log("復号・署名・不在者のみ・時間外・再入室 OK");
  } finally {
    await here.close();
  }
} finally {
  server.close();
  removeMembers(members);
}
