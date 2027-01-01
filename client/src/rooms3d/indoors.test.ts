import { OUTDOOR, TOWN, type Tile, type TownMap, type Workshop, mapOf, withBuildings, workshopId } from "@nutmeg/shared";
import { Fog, Group, Mesh, MeshLambertMaterial, type Object3D, PerspectiveCamera, PointLight, Scene, Vector3, type WebGLRenderer } from "three";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { daylight } from "../daylight";
import { type Job, work } from "../town3d-world/shapes";
import { Eyes } from "../eyes3d/eyes";
import { feetAt } from "../town3d-world/relief";
import { ELEVATION, EYE_HEIGHT, FOCUS_HEIGHT, cameraDistance, cameraOffset } from "../view3d";
import { Rooms } from "./indoors";
import { packRoom } from "./pack";

// 部屋の出し入れ。Worker の代わりに、頼まれた仕事を queue にため、テストが好きなときに終わらせる。

// 部屋を丸ごと組み立てるので、込んだ機械では、上限の 5 秒を超える。
vi.setConfig({ testTimeout: 60_000 });

type Queued = { readonly job: Job; readonly finish: () => void; readonly fail: () => void };
const settled = () => new Promise<void>(resolve => setTimeout(resolve, 0));

const shop = (plot: number, more: Partial<Workshop> = {}): Workshop => ({ plot, name: "見本", kind: "PJ", stage: 1, members: 5, color: "#c25547", built: 0, progress: 0, ...more });
const MARKET = "market" as TownMap["id"];
const ARENA = "arena" as TownMap["id"], TAVERN = "tavern" as TownMap["id"], OFFICE = "harbor-office" as TownMap["id"];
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
  const scene = new Scene(), people = new Group(), fog = new Fog(0);
  scene.fog = fog;
  scene.add(people);
  // シェーダーを作るたびに、作った物と、そのときの点の光の数と霧を覚える。linked を false にすると、できあがらない。
  // used は、初めて使うときの処理をした数。1 つに cost ミリ秒かかる。
  const compiled: { target: Object3D; lights: number; fogged: boolean }[] = [], gpu = { linked: true, used: 0, cost: 0, broken: false }, programs: unknown[] = [];
  const canvas = new EventTarget();
  const renderer = {
    domElement: canvas, info: { programs },
    compile: (target: Object3D, _: unknown, into: Scene) => {
      if (gpu.broken) throw new Error("lost");
      let lights = 0;
      for (const root of new Set([target, into])) root.traverseVisible(o => { if (o instanceof PointLight) lights++; });
      compiled.push({ target, lights, fogged: into.fog !== null });
      programs.push({
        isReady: () => gpu.linked,
        getUniforms: () => {
          gpu.used++;
          vi.advanceTimersByTime(gpu.cost);
        },
      });
    },
  } as unknown as WebGLRenderer;
  const rooms = new Rooms({ append: () => {} } as unknown as HTMLElement, renderer, new PerspectiveCamera(), scene, people);
  const shops: Workshop[] = [];
  // 屋外で goal へ歩く。工房の一覧を変えたら、町の地図も替わる。
  let town = TOWN;
  const build = (...next: Workshop[]) => {
    shops.splice(0, shops.length, ...next);
    town = withBuildings(TOWN, 0, next);
  };
  const outside = (goal?: Tile) => rooms.show(mapOf(town, OUTDOOR.id), goal, [...shops]);
  const inside = (id: TownMap["id"]) => rooms.show(mapOf(town, id), mapOf(town, id).doors[0]!.tile, [...shops]);
  // 頼まれている仕事を、頼まれた順に全部終わらせる。
  const finishAll = async () => {
    while (queue.length) {
      queue.shift()!.finish();
      await settled();
    }
  };
  const asked = () => queue.map(({ job: [, order] }) => (typeof order === "object" ? `工房 ${(order as unknown as Workshop).plot}` : order));
  const standing = () => scene.children.filter(o => o !== people);
  return { rooms, scene, fog, people, shade, queue, compiled, gpu, canvas, build, outside, inside, finishAll, asked, standing };
}

