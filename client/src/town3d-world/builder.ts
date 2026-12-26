import type { Job, JobName, Jobs } from "./shapes";

// 町を組み立てる仕事（shapes.ts）を頼む口。建物 1 つの面を作るのに、速い機械でも 0.2 秒ほどかかる。
// 画面の側でするとそのあいだ動けなくなるので、Worker に任せ、できた順に町に置く。
export type Builder = <K extends JobName>(name: K, ...args: Parameters<Jobs[K]>) => Promise<ReturnType<Jobs[K]>>;
type Waiting = { readonly resolve: (value: never) => void; readonly reject: (reason: Error) => void };

// 町を組み立てる Worker の数。スマホでも空いている CPU の数に収める。
const WORKERS = 2;
export function makeBuilder(workers = WORKERS): Builder {
  const crew = Array.from({ length: workers }, () => ({ worker: undefined as Worker | undefined, waiting: new Map<number, Waiting>() }));
  const hire = (member: (typeof crew)[number]): Worker => {
    const { waiting } = member, worker = new Worker(new URL("./shapes.worker.ts", import.meta.url), { type: "module", name: "town3d-world" });
    worker.onmessage = ({ data }: MessageEvent<{ id: number; result: never } | { id: number; error: string }>) => {
      const { id } = data, job = waiting.get(id);
      if ("error" in data) job?.reject(new Error(`町を組み立てられない: ${data.error}`));
      else job?.resolve(data.result);
      waiting.delete(id);
    };
    // Worker を読み込めなかったとき。待っている仕事を全部やめる。この Worker はもう返事をしないので、次に頼まれたら作り直す。
    worker.onerror = event => {
      worker.terminate();
      member.worker = undefined;
      for (const { reject } of waiting.values()) reject(new Error(`町を組み立てられない: ${event.message}`));
      waiting.clear();
    };
    return worker;
  };
  let last = 0;
  return (name, ...args) => new Promise((resolve, reject) => {
    // 待っている仕事の少ない方に頼む
    const member = crew.reduce((a, b) => (b.waiting.size < a.waiting.size ? b : a)), worker = (member.worker ??= hire(member));
    member.waiting.set(++last, { resolve, reject });
    worker.postMessage({ id: last, job: [name, ...args] as unknown as Job });
  });
}
