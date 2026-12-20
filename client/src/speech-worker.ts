import { load } from "chibi-runtime/tts";
import type { Said } from "./connection";

const speaker = load("chibi-tts", { base: location.origin + "/speech" });
self.onmessage = async ({ data }: MessageEvent<Said>) => {
  try {
    const { audio, sampleRate } = (await speaker).speak(data.text, { voice: data.voice });
    self.postMessage({ audio, sampleRate }, { transfer: [audio.buffer] });
  } catch {
    self.postMessage(null);
  }
};