beforeEach(() => { vi.useFakeTimers({ toFake: ["performance"] }); });
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("先に組み立てる", () => {
  test("市場のどの扉でも市場を一度だけ作り、次に近い案内所も先読みする", async () => {
    const { outside, queue, asked } = visit();
    for (const door of OUTDOOR.doors.filter(d => d.to.map === MARKET)) outside(door.tile);
    expect(asked()).toEqual(["market"]);
    queue.shift()!.finish();
    await settled();
    expect(asked()).toEqual(["office"]);
  });

  test("先読みを 1 件ずつ渡し、途中で入った部屋を次に回す", async () => {
    const { outside, inside, queue, asked } = visit();
    outside(DOOR[OFFICE]);
    outside(DOOR[ARENA]);
    inside(ARENA);
    expect(asked()).toEqual(["office"]);
    queue.shift()!.finish();
    await settled();
    expect(asked()).toEqual(["arena"]);
    queue.shift()!.finish();
    await settled();
    expect(asked()).toEqual(["tavern"]);
  });

  test("行き先を変えたら、前の行き先の部屋より、いまの行き先の部屋を先に渡す", async () => {
    const { outside, queue, asked } = visit();
    outside(DOOR[TAVERN]);
    outside(DOOR[OFFICE]);
    expect(asked()).toEqual(["tavern"]);
    queue.shift()!.finish();
    await settled();
    expect(asked()).toEqual(["office"]);
  });

  test("行き先に近い扉の部屋から 2 つを Worker に頼み、入ったその場で出す。同じ部屋は頼み直さない", async () => {
    const { rooms, shade, queue, outside, inside, finishAll, asked, standing } = visit();
    expect(outside(DOOR[TAVERN])).toBe(false);
    expect(asked()).toEqual(["tavern"]);
    await finishAll();
    outside(DOOR[TAVERN]);
    // 組み立てただけで、GPU に載る物は置かない。
    expect(standing()).toEqual([]);
    expect(rooms.prepared(TAVERN, [])).toBe(true);
    expect(inside(TAVERN)).toBe(true);
    expect([rooms.waiting, shade.hidden, standing().length]).toEqual([false, true, 1]);
    outside(DOOR[ARENA]);
    expect(standing()).toEqual([]);
    inside(ARENA);
    const distances: number[] = [];
    standing()[0]!.traverse(o => { if (o instanceof PointLight) distances.push(o.distance); });
    expect(distances).toEqual([320, 380, 380, 380]);
    expect([rooms.waiting, standing().length, queue.length]).toEqual([false, 1, 0]);
  });

  test("行き先が渡されるまで（町を建て終えるまで）は頼まず、渡されたら、歩き出さなくても頼む。入った部屋は、すぐに頼む", () => {
    const { outside, asked } = visit();
    outside();
    outside();
    expect(asked()).toEqual([]);
    outside(DOOR[OFFICE]);
    expect(asked()).toEqual(["office"]);
    const other = visit();
    other.outside();
    other.inside(TAVERN);
    expect([other.asked(), other.rooms.waiting]).toEqual([["tavern"], true]);
  });

  test("覚えておくのは 4 部屋まで。いちばん長く使っていないものから忘れる", async () => {
    const { rooms, build, outside, finishAll } = visit(), shops = [1, 2, 4, 6].map(plot => shop(plot));
    build(...shops);
    const { doors } = mapOf(withBuildings(TOWN, 0, shops), OUTDOOR.id), ready = () => doors.map(({ to }) => to.map).filter(id => rooms.prepared(id, shops));
    // 行くたびに、その部屋と、いちばん近い隣の部屋を頼む。
    const go = async (id: string) => {
      const { tile } = doors.find(({ to }) => to.map === id)!;
      outside(tile);
      await finishAll();
      outside(tile);
    };
    for (const id of [TAVERN, workshopId(1), TAVERN]) await go(id);
    expect(ready()).toEqual([TAVERN, ARENA, workshopId(1), workshopId(2)]);
    await go(workshopId(6));
    expect(ready()).toEqual([TAVERN, ARENA, workshopId(4), workshopId(6)]);
  });

  test("立ち止まっている間は、頼み直さない。Worker でできなかった部屋も、行き先が変わるまで頼まない", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { queue, outside, asked } = visit();
    outside(DOOR[TAVERN]);
    while (queue.length) {
      queue.shift()!.fail();
      await settled();
    }
    for (let i = 0; i < 5; i++) outside({ ...DOOR[TAVERN]! });
    expect(asked()).toEqual([]);
    outside(DOOR[OFFICE]);
    expect(asked()).toEqual(["office"]);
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
    queue.shift()!.finish();
    await settled();
    inside(OFFICE);
    expect([rooms.waiting, standing()]).toEqual([true, []]);
    queue.shift()!.finish();
    await settled();
    inside(OFFICE);
    // 案内所の点の光は 2 つ、酒場は 4 つ。
    expect(standing()[0]!.children.filter(o => o instanceof PointLight).length).toBe(2);
  });

  test("Worker でできなかったら、画面の側で組み立てる", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { rooms, outside, inside, queue, asked, standing } = visit();
    inside(OFFICE);
    queue.shift()!.fail();
    await settled();
    // 組み立てたフレームでシェーダーを頼み、次のフレームで出す。
    inside(OFFICE);
    inside(OFFICE);
    expect([rooms.waiting, standing().length]).toEqual([false, 1]);
    // 組み立てた形は覚えておき、外に出ても頼み直さない。
    outside(DOOR[OFFICE]);
    expect(asked()).toEqual(["market"]);
    expect(rooms.prepared(OFFICE, [])).toBe(true);
  });

  test("Worker の返事が 30 秒来なければ、画面の側で組み立てる。待っている間に町の地図が替わっても、入ったときから数える", () => {
    const { rooms, build, inside, standing } = visit(), id = workshopId(4);
    build(shop(4));
    inside(id);
    vi.advanceTimersByTime(3000);
    build(shop(4, { progress: 1, built: 1 }));
    inside(id);
    expect([rooms.waiting, standing()]).toEqual([true, []]);
    vi.advanceTimersByTime(26_999);
    inside(id);
    expect([rooms.waiting, standing()]).toEqual([true, []]);
    vi.advanceTimersByTime(1);
    inside(id);
    expect([rooms.waiting, standing().length]).toEqual([false, 1]);
  });
});

