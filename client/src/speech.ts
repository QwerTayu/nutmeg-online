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

// 声と読み上げの欄は、最初の画面とメニューで同じものを使う。町に入る前から選べるよう、先に端末の値を入れる。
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

  constructor() {
    this.audio.onstatechange = () => this.next();
    const resume = () => void this.audio.resume();
    window.addEventListener("pointerdown", resume);
    window.addEventListener("keydown", resume);
    this.enabled.addEventListener("change", () => {
      if (!this.enabled.checked) this.clear();
    });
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
    if (this.failed) return;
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
