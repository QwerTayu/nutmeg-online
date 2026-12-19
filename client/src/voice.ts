import { MAX_LISTEN, volume, type Speaker, type MemberId } from "@nutmeg/shared";
import type { TownConnection } from "./connection";
import { keysBlocked } from "./keys";

type Reply = { seq: number; error?: boolean; id: string; description: RTCSessionDescriptionInit };
type Call = { pc: RTCPeerConnection; id?: string; gain?: GainNode };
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
  private audio = new AudioContext();
  private calls = new Map<string, Call>();
  private retry = new Map<string, number>();
  private seq = 0;
  private pending = new Map<number, (reply: Reply) => void>();
  private button = document.createElement("button");
  private mode = document.createElement("label");
  private events = new AbortController();
  private interval: number;
  constructor(
    private town: TownConnection,
    private socket: WebSocket,
  ) {
    const button = this.button,
      hold = document.createElement("input");
    hold.type = "checkbox";
    hold.checked = localStorage.voiceMode === "hold";
    hold.onchange = () => {
      localStorage.voiceMode = hold.checked ? "hold" : "toggle";
      this.stop("mic");
    };
    this.mode.append(hold, "押している間だけ話す");
    document.querySelector("#menu")!.append(this.mode);
    button.type = "button";
    button.id = "mic";
    button.style.touchAction = "none";
    button.textContent = "マイク切";
    document.querySelector("#talk")!.prepend(button);
    const options = { signal: this.events.signal };
    const resume = () => {
      void this.audio.resume();
    };
    window.addEventListener("pointerdown", resume, options);
    window.addEventListener("keydown", resume, options);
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
    this.interval = window.setInterval(() => {
      if (keysBlocked()) release();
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
    void this.audio.close();
    this.button.remove();
    this.mode.remove();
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
    if (key === "mic") this.button.textContent = "マイク切";
    call.pc.getSenders().forEach((s) => s.track?.stop());
    call.pc.close();
    call.gain?.disconnect();
    if (call.id) void this.request("close", { id: call.id }).catch(() => {});
  }
  private toggle(on: boolean) {
    if (!on) this.stop("mic");
    else if (!this.calls.has("mic")) void this.start("mic");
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
        this.button.textContent = "接続中";
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const track = stream.getAudioTracks()[0]!;
        if (!current()) {
          track.stop();
          return;
        }
        track.onended = () => {
          if (current()) this.stop(key);
        };
        pc.addTransceiver(track, { direction: "sendonly" });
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
      else if (current()) this.button.textContent = "マイク入";
    } catch (e) {
      if (!current()) return;
      this.stop(key);
      if (key !== "mic") this.retry.set(key, Date.now() + 3000);
      if (key === "mic")
        this.button.textContent = e instanceof DOMException && e.name === "NotAllowedError" ? "マイク許可なし" : "接続失敗";
    }
  }
  private update() {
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