test("下面を待たずに入れ、退室後に届いた下面は次の目線でだけ使って片付ける", async () => {
  const { rooms, inside, outside, queue, finishAll, standing, canvas } = visit();
  const look = (whole: boolean) => rooms.look(new Vector3(0, 24, 100), new Vector3(), whole);
  inside(MARKET);
  await finishAll();
  inside(MARKET);
  look(false);
  expect(queue).toHaveLength(0);
  look(true);
  look(true);
  expect(queue.map(q => q.job)).toEqual([["roomExtras", MARKET]]);
  expect(rooms.waiting).toBe(false);
  outside();
  await finishAll();
  expect(standing()).toHaveLength(0);
  inside(MARKET);
  look(false);
  expect(rooms.extrasReady).toBe(false);
  const root = standing()[0]!, original = [...root.children];
  look(true);
  const extra = root.children.find(child => !original.includes(child))!;
  const gone = vi.fn();
  let count = 0;
  extra.traverse(o => {
    if (o instanceof Mesh) {
      count++;
      o.geometry.addEventListener("dispose", gone);
    }
  });
  expect(count).toBeGreaterThan(0);
  canvas.dispatchEvent(new Event("webglcontextrestored"));
  look(true);
  expect(extra.visible).toBe(true);
  look(false);
  expect(extra.visible).toBe(false);
  expect(root.children).toHaveLength(original.length + 1);
  expect(queue).toHaveLength(0);
  outside();
  expect(gone).toHaveBeenCalledTimes(count);
});

