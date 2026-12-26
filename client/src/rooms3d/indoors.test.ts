import { OUTDOOR, TOWN, type Tile, type TownMap, type Workshop, mapOf, withWorkshops, workshopId } from "@nutmeg/shared";
import { Mesh, PointLight, Scene } from "three";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { type Job, work } from "../town3d-world/shapes";
import { Rooms } from "./indoors";

// 部屋の出し入れ。Worker の代わりに、頼まれた仕事を queue にため、テストが好きなときに終わらせる。

// 部屋を丸ごと組み立てるので、込んだ機械では、上限の 5 秒を超える。
vi.setConfig({ testTimeout: 60_000 });

type Queued = { readonly job: Job; readonly finish: () => void; readonly fail: () => void };
const settled = () => new Promise<void>(resolve => setTimeout(resolve, 0));

const shop = (plot: number, more: Partial<Workshop> = {}): Workshop => ({ plot, name: "見本", kind: "PJ", stage: 1, members: 5, color: "#c25547", built: 0, progress: 0, ...more });
const TAVERN = "tavern" as TownMap["id"], OFFICE = "harbor-office" as TownMap["id"];
const DOOR = Object.fromEntries(OUTDOOR.doors.map(({ to, tile }) => [to.map, tile])) as Record<string, Tile>;

function visit() {
  const queue: Queued[] = [], shade = { className: "", hidden: false };
  vi.stubGlobal("document", {
    createElement: (tag: string) => {
      if (tag === "div") return shade;
      const context = { fillRect: () => {}, fillText: () => {}, measureText: () => ({ width: 200 }) };
      return { width: 0, height: 0, getContext: () => context };
    },
  });
  vi.stubGlobal("Worker", class {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    postMessage({ id, job }: { id: number; job: Job }) {
      queue.push({ job, finish: () => this.onmessage?.({ data: structuredClone({ id, result: work(job) }) }), fail: () => this.onmessage?.({ data: { id, error: "boom" } }) });
    }
  });
  const scene = new Scene();
  const rooms = new Rooms({ append: () => {} } as unknown as HTMLElement, scene);
  const shops: Workshop[] = [];
  // 屋外で goal へ歩く。工房の一覧を変えたら、町の地図も替わる。
  let town = TOWN;
  const build = (...next: Workshop[]) => {
    shops.splice(0, shops.length, ...next);
    town = withWorkshops(TOWN, next);
  };
  const outside = (goal?: Tile) => rooms.show(mapOf(town, OUTDOOR.id), goal, [...shops]);
  const inside = (id: TownMap["id"]) => rooms.show(mapOf(town, id), mapOf(town, id).doors[0]!.tile, [...shops]);
  // 頼まれている仕事を、頼まれた順に全部終わらせる。
  const finishAll = async () => {
    for (const { finish } of queue.splice(0)) finish();
    await settled();
  };
  const asked = () => queue.map(({ job: [, order] }) => (typeof order === "object" ? `工房 ${(order as unknown as Workshop).plot}` : order));
  const standing = () => [...scene.children];
  return { rooms, shade, queue, build, outside, inside, finishAll, asked, standing };
}

beforeEach(() => { vi.useFakeTimers({ toFake: ["performance"] }); });
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("先に組み立てる", () => {
  test("行き先に近い扉の部屋から 2 つを Worker に頼み、入ったその場で出す。同じ部屋は頼み直さない", async () => {
    const { rooms, shade, queue, outside, inside, finishAll, asked, standing } = visit();
    expect(outside(DOOR[TAVERN])).toBe(false);
    expect(asked()).toEqual(["tavern", "office"]);
    await finishAll();
    // 頼んだだけで、GPU に載る物は置かない。
    expect(standing()).toEqual([]);
    expect(rooms.prepared(TAVERN, [])).toBe(true);
    expect(inside(TAVERN)).toBe(true);
    expect([rooms.waiting, shade.hidden, standing().length]).toEqual([false, true, 1]);
    outside(DOOR[OFFICE]);
    expect(standing()).toEqual([]);
    inside(OFFICE);
    expect([rooms.waiting, standing().length, queue.length]).toEqual([false, 1, 0]);
  });

  test("覚えておくのは 4 部屋まで。いちばん長く使っていないものから忘れる", async () => {
    const { rooms, build, outside, finishAll } = visit(), shops = [1, 2, 4, 6].map(plot => shop(plot));
    build(...shops);
    const { doors } = mapOf(withWorkshops(TOWN, shops), OUTDOOR.id), ready = () => doors.map(({ to }) => to.map).filter(id => rooms.prepared(id, shops));
    // 行くたびに、その部屋と、いちばん近い隣の部屋を頼む。
    const go = async (id: string) => {
      outside(doors.find(({ to }) => to.map === id)!.tile);
      await finishAll();
    };
    for (const id of [TAVERN, workshopId(1), TAVERN]) await go(id);
    expect(ready()).toEqual([OFFICE, TAVERN, workshopId(1), workshopId(2)]);
    await go(workshopId(6));
    expect(ready()).toEqual([OFFICE, TAVERN, workshopId(4), workshopId(6)]);
  });

  test("立ち止まっている間は、頼み直さない。Worker でできなかった部屋も、行き先が変わるまで頼まない", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { queue, outside, asked } = visit();
    outside(DOOR[TAVERN]);
    for (const { fail } of queue.splice(0)) fail();
    await settled();
    for (let i = 0; i < 5; i++) outside({ ...DOOR[TAVERN]! });
    expect(asked()).toEqual([]);
    outside(DOOR[OFFICE]);
    expect(asked()).toEqual(["office", "tavern"]);
  });
});

