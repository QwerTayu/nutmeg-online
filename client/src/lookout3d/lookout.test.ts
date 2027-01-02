import { type MapId, type MemberId, OUTDOOR, type Presence, SAY_SHOWN_MS, STAMPS, STAMP_SHOWN_MS, TOWN, mapOf, standingAt, withBuildings } from "@nutmeg/shared";
import { Color, Fog, Group, Mesh, PerspectiveCamera, Scene, Vector3 } from "three";
import { afterEach, expect, test, vi } from "vitest";
import type { Builder } from "../town3d-world/builder";
import { TOWER } from "../town3d-world/places";
import { Grid } from "../voxel/grid";
import { packShape } from "../town3d-world/shape";
import { NOON, daylight, hazeOf } from "../daylight";
import { Eyes } from "../eyes3d/eyes";
import { Display3D } from "../display3d/display";
import { BUILD_LIMIT } from "../rooms3d/indoors";
import { Town3D } from "../town3d";
import { TownScene } from "../town-scene";
import { controls, recent } from "./controls";
import { lookout, prepareScenery } from "./lookout";
import { scenery } from "./scenery";
import { picture } from "./picture";
import { Turning, fov, turn } from "./turn";

vi.mock("phaser", () => ({ default: { Scene: class {}, Display: { Color: { ValueToColor: () => ({}) } } } }));
// 2D の字の幅は、canvas のない所では測れない。
vi.mock("../wrap", () => ({ measurer: () => () => 0, measurerOf: () => () => 0 }));
afterEach(() => { vi.unstubAllGlobals(); });

test("右になぞると左を見る。北をまたぎ、上下は限度で止まる", () => {
  const t = new Turning();
  t.drag(200, 100, 20, 1);
  expect(t.view).toEqual({ yaw: 340, pitch: -20 });
  t.drag(-20, -100, 20, 1);
  expect(t.view).toEqual({ yaw: 0, pitch: 25 });
  expect(turn(t.view, -45, 0).yaw).toBe(315);
  expect(fov(390 / 844)).toBe(60);
  expect(fov(844 / 390)).toBeLessThan(60);
});

test("離してから少し滑って止まる。動きを減らすときはその場で止まる", () => {
  const t = new Turning();
  t.drag(10, 0, 20, 0.2);
  t.slide(16, false);
  expect(t.view.yaw).toBeLessThan(178);
  t.slide(2000, false);
  const stopped = t.view;
  t.slide(16, false);
  expect(t.view).toEqual(stopped);
  t.drag(20, 0, 16, 0.2);
  const held = t.view;
  t.slide(16, true);
  t.slide(16, false);
  expect(t.view).toEqual(held);
});

test("同じ地図の新しいひとこと 3 件だけを町と同じ時間出す", () => {
  const people = ["花", "雪", "空", "風", "灯"].map((name) => ({ name, memberId: name as MemberId }));
  const said = new Map(
    people.map(({ memberId }, at) => [memberId, { t: "said", voice: "mio", at, text: "こんにちは", memberId } as const]),
  );
  const town = { said, stamped: new Map() };
  expect(recent(people.slice(0, 4), town, 50).map((r) => r.name)).toEqual(["風", "空", "雪"]);
  expect(recent(people, town, SAY_SHOWN_MS + 3)).toHaveLength(1);
  expect(recent(people, town, SAY_SHOWN_MS + 4)).toHaveLength(0);
});

test("目より高い下面だけを残す", () => {
  const g = new Grid(0, 0, 0, 0, 3, 0);
  g.set(0, 0, 0, "cream:2");
  g.set(0, 3, 0, "cream:2");
  expect(packShape(g, {}, 2).faces).toBe(packShape(g).faces + 1);
});

test("遠景が時間切れなら画面で作り、遅れて届いた形で上書きしない", async () => {
  let finish!: (data: ReturnType<typeof scenery>) => void;
  const job = new Promise<ReturnType<typeof scenery>>(resolve => { finish = resolve; });
  const read = prepareScenery((() => job) as Builder);
  expect(read(false)).toBeUndefined();
  const packed = read(true)!;
  expect(packed.rail.index.length).toBeGreaterThan(0);
  finish({ ...packed });
  await job;
  expect(read(false)).toBe(packed);
});