describe("自分の目線で扉をくぐるとき", () => {
  const entered = () => {
    const made = visit(), { rooms, queue } = made, map = (id: TownMap["id"]) => mapOf(TOWN, id);
    const extras = () => queue.filter(({ job }) => job[0] === "roomExtras").map(({ job }) => job[1]);
    const go = (id: TownMap["id"], goal: Tile | undefined, whole: boolean) => rooms.show(map(id), goal, [], false, whole);
    // 本体だけを届ける。
    const finishBodies = async () => {
      for (let i; (i = queue.findIndex(({ job }) => job[0] === "room")) >= 0;) {
        queue.splice(i, 1)[0]!.finish();
        await settled();
      }
    };
    return { ...made, extras, go, finishBodies, look: () => rooms.look(new Vector3(0, 24, 100), new Vector3(), true) };
  };

  test("行き先の部屋の天井と下向きの面を、本体と一緒に 1 件ずつ頼み、そろっていれば、入ったフレームで出す。上からの見え方では頼まない", async () => {
    const { rooms, extras, go, look, finishAll, asked } = entered();
    go(OUTDOOR.id, DOOR[OFFICE], false);
    expect(extras()).toEqual([]);
    go(OUTDOOR.id, DOOR[OFFICE], true);
    expect([asked().length > 0, extras()]).toEqual([true, ["office"]]);
    go(OUTDOOR.id, DOOR[OFFICE], true);
    expect(extras()).toHaveLength(1);
    await finishAll();
    go(OUTDOOR.id, DOOR[OFFICE], true);
    expect(extras()).toHaveLength(1);
    await finishAll();
    go(OUTDOOR.id, DOOR[OFFICE], true);
    expect(extras()).toEqual([]);
    go(OFFICE, undefined, true);
    look();
    expect([rooms.waiting, rooms.extrasReady]).toEqual([false, true]);
  });

  test("届いていなければ 1 秒まで待って出す。届けばすぐ出す。上からの見え方と、組み立てられなかったときは待たない", async () => {
    for (const how of ["遅い", "届く", "上から", "失敗"] as const) {
      const { rooms, queue, go, look, finishBodies } = entered(), whole = how !== "上から";
      go(OFFICE, undefined, whole);
      await finishBodies();
      go(OFFICE, undefined, whole);
      expect(rooms.waiting, how).toBe(whole);
      if (how === "上から") continue;
      vi.advanceTimersByTime(999);
      go(OFFICE, undefined, true);
      expect(rooms.waiting, how).toBe(true);
      if (how === "遅い") vi.advanceTimersByTime(1);
      else {
        const [job] = queue.splice(0, 1);
        if (how === "届く") job!.finish();
        else {
          vi.spyOn(console, "error").mockImplementation(() => {});
          job!.fail();
        }
        await settled();
      }
      go(OFFICE, undefined, true);
      look();
      expect([rooms.waiting, rooms.extrasReady], how).toEqual([false, how === "届く"]);
    }
  });
});

test("見え方を切り替える途中で、カメラが天井より上にある間は、天井も手前の壁も出さない。目の高さでは、どこに立っても出す", async () => {
  const shown = (rooms: Rooms) => rooms["shown"]!.room;
  for (const id of ["tavern", "library", "market", "belfry", "arena"] as TownMap["id"][]) {
    const { rooms, inside, finishAll } = visit(), map = mapOf(withBuildings(TOWN, 4, []), id), { ceiling } = packRoom(id as "tavern");
    // 空の見える闘技場のほかは、天井がある。
    expect(ceiling === undefined, id).toBe(id === "arena");
    inside(id);
    await finishAll();
    inside(id);
    const spots = Array.from({ length: map.width * map.height }, (_, i) => ({ x: i % map.width, y: Math.floor(i / map.width) })).filter(tile => map.walkable(tile));
    const feet = feetAt(id, spots[0]!), me = feet.clone().setY(feet.y + FOCUS_HEIGHT);
    const standing = feet.clone().setY(feet.y + EYE_HEIGHT);
    // 天井と下面は、初めて目線で見たときに頼み、届いた次のフレームで付く。
    rooms.look(standing, me, true);
    await finishAll();
    rooms.look(standing, me, true);
    for (const [w, h] of [[390, 844], [844, 390]] as const) for (const away of [false, true]) {
      const above = { focus: me, yaw: 0, elevation: ELEVATION, distance: cameraDistance(h) }, eyes = new Eyes();
      eyes.press(0);
      if (away) {
        eyes.advance(0, 1, { ready: true, open: true, calm: true });
        eyes.press(0);
      }
      const seen = new Set<boolean>();
      for (let i = 1; i < 80; i++) {
        eyes.advance(i * 16, 0.016, { ready: true, open: true, calm: false });
        const pose = eyes.view(above, feet), eye = pose.focus.clone().add(cameraOffset(pose.yaw, pose.distance, pose.elevation));
        rooms.look(eye, me, eyes.inside);
        const whole = shown(rooms)["extras"]!.visible;
        seen.add(whole);
        if (ceiling === undefined) expect(whole).toBe(eyes.inside);
        else if (whole) expect(eye.y, `${id} ${w}x${h}`).toBeLessThan(ceiling - 7);
        if (!whole && ceiling !== undefined) expect(rooms.drawn(eye, me)!.looks).toContain("hidden");
      }
      expect([...seen].sort()).toEqual([false, true]);
    }
    for (const tile of spots) {
      const stand = feetAt(id, tile);
      rooms.look(stand.clone().setY(stand.y + EYE_HEIGHT), stand, true);
      expect(shown(rooms)["extras"]!.visible, `${id} ${tile.x},${tile.y}`).toBe(true);
    }
    vi.unstubAllGlobals();
  }
});

