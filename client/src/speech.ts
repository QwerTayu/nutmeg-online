import { bindDevices } from "./devices";
import { volume, type Placed, type Town } from "@nutmeg/shared";
import type { TownConnection, Said } from "./connection";
import { element } from "./element";

export function speechLevel(enabled: boolean, layout: Town, me: Placed | undefined, other: Placed | undefined, now: number) {
  return enabled && me && other ? volume(layout, me, other, now) : 0;
}

export function enqueue<T>(waiting: T[], item: T) {
  waiting.push(item);
  if (waiting.length > 3) waiting.shift();
}

export function bindSpeechSettings() {
  const voice = element("speech-voice", HTMLSelectElement);
  voice.value = localStorage.speechVoice === "yamato" ? "yamato" : "mio";
  voice.addEventListener("change", () => { localStorage.speechVoice = voice.value });
  // 見本は client/scripts/speech-samples.ts で前もって作った音。モデルを読み込まずにすぐ鳴らせる。
  const sample = new Audio();
  element("speech-sample", HTMLButtonElement).addEventListener("click", (event) => {
    event.preventDefault();
    sample.src = `/speech/samples/${voice.value}.wav`;
    void sample.play().catch(() => {});
  });
  const hold = element("hold", HTMLInputElement);
  hold.checked = localStorage.voiceMode === "hold";
  hold.onchange = () => { localStorage.voiceMode = hold.checked ? "hold" : "toggle" };
  const enabled = element("read-aloud", HTMLInputElement);
  enabled.checked = localStorage.readAloud !== "off";
  enabled.addEventListener("change", () => { localStorage.readAloud = enabled.checked ? "on" : "off" });
}

export class Speech {
  readonly audio = new AudioContext();
  private enabled = element("read-aloud", HTMLInputElement);
  private waiting: { message: Said; level: number }[] = [];
  private worker?: Worker;
  private playing?: AudioBufferSourceNode;
  private busy = false;
  private failed = false;

  readonly hold = element("hold", HTMLInputElement);
  readonly speaker = element("speaker", HTMLButtonElement);
  listening = localStorage.speaker !== "off";
  // 町とつなぎ直しても、このページで自分で入にしたことは覚えておく。
  micWanted = false;

  constructor() {
    this.hold.parentElement!.remove();
    element("speaker-panel", HTMLDivElement).append(this.enabled.parentElement!);
    this.speaker.setAttribute("aria-pressed", String(this.listening));
    this.speaker.onclick = () => {
      this.listening = !this.listening;
      localStorage.speaker = this.listening ? "on" : "off";
      this.speaker.setAttribute("aria-pressed", String(this.listening));
      if (!this.listening) {
        this.micWanted = false;
        this.clear();
      }
    };
    bindDevices("speaker", id => void this.output(id));
    if (localStorage.speakerDevice) void this.output(localStorage.speakerDevice);
    this.audio.onstatechange = () => this.next();
    const resume = () => void this.audio.resume();
    window.addEventListener("pointerdown", resume);
    window.addEventListener("keydown", resume);
    this.enabled.addEventListener("change", () => {
      if (!this.enabled.checked) this.clear();
    });
  }

  private async output(id: string) {
    const audio = this.audio as AudioContext & { setSinkId?: (id: string) => Promise<void> };
    if (!audio.setSinkId) return;
    try {
      await audio.setSinkId(id);
    } catch {
      if (id && localStorage.speakerDevice === id) {
        localStorage.speakerDevice = "";
        await audio.setSinkId("").catch(() => {});
      }
    }
  }

  clear() {
    this.waiting.length = 0;
    this.worker?.terminate();
    delete this.worker;
    this.playing?.stop();
    delete this.playing;
    this.busy = false;
  }

  receive(town: TownConnection, message: Said) {
    if (!this.listening || this.failed) return;
    const level = speechLevel(this.enabled.checked, town.layout, town.you ? town.members.get(town.you) : undefined,
      town.members.get(message.memberId), town.serverNow());
    if (!level) return;
    enqueue(this.waiting, { message, level });
    this.next();
  }

  private next() {
    if (this.busy || this.audio.state !== "running") return;
    const item = this.waiting.shift();
    if (!item) return;
    this.busy = true;
    const fail = () => {
      this.failed = true;
      this.clear();
    };
    try {
      const worker = this.worker ??= new Worker(new URL("./speech-worker.ts", import.meta.url), { type: "module" });
      worker.onerror = fail;
      worker.onmessage = ({ data }) => {
        if (worker !== this.worker) return;
        if (!data) return fail();
        const done = () => {
          if (worker !== this.worker) return;
          delete this.playing;
          this.busy = false;
          this.next();
        };
        if (!data.audio.length) return done();
        const source = this.playing = this.audio.createBufferSource();
        source.buffer = this.audio.createBuffer(1, data.audio.length, data.sampleRate);
        source.buffer.copyToChannel(data.audio, 0);
        const gain = this.audio.createGain();
        gain.gain.value = item.level;
        source.connect(gain).connect(this.audio.destination);
        source.onended = done;
        source.start();
      };
      worker.postMessage(item.message);
    } catch {
      fail();
    }
  }
}