test("遠景と手すりは空を含めて 4 回、14 万三角形以内。降りたら町とカメラを戻す", async () => {
  const scene = new Scene(),
    camera = new PerspectiveCamera(40, 0.5, 4, 3000);
  camera.setViewOffset(390, 844, 0, -20, 390, 844);
  const fog = (scene.fog = new Fog(new Color())),
    background = (scene.background = new Color());
  const world = { tower: new Group(), smokeCloud: new Group() };
  const result = scenery();
  const view = lookout(scene, camera, world, (() => Promise.resolve(result)) as Builder);
  await view.ready;
  expect(camera.position.toArray()).toEqual([TOWER[0], 165, TOWER[1]]);
  expect(camera.getWorldDirection(new Vector3()).z).toBeGreaterThan(0.99);
  expect(world.tower.visible || world.smokeCloud.visible).toBe(false);
  expect(scene.children).toHaveLength(4);
  let triangles = 0,
    disposed = 0;
  for (const m of scene.children) {
    if (!(m instanceof Mesh)) throw Error();
    triangles += m.geometry.index.count / 3;
    m.geometry.addEventListener("dispose", () => disposed++);
    m.material.addEventListener("dispose", () => disposed++);
  }
  expect(triangles).toBeLessThanOrEqual(140000);
  view.dispose();
  expect(disposed).toBe(8);
  expect(scene.children).toHaveLength(0);
  expect(scene.fog).toBe(fog);
  expect(scene.background).toBe(background);
  expect(camera.fov).toBe(40);
  expect(camera.far).toBe(3000);
  expect(camera.view).toMatchObject({ enabled: true, offsetY: -20 });
  expect(world.tower.visible && world.smokeCloud.visible).toBe(true);
  const again = lookout(scene, camera, world, result);
  expect(scene.children).toHaveLength(4);
  again.dispose();
  const quick = lookout(scene, camera, world, (() => Promise.resolve(result)) as Builder);
  quick.dispose();
  await quick.ready;
  expect(scene.children).toHaveLength(0);
});

test("上にいる間に日が暮れると、空・霧・雲が暗くなる。昼の雲は白いまま", () => {
  const scene = new Scene(), world = { tower: new Group(), smokeCloud: new Group() };
  const view = lookout(scene, new PerspectiveCamera(), world, scenery()), night = daylight(Date.parse("2026-12-22T00:00+09:00"));
  const look = () => ({ ...view.painted(), fog: scene.fog!.color.getHexString() });
  expect(look()).toEqual({ dome: NOON.mid.getHexString(), clouds: "ffffff", fog: hazeOf(NOON).getHexString() });
  view.shine(night);
  expect(look()).toMatchObject({ dome: night.mid.getHexString(), fog: hazeOf(night).getHexString() });
  // 夜の雲は、空より少し明るい青。白くは浮かない。
  const clouds = new Color(`#${look().clouds}`);
  expect(clouds.b).toBeGreaterThan(clouds.r);
  expect(Math.max(...clouds.toArray())).toBeLessThan(0.5);
  view.dispose();
  expect(scene.children).toHaveLength(0);
});

// 見晴らし台にいる 1 人の町。
function visitor(stage: number) {
  const you = "1" as MemberId;
  const person: Presence = { memberId: you, name: "旅人", map: "belfry-top" as MapId, motion: standingAt({ x: 0, y: 0 }, 0) };
  const town = {
    serverNow: () => 0, you, members: new Map([[you, person]]), said: new Map(), stamped: new Map(), news: [],
    layout: withBuildings(TOWN, stage, []), workshops: [] as unknown[], facility: { stage },
  };
  return { town, leave: () => { town.members.set(you, { ...person, map: OUTDOOR.id, motion: standingAt({ x: 17, y: 19 }, 0) }); } };
}
const nothing = () => {};
const keys = { sync: nothing, release: nothing };

// 自分の目線を使っていない画面。
const eyes = () => ({ eyes: new Eyes(), calm: { matches: false }, eyesSwitch: { show: nothing }, horizon: { show: nothing }, keys, checkLook: nothing });

