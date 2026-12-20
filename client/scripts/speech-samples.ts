// 声を選ぶ欄の「試しに聞く」で鳴らす見本を、町で使うのと同じモデルで作り、client/public/speech/samples/ に WAV で書く。
// モデルは開いている開発の画面（既定は http://localhost:5173）の /speech から読む。声やモデルを替えたら打ち直す。
import { writeFileSync, mkdirSync } from "node:fs";
import { load, limitPeak } from "chibi-runtime/tts";
import { SAMPLE_TEXT, SPEECH_VOICES } from "../src/speech-voices.ts";

const base = (process.env.PAGE_URL ?? "http://localhost:5173") + "/speech";
const out = new URL("../public/speech/samples/", import.meta.url);
mkdirSync(out, { recursive: true });
const speaker = await load("chibi-tts", { base });
for (const voice of SPEECH_VOICES) {
  const { audio, sampleRate } = speaker.speak(SAMPLE_TEXT, { voice });
  limitPeak(audio);
  writeFileSync(new URL(`${voice}.wav`, out), wav(audio, sampleRate));
  console.log(`${voice}.wav ${audio.length} samples`);
}

// 16 ビット・1 チャンネルの WAV。
function wav(audio: Float32Array, rate: number): Buffer {
  const data = Buffer.alloc(audio.length * 2);
  audio.forEach((v, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 2));
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}
