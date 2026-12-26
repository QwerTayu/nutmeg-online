import { expect, test, vi } from "vitest";
import { makeBuilder } from "./builder";

test("1 つの仕事ができなくても、同じ Worker のほかの仕事は続ける", async () => {
  const crew: { onmessage?: (event: { data: unknown }) => void; ids: number[] }[] = [];
  vi.stubGlobal("Worker", class {
    ids: number[] = [];
    constructor() { crew.push(this); }
    postMessage({ id }: { id: number }) { this.ids.push(id); }
  });
  const builder = makeBuilder(), jobs = [1, 2, 3].map(() => builder("carpet"));
  const [first] = crew, [bad, good] = first!.ids;
  first!.onmessage!({ data: { id: bad, error: "boom" } });
  first!.onmessage!({ data: { id: good, result: "ok" } });
  await expect(jobs[bad! - 1]).rejects.toThrow("boom");
  await expect(jobs[good! - 1]).resolves.toBe("ok");
  vi.unstubAllGlobals();
});

test("Worker を読み込めなかったら、待っている仕事をやめ、次の仕事は作り直した Worker に頼む", async () => {
  const crew: { onmessage?: (event: { data: unknown }) => void; onerror?: (event: { message: string }) => void; ids: number[]; terminate: () => void }[] = [];
  vi.stubGlobal("Worker", class {
    ids: number[] = [];
    terminate = vi.fn();
    constructor() { crew.push(this); }
    postMessage({ id }: { id: number }) { this.ids.push(id); }
  });
  const builder = makeBuilder(), lost = builder("carpet"), [dead] = crew.filter(({ ids }) => ids.length > 0);
  dead!.onerror!({ message: "読み込めない" });
  await expect(lost).rejects.toThrow("読み込めない");
  expect(dead!.terminate).toHaveBeenCalled();
  const again = builder("carpet"), hired = crew.find(({ ids }) => ids.includes(2))!;
  expect(hired).not.toBe(dead);
  hired.onmessage!({ data: { id: 2, result: "ok" } });
  await expect(again).resolves.toBe("ok");
  vi.unstubAllGlobals();
});