test("3D で、見晴らし台にいる間に鐘楼がなくなったら、片付けて屋外に戻り、描き続ける", () => {
  vi.stubGlobal("window", {});
  const { town, leave } = visitor(4), gone: string[] = [], drawn: string[] = [];
  const screen = Object.assign(Object.create(Town3D.prototype), {
    town, daylight: { turn: () => false }, lastFrame: 0, turns: 0, yaw: 0, focus: new Vector3(), feet: new Vector3(), scene: new Scene(), camera: new PerspectiveCamera(), ...eyes(), people: { show: nothing, label: nothing },
    here: mapOf(town.layout, "belfry-top" as MapId), drawnLayout: town.layout,
    top: { ui: { dispose: () => gone.push("操作") }, view: { dispose: () => gone.push("遠景") } },
    fit: () => ({ width: 390, height: 844 }), aim: nothing, scenery: nothing, overlook: nothing, onFrame: nothing, loading: { over: true },
    drawGround(this: { here: { id: string } }) { drawn.push(this.here.id); },
    minimap: { workshops: nothing, show: nothing }, rooms: { show: () => false, look: nothing, waiting: false },
    world: { built: true, paved: true, reveal: nothing, showBelfry: nothing, sync: nothing, frame: nothing },
    display: { enter: nothing, sail: () => new Map(), show: nothing }, renderer: { render: () => drawn.push("絵") },
  }) as { frame(time: number): void; top: unknown; here: unknown };
  town.layout = withBuildings(TOWN, 3, []);
  screen.frame(16);
  expect(gone).toEqual(["操作", "遠景"]);
  expect(screen.top).toBeUndefined();
  leave();
  screen.frame(32);
  expect(screen.here).toBe(mapOf(town.layout, OUTDOOR.id));
  expect(drawn).toEqual([OUTDOOR.id, "絵", "絵"]);
});

test("2D で、見晴らし台にいる間に鐘楼がなくなったら、片付けて屋外に戻る", () => {
  vi.stubGlobal("window", {});
  const { town } = visitor(4), dispose = vi.fn();
  const scene = Object.assign(Object.create(TownScene.prototype), {
    town, here: mapOf(town.layout, "belfry-top" as MapId), top: { dispose }, origins: new Map(),
    shops: [], sites: [], rooms: [], avatars: new Map(), frame: nothing, drawSite: () => [], sail: nothing,
    minimap: { workshops: nothing, show: nothing }, cameras: { main: { fadeIn: nothing } },
    addAvatar: () => ({ body: { setVisible: nothing }, label: { setVisible: nothing }, mic: { setVisible: nothing }, bubble: { prepare: nothing }, stamp: { prepare: nothing } }),
  }) as { update(time: number, delta: number): void; top: unknown; here: { id: string } };
  town.layout = withBuildings(TOWN, 3, []);
  scene.update(0, 16);
  expect(dispose).toHaveBeenCalledOnce();
  expect(scene.top).toBeUndefined();
  expect(scene.here).toBe(mapOf(town.layout, OUTDOOR.id));
});

// controls と picture が触る所だけの、画面の部品の代わり。
class El extends EventTarget {
  className = "";
  textContent = "";
  hidden = false;
  clientWidth = 390;
  clientHeight = 844;
  onclick = nothing;
  children: (El & { src?: string; alt?: string })[] = [];
  readonly style: Record<string, string> = {};
  readonly classList = { add: nothing, remove: nothing };
  append(...more: El[]) { this.children.push(...more); }
  replaceChildren(...all: El[]) { this.children = all; }
  remove() {}
  setAttribute() {}
  insertAdjacentHTML() {}
  setPointerCapture() {}
  hasPointerCapture() { return false; }
}
function page() {
  const body = new El(), win = new EventTarget(), opened = { panel: "" };
  vi.stubGlobal("window", win);
  vi.stubGlobal("Image", class { complete = false; });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("document", { body, createElement: () => new El(), querySelector: (selector: string) => (opened.panel && selector.includes(opened.panel) ? {} : null) });
  const point = (on: EventTarget, type: string, x: number, at: number) => {
    const event = Object.assign(new Event(type), { pointerId: 1, button: 0, clientX: x, clientY: 200 });
    Object.defineProperty(event, "timeStamp", { value: at });
    on.dispatchEvent(event);
  };
  // 右へ 100 px なぞる。
  const drag = (on: EventTarget, at = 0) => { point(on, "pointerdown", 100, at); point(on, "pointermove", 200, at + 20); point(on, "pointerup", 200, at + 200); };
  const key = (name: string) => win.dispatchEvent(Object.assign(new Event("keydown"), { key: name }));
  return { body, opened, point, drag, key };
}

test("景色が出るまでは、ボタンでもキーでもなぞっても見回せず、降りることはできる", () => {
  const { body, drag, key } = page(), surface = new El(), down = vi.fn();
  let ready = false;
  const ui = controls(surface as unknown as HTMLElement, () => 0.1, down, () => ready);
  const [back, left] = body.children[0]!.children;
  const all = () => { left!.onclick(); key("ArrowLeft"); drag(surface); };
  all();
  expect(ui.frame(16).yaw).toBe(180);
  back!.onclick();
  expect(down).toHaveBeenCalledOnce();
  ready = true;
  all();
  expect(ui.frame(16).yaw).toBe(80);
});

