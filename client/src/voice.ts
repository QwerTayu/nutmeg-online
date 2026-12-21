import { bindDevices, microphone } from "./devices";
import { element } from "./element";
import { MAX_LISTEN, volume, type Speaker, type MemberId } from "@nutmeg/shared";
import type { TownConnection } from "./connection";
import { keysBlocked } from "./keys";

type Reply = { seq: number; error?: boolean; id: string; description: RTCSessionDescriptionInit };
type Call = { pc: RTCPeerConnection; id?: string; gain?: GainNode; meter?: AnalyserNode };
export function micOn(listening: boolean, requested: boolean) {
  return listening && requested;
}
export function keepMic(requested: boolean, listening: boolean, hold: boolean) {
  return requested && listening && !hold;
}
export function space(on: boolean, hold: boolean, down: boolean, blocked: boolean) {
  return blocked ? on : hold ? down : down ? !on : on;
}
export function nearest(levels: Map<string, number>) {
  return [...levels].sort((a, b) => b[1] - a[1]).slice(0, MAX_LISTEN);
}
async function local(pc: RTCPeerConnection) {
  await pc.setLocalDescription();
  if (pc.iceGatheringState !== "complete")
    await new Promise<void>((done) => {
      const timer = setTimeout(done, 1800);
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === "complete") {
          clearTimeout(timer);
          done();
        }
      };
    });
  return pc.localDescription!.sdp;
}
export class Voice {
  speakers: Speaker[] = [];
  private get audio() { return this.town.speech.audio }
  private calls = new Map<string, Call>();
  private retry = new Map<string, number>();
  private seq = 0;
  private pending = new Map<number, (reply: Reply) => void>();
  private button: HTMLButtonElement;
  private speakingUntil = 0;
  private samples = new Float32Array(2048);
  private events = new AbortController();
  private interval: number;
  private lastRecovery = -Infinity;
  constructor(
    private town: TownConnection,
    private socket: WebSocket,
  ) {
    const { hold, speaker } = town.speech;
    const template = element("mic-template", HTMLTemplateElement);
    document.querySelector("#talk")!.prepend(template.content.cloneNode(true));
    const button = this.button = element("mic", HTMLButtonElement);
    element("mic-panel", HTMLDivElement).append(hold.parentElement!);
    const options = { signal: this.events.signal };
    hold.addEventListener("change", () => this.toggle(false), options);
    bindDevices("mic", () => {
      if (this.calls.has("mic")) {
        this.stop("mic");
        this.toggle(true);
      }
    }, options.signal);
    button.disabled = !town.speech.listening;
    speaker.addEventListener("click", () => {
      button.disabled = !town.speech.listening;
      if (button.disabled) this.toggle(false);
      this.update();
    }, options);
    const release = () => {
      if (hold.checked) this.stop("mic");
    };
    button.onclick = () => {
      if (!hold.checked) this.toggle(!this.calls.has("mic"));
    };
    button.onpointerdown = (e) => {
      if (hold.checked) {
        button.setPointerCapture(e.pointerId);
        this.toggle(true);
      }
    };
    button.onlostpointercapture = release;
    window.addEventListener("blur", release, options);
    const key = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      const down = e.type === "keydown";
      const blocked = !!keysBlocked() || e.isComposing || e.altKey || e.metaKey || e.ctrlKey;
      if (!blocked) e.preventDefault();
      if (!e.repeat) this.toggle(space(this.calls.has("mic"), hold.checked, down, down && blocked));
    };
    window.addEventListener("keydown", key, options);
    window.addEventListener("keyup", key, options);
    const resume = () => {
      if (document.hidden) {
        this.lastRecovery = -Infinity;
        return;
      }
      if (town.speech.listening && this.audio.state !== "running") void this.audio.resume().catch(() => {});
      for (const [key, { pc }] of this.calls) {
        if (key !== "mic" && pc.getReceivers().some(({ track }) => track.muted || track.readyState === "ended"))
          this.stop(key);
      }
      this.recoverMic();
      this.update();
    };
    document.addEventListener("visibilitychange", resume, options);
    window.addEventListener("pageshow", resume, options);
    this.recoverMic();
    this.interval = window.setInterval(() => {
      if (keysBlocked()) release();
      // track.stop() は ended イベントを送らない。
      this.recoverMic();
      this.update();
    }, 100);
  }
  receive(m: Reply | { speakers: Speaker[] }) {
    if ("speakers" in m) {
      this.speakers = m.speakers;
      this.update();
    } else {
      this.pending.get(m.seq)?.(m);
      this.pending.delete(m.seq);
    }
  }
  destroy() {
    clearInterval(this.interval);
    this.events.abort();
    for (const key of this.calls.keys()) this.stop(key);
    this.button.parentElement!.remove();
  }
  private request(action: string, data: object) {
    const seq = ++this.seq;
    return new Promise<Reply>((resolve, reject) => {
      if (this.socket.readyState !== WebSocket.OPEN) return reject();
      const timer = setTimeout(() => {
        this.pending.delete(seq);
        reject();
      }, 15000);
      this.pending.set(seq, (r) => {
        clearTimeout(timer);
        if (r.error) reject();
        else resolve(r);
      });
      this.socket.send(JSON.stringify({ t: "voice", seq, action, ...data }));
    });
  }
  private stop(key: string) {
    const call = this.calls.get(key);
    if (!call) return;
    this.calls.delete(key);
    if (key === "mic") {
      this.button.setAttribute("aria-pressed", "false");
      this.speakingUntil = 0;
      this.button.title = "";
      this.button.classList.remove("speaking");
    }
    call.pc.getSenders().forEach((s) => s.track?.stop());
    call.pc.close();
    call.gain?.disconnect();
    if (call.id) void this.request("close", { id: call.id }).catch(() => {});
  }
  private toggle(on: boolean) {
    const speech = this.town.speech;
    speech.micWanted = keepMic(on, speech.listening, speech.hold.checked);
    this.lastRecovery = -Infinity;
    if (!micOn(this.town.speech.listening, on)) this.stop("mic");
    else if (!this.calls.has("mic")) void this.start("mic");
  }
  private recoverMic() {
    const speech = this.town.speech;
    if (document.hidden || !keepMic(speech.micWanted, speech.listening, speech.hold.checked)) return;
    const call = this.calls.get("mic");
    if (call) {
      const track = call.pc.getSenders()[0]?.track;
      if (!track || (track.readyState === "live" && !track.muted)) return;
      this.stop("mic");
    }
    // 取り直した直後にも止まる機器で取得を繰り返さない。
    const now = performance.now();
    if (now - this.lastRecovery < 1000) {
      this.toggle(false);
      return;
    }
    this.lastRecovery = now;
    void this.start("mic");
  }
  private async start(key: string) {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] });
    const call: Call = { pc };
    this.calls.set(key, call);
    const current = () => this.calls.get(key) === call;
    pc.onconnectionstatechange = () => {
      if (current() && pc.connectionState === "failed") this.stop(key);
    };
    try {
      const mic = key === "mic";
      if (mic) {
        this.button.title = "接続中";
        this.button.setAttribute("aria-pressed", "true");
        const stream = await microphone();
        const track = stream.getAudioTracks()[0]!;
        if (!current()) {
          track.stop();
          return;
        }
        track.onended = () => {
          if (current()) {
            this.stop(key);
            this.recoverMic();
          }
        };
        track.onmute = () => {
          if (current()) this.recoverMic();
        };
        pc.addTransceiver(track, { direction: "sendonly" });
        call.meter = this.audio.createAnalyser();
        this.audio.createMediaStreamSource(stream).connect(call.meter);
      } else {
        const gain = this.audio.createGain();
        call.gain = gain;
        gain.gain.value = 0;
        gain.connect(this.audio.destination);
        pc.ontrack = (e) => {
          const stream = new MediaStream([e.track]);
          const audio = new Audio();
          audio.muted = true;
          audio.srcObject = stream;
          void audio.play().catch(() => {});
          this.audio.createMediaStreamSource(stream).connect(gain);
          e.track.onended = () => {
            audio.srcObject = null;
            if (current()) this.stop(key);
          };
        };
      }
      const sdp = mic ? await local(pc) : undefined;
      if (!current()) return;
      const r = mic ? await this.request("publish", { sdp }) : await this.request("listen", { source: key });
      if (!current()) {
        await this.request("close", { id: r.id });
        return;
      }
      call.id = r.id;
      await pc.setRemoteDescription(r.description);
      if (!mic) await this.request("answer", { id: r.id, sdp: await local(pc) });
      else if (current()) this.button.title = "マイク入";
    } catch (e) {
      if (!current()) return;
      this.stop(key);
      if (key !== "mic") this.retry.set(key, Date.now() + 3000);
      if (key === "mic") {
        if (this.socket.readyState === WebSocket.OPEN) this.town.speech.micWanted = false;
        this.button.title = e instanceof DOMException && e.name === "NotAllowedError" ? "マイク許可なし" : "接続失敗";
      }
    }
  }
  private update() {
    if (!this.town.speech.listening) {
      for (const key of this.calls.keys()) this.stop(key);
      return;
    }
    const meter = this.calls.get("mic")?.meter;
    if (meter) {
      meter.getFloatTimeDomainData(this.samples);
      const power = this.samples.reduce((sum, x) => sum + x * x, 0) / this.samples.length;
      // 音節の合間に枠がちらつかないよう、最後の入力から少し残す。
      if (power > 0.0004) this.speakingUntil = performance.now() + 300;
      this.button.classList.toggle("speaking", performance.now() < this.speakingUntil);
    }
    const me = this.town.you && this.town.members.get(this.town.you);
    const levels = new Map<string, number>();
    const now = this.town.serverNow();
    for (const { memberId, sessionId } of this.speakers) {
      const other = this.town.members.get(memberId as MemberId);
      if (!me || !other || me === other) continue;
      const level = volume(this.town.layout, me, other, now);
      if (level) levels.set(sessionId, level);
    }
    const selected = nearest(levels);
    const wanted = new Set(["mic", ...selected.map(([id]) => id)]);
    for (const key of this.retry.keys()) if (!wanted.has(key)) this.retry.delete(key);
    for (const key of this.calls.keys()) if (!wanted.has(key)) this.stop(key);
    for (const [sessionId, level] of selected) {
      if (!this.calls.has(sessionId) && Date.now() >= (this.retry.get(sessionId) ?? 0)) void this.start(sessionId);
      const gain = this.calls.get(sessionId)?.gain;
      gain?.gain.setTargetAtTime(level, this.audio.currentTime, 0.03);
    }
  }
}