test("中にいる間に時刻の光が替わると、いまの部屋も、次に入る部屋も、その光になる", async () => {
  const { rooms, inside, finishAll, standing } = visit(), night = daylight(Date.parse("2026-12-22T00:00+09:00"));
  const glow = () => {
    const lights: number[] = [];
    standing()[0]!.traverse(o => { if (o instanceof PointLight) lights.push(o.intensity); });
    return Math.max(...lights);
  };
  const enter = async (id: TownMap["id"]) => {
    inside(id);
    await finishAll();
    inside(id);
  };
  await enter(OFFICE);
  expect(glow()).toBe(12);
  rooms.shine(night);
  expect(glow()).toBe(162);
  await enter(TAVERN);
  expect(glow()).toBe(162);
});

describe("中にいる間に工房が変わったとき", () => {
  test("段が上がると、新しい形ができるまで前の形を出しておき、替えたら前の形を捨てる。形が変わらない知らせでは作り直さない", async () => {
    const { rooms, shade, build, inside, finishAll, asked, standing } = visit(), id = workshopId(4);
    build(shop(4));
    inside(id);
    await finishAll();
    inside(id);
    const look = () => rooms.look(new Vector3(0, 24, 100), new Vector3(), true);
    look();
    await finishAll();
    look();
    expect(rooms.extrasReady).toBe(true);
    const [first] = standing(), gone = vi.fn();
    first!.traverse(o => { if (o instanceof Mesh) o.geometry.addEventListener("dispose", gone); });
    build(shop(4, { progress: 5, built: 5 }));
    inside(id);
    expect([standing(), asked()]).toEqual([[first], []]);
    // 入ってから 30 秒より長くたっていても、画面の側では組み立てない。
    vi.advanceTimersByTime(60_000);
    build(shop(4, { stage: 2 }));
    inside(id);
    expect([rooms.waiting, shade.hidden, standing(), asked()]).toEqual([false, true, [first], ["工房 4"]]);
    expect(rooms.current).toBe(false);
    expect(gone).not.toHaveBeenCalled();
    await finishAll();
    inside(id);
    expect(standing().length).toBe(1);
    expect(standing()[0]).not.toBe(first);
    expect(rooms.current).toBe(true);
    expect(rooms.extrasReady).toBe(false);
    look();
    await finishAll();
    look();
    expect(rooms.extrasReady).toBe(true);
    expect(gone).toHaveBeenCalled();
  });
});

