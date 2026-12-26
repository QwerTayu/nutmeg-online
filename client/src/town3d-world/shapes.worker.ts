import { type Job, work } from "./shapes";

// 町を組み立てる仕事を、画面を止めずにする Worker。頼まれた順に 1 つずつ片付ける（頼む側は builder.ts）。

// 返す値の中にある ArrayBuffer。写さずに渡す。
function buffers(value: unknown, found = new Set<ArrayBuffer>()): Set<ArrayBuffer> {
  if (ArrayBuffer.isView(value)) { if (value.buffer instanceof ArrayBuffer) found.add(value.buffer); }
  else if (typeof value === "object" && value !== null) for (const part of Object.values(value)) buffers(part, found);
  return found;
}
self.onmessage = ({ data: { id, job } }: MessageEvent<{ id: number; job: Job }>) => {
  try {
    const result = work(job);
    self.postMessage({ id, result }, { transfer: [...buffers(result)] });
  } catch (error) {
    // できなかった仕事だけを知らせ、あとの仕事を続ける。
    self.postMessage({ id, error: String(error) });
  }
};