describe("組み立てが間に合わないとき", () => {
  test("できるまで暗いまま隠し、できたら出す", async () => {
    const { rooms, shade, inside, finishAll, asked, standing } = visit();
    expect(inside(TAVERN)).toBe(true);
    expect([rooms.waiting, shade.hidden, standing(), asked()]).toEqual([true, false, [], ["tavern"]]);
    vi.advanceTimersByTime(300);
    await finishAll();
    inside(TAVERN);
    expect([rooms.waiting, shade.hidden, standing().length]).toEqual([false, true, 1]);
  });

  test("届く前に外へ出たら、町を見せる。あとから届いた部屋は出さない", async () => {
    const { rooms, shade, outside, inside, finishAll, standing } = visit();
    inside(TAVERN);
    expect(outside()).toBe(false);
    expect([rooms.waiting, shade.hidden]).toEqual([false, true]);
    await finishAll();
    outside();
    expect(standing()).toEqual([]);
  });

  test("届く前に別の部屋に入ったら、その部屋だけを待つ", async () => {
    const { rooms, inside, queue, standing } = visit();
    inside(TAVERN);
    inside(OFFICE);
    const [tavern, office] = queue;
    tavern!.finish();
    await settled();
    inside(OFFICE);
    expect([rooms.waiting, standing()]).toEqual([true, []]);
    office!.finish();
    await settled();
    inside(OFFICE);
    // 案内所の点の光は 2 つ、酒場は 4 つ。
    expect(standing()[0]!.children.filter(o => o instanceof PointLight).length).toBe(2);
  });

  test("Worker でできなかったら、画面の側で組み立てる", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { rooms, inside, queue, standing } = visit();
    inside(OFFICE);
    queue[0]!.fail();
    await settled();
    inside(OFFICE);
    expect([rooms.waiting, standing().length]).toEqual([false, 1]);
  });

  test("Worker の返事が 4 秒来なければ、画面の側で組み立てる。待っている間に町の地図が替わっても、入ったときから数える", () => {
    const { rooms, build, inside, standing } = visit(), id = workshopId(4);
    build(shop(4));
    inside(id);
    vi.advanceTimersByTime(3000);
    build(shop(4, { progress: 1, built: 1 }));
    inside(id);
    expect([rooms.waiting, standing()]).toEqual([true, []]);
    vi.advanceTimersByTime(1100);
    inside(id);
    expect([rooms.waiting, standing().length]).toEqual([false, 1]);
  });
});

describe("中にいる間に工房が変わったとき", () => {
  test("段が上がると、新しい形ができるまで前の形を出しておき、替えたら前の形を捨てる。形が変わらない知らせでは作り直さない", async () => {
    const { rooms, shade, build, inside, finishAll, asked, standing } = visit(), id = workshopId(4);
    build(shop(4));
    inside(id);
    await finishAll();
    inside(id);
    const [first] = standing(), gone = vi.fn();
    first!.traverse(o => { if (o instanceof Mesh) o.geometry.addEventListener("dispose", gone); });
    build(shop(4, { progress: 5, built: 5 }));
    inside(id);
    expect([standing(), asked()]).toEqual([[first], []]);
    // 入ってから 4 秒より長くたっていても、画面の側では組み立てない。
    vi.advanceTimersByTime(60_000);
    build(shop(4, { stage: 2 }));
    inside(id);
    expect([rooms.waiting, shade.hidden, standing(), asked()]).toEqual([false, true, [first], ["工房 4"]]);
    expect(gone).not.toHaveBeenCalled();
    await finishAll();
    inside(id);
    expect(standing().length).toBe(1);
    expect(standing()[0]).not.toBe(first);
    expect(gone).toHaveBeenCalled();
  });
});