describe("シェーダー", () => {
  // 酒場の扉では闘技場が 2 番目に近い。光の数が違う案内所も先読みするよう、南へ 1 マス寄る。
  const south = { x: DOOR[TAVERN]!.x, y: DOOR[TAVERN]!.y + 1 };
  test("部屋が届いたときに、その部屋の点の光の数で、部屋の材質・透かした材質・住人の分を作る。同じ数の光では作り直さない", async () => {
    const { scene, fog, people, compiled, build, outside, inside, finishAll, standing } = visit();
    build(shop(4));
    outside(south);
    expect(compiled).toEqual([]);
    await finishAll();
    // 酒場は 4 つ、案内所は 2 つ。部屋の中には霧がない。
    expect(compiled.map(({ lights, fogged }) => [lights, fogged])).toEqual([[4, false], [4, false], [2, false], [2, false]]);
    expect(compiled[1]!.target).toBe(people);
    // 作り終えたら、町の霧と光を元に戻す。
    expect([scene.fog, scene.children]).toEqual([fog, [people]]);
    // 工房（1 段目）の点の光は、案内所と同じ 2 つ。
    inside(workshopId(4));
    await finishAll();
    inside(workshopId(4));
    expect(compiled.length).toBe(4);
    // 実際の部屋に出てくる材質（看板の文字も）が、そのままのものも透かしたものも、全部入っている。
    const kindsOf = (root: Object3D, faded: boolean) => {
      const kinds = new Set<string>();
      root.traverse(o => {
        if (!(o instanceof Mesh)) return;
        const m = o.material as MeshLambertMaterial;
        if (m.transparent === faded) kinds.add([m.type, m.vertexColors, m.map !== null, ...Object.keys(o.geometry.attributes).sort()].join());
      });
      return [...kinds].sort();
    };
    const used = kindsOf(standing()[0]!, false);
    expect(used.length).toBe(4);
    for (const faded of [false, true]) expect(kindsOf(compiled[0]!.target, faded)).toEqual(used);
  });

  test("初めて使うときの処理も、入る前に済ませる。重ければ 1 フレームに 1 つずつ、軽ければまとめて", async () => {
    const { rooms, gpu, outside, finishAll } = visit(), frame = () => {
      outside(south);
      return [gpu.used, rooms.prepared(TAVERN, []), rooms.prepared(OFFICE, [])];
    };
    frame();
    await finishAll();
    gpu.linked = false;
    expect(frame()).toEqual([0, false, false]);
    gpu.linked = true;
    gpu.cost = 20;
    // 部屋の材質と住人の 2 つずつ。
    expect([frame(), frame(), frame()]).toEqual([[1, false, false], [2, true, false], [3, true, false]]);
    expect([frame(), frame()]).toEqual([[4, true, true], [4, true, true]]);
    const light = visit();
    light.outside(south);
    await light.finishAll();
    light.outside(south);
    expect(light.gpu.used).toBe(4);
  });

  test("できあがるまでは暗いまま待ち、4 秒たったら、できていなくても出す", async () => {
    const { rooms, gpu, inside, finishAll } = visit();
    gpu.linked = false;
    inside(OFFICE);
    await finishAll();
    inside(OFFICE);
    expect(rooms.waiting).toBe(true);
    vi.advanceTimersByTime(4100);
    inside(OFFICE);
    expect(rooms.waiting).toBe(false);
  });

  test("ほかの部屋の中にいる間に届いた部屋も、その部屋の点の光の数で作る。中にいる部屋の光は消えない", async () => {
    const { compiled, outside, inside, queue, standing } = visit();
    outside(DOOR[OFFICE]);
    queue[0]!.finish();
    await settled();
    inside(OFFICE);
    inside(OFFICE);
    const before = compiled.length;
    queue[1]!.finish();
    await settled();
    expect(compiled.slice(before).map(({ lights }) => lights)).toEqual([3, 3]);
    let lit = 0;
    standing()[0]!.traverseVisible(o => { if (o instanceof PointLight) lit++; });
    expect(lit).toBe(2);
  });

  test("作るのに失敗しても、町の霧と光を元に戻す", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { scene, fog, people, gpu, queue, inside } = visit();
    gpu.broken = true;
    inside(OFFICE);
    queue[0]!.fail();
    await settled();
    expect(() => inside(OFFICE)).toThrow("lost");
    expect([scene.fog, scene.children]).toEqual([fog, [people]]);
  });

  test("描画がいったん止まって戻ったら、次に入る部屋の分を作り直す", async () => {
    const { rooms, compiled, gpu, canvas, outside, inside, finishAll } = visit();
    gpu.linked = false;
    outside(DOOR[OFFICE]);
    await finishAll();
    const before = compiled.length;
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    gpu.linked = true;
    inside(OFFICE);
    expect(compiled.length).toBe(before + 2);
    // 消えた分には触らず、作り直した分だけを使えるようにして、部屋を出す。
    inside(OFFICE);
    expect([gpu.used, rooms.waiting]).toEqual([2, false]);
  });

  test("描画がいったん止まって戻ったあとも、覚えている部屋の扉へ歩き出したときに、入る前に作り直す", async () => {
    const { rooms, compiled, canvas, outside, finishAll } = visit();
    outside(DOOR[OFFICE]);
    await finishAll();
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    const before = compiled.length;
    outside(DOOR[MARKET]);
    expect(compiled.slice(before).map(({ lights }) => lights).sort()).toEqual([2, 2, 3, 3]);
    expect(rooms.prepared(MARKET, [])).toBe(true);
  });
});