test("町の組み立てが終わらなくても、上限の時間でできた分だけの見晴らし台を開く", () => {
  page();
  const { town } = visitor(4), packed = scenery();
  const screen = Object.assign(Object.create(Town3D.prototype), {
    town, daylight: { light: NOON }, scene: new Scene(), camera: new PerspectiveCamera(), here: mapOf(town.layout, "belfry-top" as MapId), loading: { over: true }, scenery: () => packed,
    top: { since: 0, ui: { frame: () => turn({ yaw: 0, pitch: 0 }, 0, 0), talk: nothing } },
    minimap: { show: nothing }, rooms: { show: nothing }, display: { overlook: nothing, sail: nothing, enter: nothing }, renderer: { render: nothing },
    world: { built: false, reveal: nothing, showBelfry: nothing, sync: nothing, frame: nothing, tower: new Group(), smokeCloud: new Group() },
  }) as { overlook(time: number, seconds: number, size: object, now: number, me: unknown): void; top: { view?: unknown } };
  const at = (time: number) => { screen.overlook(time, 0.1, { width: 390, height: 844 }, 0, undefined); return screen.top.view !== undefined; };
  expect(at(BUILD_LIMIT - 1)).toBe(false);
  expect(at(BUILD_LIMIT)).toBe(true);
});

test("見晴らし台に上がったら、押したままのキーを 1 回だけ離したことにする", () => {
  page();
  const { town } = visitor(4), release = vi.fn();
  const screen = Object.assign(Object.create(Town3D.prototype), {
    town, ...eyes(), keys: { ...keys, release }, display: { overlook: nothing, sail: nothing }, renderer: { domElement: new El() }, loading: { over: true }, minimap: { show: nothing }, rooms: { show: nothing }, world: { built: false },
  }) as { overlook(time: number, seconds: number, size: object, now: number, me: unknown): void };
  for (const time of [0, 16]) screen.overlook(time, 0.016, { width: 390, height: 844 }, 0, undefined);
  expect(release).toHaveBeenCalledOnce();
});

test("見晴らし台にいる間に届いた速報も、広場の掲示板に出す", () => {
  page();
  const { town } = visitor(4), shown = vi.fn();
  const display = Object.assign(Object.create(Display3D.prototype), {
    town, board: new Group(), closeUp: { drop: nothing }, news: { putAway: nothing, show: shown }, sign: { show: nothing }, people: { root: new Group() }, sail: nothing,
  });
  const screen = Object.assign(Object.create(Town3D.prototype), {
    town, ...eyes(), display, renderer: { domElement: new El() }, loading: { over: true }, minimap: { show: nothing }, rooms: { show: nothing }, world: { built: false },
  }) as { overlook(time: number, seconds: number, size: object, now: number, me: unknown): void };
  const frame = () => screen.overlook(0, 0.1, { width: 390, height: 844 }, 0, undefined);
  frame();
  const news = [{ id: 1, at: 0, text: "octocat さんの PR がマージされた" }];
  Object.assign(town, { news });
  frame();
  expect(shown).toHaveBeenLastCalledWith(news);
});

test("見晴らし台でも広場の掲示板は出したままにし、押しても寄らない", () => {
  const board = new Group();
  const display = Object.assign(Object.create(Display3D.prototype), {
    board, town: { news: [] }, camera: new PerspectiveCamera(), canvas: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 844 }) },
    closeUp: { drop: nothing, open: false, settled: true }, news: { putAway: nothing, show: nothing, hit: () => new Vector3() },
    sign: { show: nothing }, talk: { show: nothing }, people: { root: new Group(), at: () => null }, world: { hidesBoard: () => false }, caster: { setFromCamera: nothing },
  }) as Display3D;
  const press = { clientX: 195, clientY: 400, pointerType: "touch" } as PointerEvent;
  const show = (id: string) => display.show(mapOf(TOWN, id as MapId), { width: 390, height: 844 }, { top: 0, bottom: 0 }, 0);
  show("belfry");
  expect(board.visible).toBe(false);
  display.overlook();
  expect(board.visible).toBe(true);
  expect(display.holds(press)).toBe(false);
  show("belfry");
  expect(board.visible).toBe(false);
  show("town");
  expect(display.holds(press)).toBe(true);
});

