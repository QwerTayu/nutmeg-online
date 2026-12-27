import { roleNumber } from "../shared/src/design-tokens.ts";
import { pathLength } from "../shared/src/motion.ts";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { findPath } from "../client/src/path.ts";
import { is3D, selectTown, Page, withTownChrome } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { check, sleep } from "./peer.ts";
import { TOWN, OUTDOOR } from "./town.ts";

const townPage = selectTown();

const town = freshTown(),
  url = process.env.HARBOR_URL ?? "http://localhost:5183";
// 名札の横の印の色（client/src/town-scene.ts と同じ用途から取る）。
const MIC_ON = roleNumber("positive");
// 3D の札では暗い背景の上に文字用の赤を使う。
const MIC_OFF = roleNumber(is3D ? "danger-text" : "danger");
// Headless Shell では別のタブを開いても元のページが隠れない。
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
if (!process.env.CHROME && existsSync(chrome)) process.env.CHROME = chrome;
const flags = [
  "--headless=new",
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
const sink=AudioContext.prototype.setSinkId;
AudioContext.prototype.setSinkId=async function(id){await sink.call(this,id);window.output=this.sinkId};
const gum=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
navigator.mediaDevices.getUserMedia=opts=>{window.constraints=opts.audio;return gum(opts)};
window.clips=[];
window.jobs=[];
window.requests=[];
const NativeWorker=window.Worker;
window.Worker=class extends NativeWorker {
  postMessage(data,...args){jobs.push(data.voice);super.postMessage(data,...args)}
  constructor(url,options){
    // 町を組み立てる Worker を音声合成の回数に含めない。
    if (options?.name === "town3d-world") return new NativeWorker(url, options);
    const script = "const send=self.postMessage.bind(self);self.postMessage=(data,opts)=>{send({urls:performance.getEntriesByType('resource').map(e=>e.name)});send(data,opts)};import " + JSON.stringify(String(url));
    super(URL.createObjectURL(new Blob([script],{type:"text/javascript"})),options);
    this.addEventListener("message",event=>{
      if(event.data?.urls){requests.push(...event.data.urls);event.stopImmediatePropagation()}
      else if(event.data?.audio)clips.push(event.data.audio.length);
    });
  }
};
window.pcs=[];
window.sender=()=>pcs.flatMap(pc=>pc.getSenders()).find(s=>s.track?.readyState==="live")?.track;
window.RTCPeerConnection=class extends RTCPeerConnection{constructor(...args){super(...args);pcs.push(this)}};
window.receiving=async()=>{for(const pc of pcs)if(pc.connectionState==="connected")for(const s of (await pc.getStats()).values())if(s.type==="inbound-rtp"&&s.packetsReceived>50)return true;return false};
`,
  });
  await page.loading(() => page.send("Page.navigate", { url: townPage(url) }));
  await page.townReady();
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
  check(await color(MIC_OFF), "初めは赤");
  const page = speaker.page;
  const shot = async (name: string) => {
    if (process.env.VOICE_SHOTS) await page.screenshot(process.env.VOICE_SHOTS + "/" + name + ".png");
  };
  await shot("off");
  for (const kind of ["mic", "speaker"]) {
    await page.click("#" + kind + "-choose");
    const selector = "#" + kind + "-devices label:last-child input";
    check(await page.waitFor(`document.querySelector("${selector}")?.value`), kind + " の一覧が開く");
    await page.click(selector);
    check(await page.waitFor(`localStorage.${kind}Device === document.querySelector("${selector}").value`), kind + " の選択を保存する");
    if (kind === "speaker") check(await page.waitFor("window.output === localStorage.speakerDevice"), "音の出し先が切り替わる");
    await shot(kind);
    await page.click("#" + kind + "-choose");
  }
  await speaker.page.click("#mic");
  check(
    (await listener.page.waitFor(`avatarsOnScreen().some(p=>p.mic===${MIC_ON})`, 12000)) && (await color(MIC_ON)),
    "話す人は緑",
  );
  await hear();
  check(await page.evaluate<boolean>("constraints.deviceId?.exact === localStorage.micDevice"), "選んだマイクを使う");
  await shot("on");
  check(await page.waitFor('document.querySelector("#mic.speaking")'), "入力音があると緑の枠が付く");
  await sleep(80);
  await shot("speaking");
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
  const roundTrip = async (target: Page, stop = false) => {
    const tab = await Page.open(target === page ? a : b, "about:blank");
    await tab.send("Page.bringToFront");
    check(await target.waitFor("document.hidden"), "町を隠す");
    if (stop) {
      check(await target.evaluate<boolean>("!!sender()"), "隠しただけではマイクは止まらない");
      await target.evaluate("sender().stop()");
    }
    await target.send("Page.bringToFront");
    check(await target.waitFor("!document.hidden"), "町に戻る");
  };
  const on = 'document.querySelector("#mic[aria-pressed=true]") && !!sender()';
  for (const reason of ["停止", "非表示中の停止", "町の再接続"]) {
    await listener.page.evaluate("window.before=pcs.length");
    if (reason === "非表示中の停止") {
      await roundTrip(page, true);
    } else {
      await page.evaluate(reason === "町の再接続" ? "dropSocket()" : "sender().stop()");
    }
    check(await page.waitFor(on, 15000), reason + "後にマイクが入に戻る");
    check(await listener.page.waitFor(
      "pcs.slice(before).some(pc=>pc.connectionState==='connected' && pc.getReceivers().some(r=>!r.track.muted))", 20000,
    ), reason + "後の新しい音声が届く");
  }
  await listener.page.evaluate(`window.packets=async()=>{
    const pc=pcs.find(p=>p.connectionState==="connected" && p.getReceivers().length);
    if(pc)for(const s of (await pc.getStats()).values())if(s.type==="inbound-rtp")return s.packetsReceived;
    return 0;
  }`);
  await roundTrip(listener.page);
  await listener.page.evaluate("packets().then(n=>window.previous=n)");
  check(await listener.page.waitFor("packets().then(n=>n>previous)", 20000), "戻った受信側に音声が届く");
  await page.click("#mic");
  await quiet();
  for (const hold of [false, true]) {
    if (hold) {
      await page.click("#mic");
      check(await page.waitFor(on), "押して話すに切り替える前はマイクが入");
      await page.evaluate('document.querySelector("#hold").click()');
    }
    await roundTrip(page);
    await sleep(500);
    check(await page.evaluate<boolean>('!sender() && !!document.querySelector("#mic[aria-pressed=false]")'),
      hold ? "押して話すときは復帰しない" : "自分で切ったら復帰しない");
  }
  await page.evaluate('document.querySelector("#hold").click()');
  await page.click("#mic");
  check(await page.waitFor(on), "許可を取り消す前はマイクが入");
  await page.evaluate(`window.originalMic=navigator.mediaDevices.getUserMedia;
    window.attempts=0;
    navigator.mediaDevices.getUserMedia=async()=>{attempts++;throw new DOMException("", "NotAllowedError")};
    sender().stop()`);
  check(await page.waitFor('document.querySelector("#mic[aria-pressed=false]") && attempts===1'), "許可がなければ切に戻る");
  await roundTrip(page);
  await sleep(500);
  check(await page.evaluate<boolean>("attempts===1"), "許可がなければ再試行しない");
  await page.evaluate("navigator.mediaDevices.getUserMedia=originalMic");
  await page.click("#mic");
  await hear();
  await listener.page.click("#speaker");
  await quiet();
  await say("mio");
  await sleep(600);
  check(await listener.page.evaluate<boolean>("!jobs.length && pcs.every(pc=>pc.signalingState==='closed')"), "スピーカーを切ると受信も合成もしない");
  await listener.page.click("#speaker");
  await hear();
  await page.click("#speaker");
  check(await page.waitFor('document.querySelector("#mic:disabled[aria-pressed=false]")'), "スピーカーを切るとマイクが無効になる");
  for (const mode of [true, false]) {
    check(await page.evaluate<boolean>(`(() => {
      const hold = document.querySelector("#hold");
      hold.checked = ${mode};
      const count = pcs.length;
      for (const type of ["keydown","keyup"]) window.dispatchEvent(new KeyboardEvent(type,{code:"Space"}));
      return pcs.length === count;
    })()`), "スピーカーを切るとスペースで送信しない（長押し " + mode + "）");
  }
  await sleep(300);
  await shot("muted");
  await page.click("#speaker");
  check(await page.waitFor('document.querySelector("#mic[aria-pressed=false]")'), "スピーカーを戻してもマイクは切れたまま");
  check(await color(MIC_OFF), "切ると赤");
  await quiet();
  const route = findPath(OUTDOOR, TOWN.spawn.tile, OUTDOOR.doors[0]!.tile)!;
  async function walk(who: typeof speaker, path: readonly (typeof TOWN.spawn.tile)[]) {
    await who.page.evaluate(`townSocket.send(JSON.stringify(${JSON.stringify({ t: "move", map: OUTDOOR.id, path })}))`);
    const m = await who.page.next("moved", 5000, (m) => m.memberId === who.memberId);
    check(!!m, "歩き始める");
    await sleep((1000 * pathLength(m.motion.path)) / m.motion.speed + 500);
  }
  const outside = route.slice(0, -1);
  async function say(voice: string) {
    await speaker.page.evaluate(`(()=>{
      const select=document.querySelector("#speech-voice");
      select.value="${voice}";
      select.dispatchEvent(new Event("change"));
      document.querySelector("#say").value="こんにちは";
      document.querySelector("#talk").requestSubmit();
    })()`);
    const said = await listener.page.next("said", 5000, m => m.memberId === speaker.memberId);
    check(said?.voice === voice, "選んだ声が届く " + voice);
  }
  await say("mio");
  check(await listener.page.waitFor("clips[0]>0", 20000), "近くの文を合成する");
  await say("yamato");
  check(await listener.page.waitFor("clips[1]>0 && clips[1]!==clips[0]", 20000), "声でサンプル数が変わる");
  console.log(await listener.page.evaluate('({clips,models:[...new Set(requests.filter(u=>u.includes("/speech/")))]})'));
  check(await listener.page.evaluate<boolean>(`new Set(requests.filter(u=>/gguf|words.tsv/.test(u))).size===3 &&
    requests.every(u=>new URL(u).origin===location.origin)`), "モデルと辞書は自サイトから取る");
  await speaker.page.click("#mic");
  await hear();
  await walk(listener, outside);
  await say("mio");
  await quiet();
  check(await listener.page.evaluate<boolean>('jobs.join() === "mio,yamato"'), "遠くでは合成しない");
  await walk(speaker, outside);
  await hear();
  await walk(listener, route.slice(-2));
  await quiet();
  await say("yamato");
  await sleep(800);
  check(await listener.page.evaluate<boolean>("jobs.length===2 && clips.length===2"), "別の地図では合成しない");
  if (calls.length)
    check(
      ["remote", "local", "renegotiate", "close"].every((op) => calls.includes(op)),
      "SFU が配信、受信、応答、停止を受けた",
    );
}
await withTownChrome(
  "voice-a",
  async (a) => {
    const server = await fake(await Page.open(a));
    try {
      await withTownChrome("voice-b", (b) => verify(a, b), flags);
    } finally {
      server.close();
    }
  },
  flags,
);
