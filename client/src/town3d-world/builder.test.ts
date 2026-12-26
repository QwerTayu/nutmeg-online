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
