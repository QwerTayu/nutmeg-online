import { pathLength } from "../shared/src/motion.ts";
import { createServer } from "node:http";
import { findPath } from "../client/src/path.ts";
import { Page, withChrome } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { check, sleep } from "./peer.ts";
import { TOWN, OUTDOOR } from "./town.ts";

const town = freshTown(),
  url = process.env.HARBOR_URL ?? "http://localhost:5183";
const flags = [
  "--allow-loopback-in-peer-connection",
  "--disable-features=WebRtcHideLocalIpsWithMdns",
  "--disable-background-timer-throttling",
  "--use-fake-device-for-media-stream",
  "--use-fake-ui-for-media-stream",
  "--autoplay-policy=no-user-gesture-required",
];
const calls: string[] = [];
async function fake(page: Page) {
  await page.loading(() => page.send("Page.navigate", { url: url + "/auth/me" }));
  await page.evaluate(
    "window.peers={};navigator.mediaDevices.getUserMedia({audio:true}).then(s=>{window.mic=s.getAudioTracks()[0]})",
  );
  const server = createServer(async (req, res) => {
    try {
      let raw = "";
      for await (const part of req) raw += part;
      const path = req.url!.split("/sessions/")[1]!;
      if (path === "new" && raw) throw Error();
      const body = raw ? JSON.parse(raw) : {};
      const [id] = path.split("/");
      const op = body.tracks?.[0]?.location ?? path.split("/").at(-1);
      calls.push(op);
      const result = await page.evaluate(`(async()=>{
const id=${JSON.stringify(id)},body=${JSON.stringify(body)};
if(id==="new"){const sessionId=${JSON.stringify(crypto.randomUUID())};peers[sessionId]=new RTCPeerConnection();return {sessionId}}
const pc=peers[id],track=body.tracks?.[0];
if(!track){await pc.setRemoteDescription(body.sessionDescription);return {}}
if(!track.location){pc.close();delete peers[id];return {}}
if(track.location==="local")await pc.setRemoteDescription(body.sessionDescription);
else {
if(!peers[track.sessionId]?.getReceivers().length)throw Error();
pc.addTransceiver(mic,{direction:"sendonly"});
}
await pc.setLocalDescription();
if(pc.iceGatheringState!=="complete")await new Promise(resolve=>{pc.onicecandidate=e=>{if(!e.candidate)resolve()};setTimeout(resolve,2000)});
return {tracks:[{mid:"0"}],sessionDescription:pc.localDescription.toJSON()};
})()`);
      if (!result) throw Error();
      res.end(JSON.stringify(result));
    } catch {
      res.writeHead(500);
      res.end();
    }
  });
  await new Promise<void>((done) => server.listen(8799, "127.0.0.1", done));
  return server;
}
async function enter(port: number) {
  const page = await Page.open(port, "about:blank"),
    memberId = freshMemberId();
  const session = signedSession({ memberId, login: "octocat", name: "旅人" });
  for (const [name, value] of [
    [SESSION_COOKIE, session],
    [DEV_TOWN_COOKIE, town],
  ] as const)
    await page.send("Network.setCookie", { name, value, url, httpOnly: true });
  await page.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `
window.WebSocket=class extends WebSocket{constructor(...args){super(...args);if(this.url.endsWith("/ws"))window.townSocket=this}};
window.pcs=[];
window.RTCPeerConnection=class extends RTCPeerConnection{constructor(...args){super(...args);pcs.push(this)}};
window.receiving=async()=>{for(const pc of pcs)if(pc.connectionState==="connected")for(const s of (await pc.getStats()).values())if(s.type==="inbound-rtp"&&s.packetsReceived>50)return true;return false};
`,
  });
  await page.loading(() => page.send("Page.navigate", { url }));
  check(
    await page.waitFor(
      'document.querySelector("#mic") && window.avatarsOnScreen?.().length && !window.arrivalOnScreen()',
      15000,
    ),
    "マイクが出て船から降りた",
  );
  await page.evaluate("navigator.mediaDevices.getUserMedia({audio:true}).then(s=>s.getTracks().forEach(t=>t.stop()))");
  const snapshot = await page.next("snapshot");
  const start = snapshot?.members.find((m) => m.memberId === memberId)?.motion.path[0];
  check(!!start, "下船した位置を読める");
  return { page, memberId, start };
}
async function verify(a: number, b: number) {
  const [speaker, listener] = await Promise.all([enter(a), enter(b)]);
  const color = (n: number) =>
    listener.page.waitFor(`avatarsOnScreen().some(p=>p.memberId==="${speaker.memberId}"&&p.mic===${n})`);
  const hear = async () => {
    check(
      await listener.page.waitFor("pcs.some(p=>p.connectionState==='connected'&&p.getReceivers().length)", 18000),
      "近くの人の音声に接続する",
    );
    if (!calls.length) check(await listener.page.waitFor("receiving()", 20000), "本物の SFU から音声が届く");
    else check(calls.includes("renegotiate"), "偽の SFU に受信の応答を返す");
  };
  const quiet = async () =>
    check(await listener.page.waitFor("pcs.length>0&&pcs.every(pc=>pc.signalingState==='closed')"), "受信をやめる");
  await Promise.all(
    [speaker, listener].map(async (who) => {
      const path = findPath(OUTDOOR, who.start, TOWN.spawn.tile)!;
      if (path.length > 1) await walk(who, path);
    }),
  );
  check(await color(0xee4444), "初めは赤");
  await speaker.page.click("#mic");
  check(
    (await listener.page.waitFor("avatarsOnScreen().some(p=>p.mic===0x22cc66)", 12000)) && (await color(0x22cc66)),
    "話す人は緑",
  );
  await hear();
  if (process.env.VOICE_LIMIT_CHECK === "1") {
    check(calls.includes("remote"), "偽の SFU で上限を確かめる");
    for (const { page } of [listener, speaker]) {
      check(await page.waitFor(
        '!document.querySelector("#mic") && document.body.innerText.includes("今月はボイスチャットを使えません")',
        15000,
      ), "上限に達するとマイクが今月の停止表示に替わる");
    }
    await quiet();
    check(await speaker.page.waitFor("pcs.every(pc=>pc.signalingState==='closed')"), "配信も止まる");
    return;
  }
  await speaker.page.click("#mic");
  check(await color(0xee4444), "切ると赤");
  await quiet();
  const route = findPath(OUTDOOR, TOWN.spawn.tile, OUTDOOR.doors[0]!.tile)!;
  async function walk(who: typeof speaker, path: readonly (typeof TOWN.spawn.tile)[]) {
    await who.page.evaluate(`townSocket.send(JSON.stringify(${JSON.stringify({ t: "move", map: OUTDOOR.id, path })}))`);
    const m = await who.page.next("moved", 5000, (m) => m.memberId === who.memberId);
    check(!!m, "歩き始める");
    await sleep((1000 * pathLength(m.motion.path)) / m.motion.speed + 500);
  }
  const outside = route.slice(0, -1);
  await speaker.page.click("#mic");
  await hear();
  await walk(listener, outside);
  await quiet();
  await walk(speaker, outside);
  await hear();
  await walk(listener, route.slice(-2));
  await quiet();
  await sleep(800);
  if (calls.length)
    check(
      ["remote", "local", "renegotiate", "close"].every((op) => calls.includes(op)),
      "SFU が配信、受信、応答、停止を受けた",
    );
}
await withChrome(
  "voice-a",
  async (a) => {
    const server = await fake(await Page.open(a));
    try {
      await withChrome("voice-b", (b) => verify(a, b), flags);
    } finally {
      server.close();
    }
  },
  flags,
);