test.each(["#menu", "#online-list", "#palette", ".audio-panel"])("%s を開いている間は、なぞってもキーを押しても向きが変わらない", panel => {
  const { opened, point, drag, key } = page(), surface = new El();
  const ui = controls(surface as unknown as HTMLElement, () => 0.1, nothing);
  opened.panel = panel;
  drag(surface);
  key("ArrowRight");
  expect(ui.frame(16).yaw).toBe(180);
  // なぞっている途中で開いたときも、そこで止まる。
  opened.panel = "";
  point(surface, "pointerdown", 100, 300);
  opened.panel = panel;
  point(surface, "pointermove", 200, 320);
  opened.panel = "";
  point(surface, "pointermove", 300, 340);
  expect(ui.frame(16).yaw).toBe(180);
  drag(surface, 400);
  expect(ui.frame(16).yaw).toBe(170);
});

test("2D の見晴らし台は、高さが 0 のときになぞっても向きを保ち、あとで見回せる", () => {
  const { drag, key } = page(), parent = new El(), view = picture(parent as unknown as HTMLElement, nothing), surface = parent.children[0]!;
  surface.clientHeight = 0;
  drag(surface);
  surface.clientHeight = 844;
  view.frame(16);
  expect(view.yaw()).toBe(180);
  key("ArrowRight");
  view.frame(16);
  expect(view.yaw()).toBe(225);
});

test("遠景は、使う頂点だけを町の建物と同じ型で持ち、どこも透けない", () => {
  for (const { position, normal, color, index } of Object.values(scenery())) {
    const count = position.length / 3;
    expect(new Set(index).size).toBe(count);
    expect([normal.length, color.length]).toEqual([count * 4, count * 4]);
    expect([normal.constructor, color.constructor]).toEqual([Int8Array, Uint16Array]);
    expect(color.filter((_, i) => i % 4 === 3).every(alpha => alpha === 65535)).toBe(true);
  }
});

test("見晴らし台で送ったスタンプを、名前と絵の行にして、町と同じ時間だけ出す", () => {
  const { body } = page(), memberId = "1" as MemberId;
  const ui = controls(new El() as unknown as HTMLElement, () => 0.1, nothing), rows = body.children[1]!.children;
  const town = {
    said: new Map([[memberId, { t: "said", voice: "mio", at: 0, text: "海が見える", memberId } as const]]),
    stamped: new Map([[memberId, { t: "stamped", at: 100, stampId: "wave", memberId } as const]]),
  };
  const shown = (now: number) => {
    ui.talk([{ memberId, name: "旅人" }], town, now);
    return rows.filter(row => !row.hidden).map(row => row.children);
  };
  const image = expect.objectContaining({ src: "/stamps/wave.svg", alt: STAMPS.wave.emoji });
  expect(shown(200)).toEqual([["旅人　", image], ["旅人　海が見える"]]);
  // 毎フレーム作り直さない。
  const [, first] = rows[0]!.children;
  shown(216);
  expect(rows[0]!.children[1]).toBe(first);
  expect(shown(100 + STAMP_SHOWN_MS)).toEqual([["旅人　海が見える"]]);
});

test("2D の階段の部屋で一周分の絵を先に読み、読めなければ、見晴らし台にいるまま読み直す", async () => {
  // ほかのテストで読みかけた絵を忘れさせる。
  vi.resetModules();
  const { TownScene } = await import("../town-scene"), { RETRY_MS, loadPicture, picture } = await import("./picture");
  page();
  const asked: { src?: string; complete: boolean; naturalWidth: number }[] = [];
  vi.stubGlobal("Image", class { complete = false; naturalWidth = 0; constructor() { asked.push(this); } });
  vi.useFakeTimers({ toFake: ["performance"] });
  const { town } = visitor(4);
  const scene = Object.assign(Object.create(TownScene.prototype), {
    town: { ...town, you: null, members: new Map() }, here: mapOf(town.layout, "belfry" as MapId), drawnShops: town.workshops,
    avatars: new Map(), origins: new Map(), sail: nothing, minimap: { show: nothing }, cameras: { main: {} },
  }) as { update(time: number, delta: number): void };
  scene.update(0, 16);
  scene.update(16, 16);
  expect(asked.map(({ src }) => src)).toEqual(["/lookout.webp"]);
  const parent = new El(), view = picture(parent as unknown as HTMLElement, nothing), { style } = parent.children[0]!;
  asked[0]!.complete = true;
  vi.advanceTimersByTime(RETRY_MS - 1);
  view.frame(16);
  expect(asked).toHaveLength(1);
  vi.advanceTimersByTime(1);
  view.frame(16);
  expect(asked).toHaveLength(2);
  expect(style.backgroundImage).toBeUndefined();
  Object.assign(asked[1]!, { complete: true, naturalWidth: 6144 });
  view.frame(16);
  expect(style.backgroundImage).toBe("url(/lookout.webp)");
  expect(loadPicture()).toBe(true);
  vi.useRealTimers();
});
