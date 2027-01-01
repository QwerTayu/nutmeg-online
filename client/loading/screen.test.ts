import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CAME_KEY } from "../src/came-before";
import type { Loading } from "../src/loading";
import { inlineLoading, loadingScreen } from "./inline";

// index.html に書き込む船の画面を、偽の画面と時計で動かす。

const PAGE = loadingScreen(), SCRIPT = PAGE.slice(PAGE.indexOf("<script>") + 8, PAGE.indexOf("</script>"));

function open({ came = true, search = "", calm = false } = {}) {
  const classes = new Set<string>(), styles = new Map<string, number>(), words = { textContent: "" };
  const box = {
    hidden: true,
    style: { setProperty: (name: string, value: number) => styles.set(name, value) },
    classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name), toggle: (name: string, on: boolean) => { on ? classes.add(name) : classes.delete(name); } },
    querySelector: () => words,
  };
  const window = {} as { loading: Loading };
  new Function("window", "document", "localStorage", "location", "matchMedia", SCRIPT)(
    window, { getElementById: () => box }, { getItem: (key: string) => (came && key === CAME_KEY ? "1" : null) }, { search }, () => ({ matches: calm }),
  );
  return { loading: window.loading, box, classes, words, progress: () => styles.get("--p") };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

test("1 つの文字列にまとまっていて、ほかのファイルを読まない", () => {
  expect(PAGE).not.toMatch(/%[A-Z_]+%/);
  expect(PAGE.match(/url\((?!"data:|&quot;data:)/g)).toBeNull();
  expect(PAGE).not.toMatch(/ src=|https?:(?!\/\/www\.w3\.org\/2000\/svg)/);
  // どの端末も初めに読むので、重くしない。
  expect(PAGE.length).toBeLessThan(50_000);
});

test("前に 3D の町に入った端末でだけ、ログインの返事を待たずに出す。2D の町を選んだ人には出さない", () => {
  expect(open().box.hidden).toBe(false);
  for (const page of [open({ came: false }), open({ search: "?town3d=0" })]) expect([page.box.hidden, page.loading.over]).toEqual([true, true]);
});

test("船と言葉は 0.3 秒たってから出し、それより早く開けたら、何も見せずに消す", () => {
  const quick = open(), slow = open();
  vi.advanceTimersByTime(299);
  quick.loading.end();
  expect([quick.box.hidden, quick.loading.over]).toEqual([true, true]);
  vi.advanceTimersByTime(1);
  expect([quick.words.textContent, slow.words.textContent]).toEqual(["", "港へ向かっています"]);
});

test("開けると、押す操作をすぐに町へ通し、薄くし終えてから消す", () => {
  const { loading, box, classes, progress } = open();
  vi.advanceTimersByTime(1000);
  loading.end();
  expect([loading.over, classes.has("gone"), box.hidden, progress()]).toEqual([true, true, false, 1]);
  vi.advanceTimersByTime(600);
  expect(box.hidden).toBe(true);
});

test("進み具合は後戻りしない", () => {
  const { loading, progress } = open();
  loading.set(0.5);
  loading.set(0.3);
  expect(progress()).toBe(0.5);
  loading.set(7);
  expect(progress()).toBe(1);
});

test("町が見えなくても、初めに出してから 20 秒で必ず開き、そのあとはもう出さない", () => {
  const { loading, box } = open();
  vi.advanceTimersByTime(15_000);
  loading.show();
  vi.advanceTimersByTime(4999);
  expect(loading.over).toBe(false);
  vi.advanceTimersByTime(1);
  expect(loading.over).toBe(true);
  vi.advanceTimersByTime(600);
  loading.show();
  expect([box.hidden, loading.over]).toEqual([true, true]);
});

test("途中で開けて設定を見せたあと、もう一度初めから出せる", () => {
  const { loading, box, classes, words, progress } = open();
  vi.advanceTimersByTime(1000);
  loading.set(0.6);
  loading.end();
  loading.show();
  expect([box.hidden, classes.has("gone"), words.textContent, progress()]).toEqual([false, false, "", 0]);
  // 前に開けたときの、消すタイマーが残っていない。
  vi.advanceTimersByTime(19_999);
  expect([box.hidden, loading.over, words.textContent]).toEqual([false, false, "港へ向かっています"]);
  vi.advanceTimersByTime(1);
  expect(loading.over).toBe(true);
});

test("動きを減らす設定では、進み具合で灯りだけを変える", () => {
  expect(open({ calm: true }).classes.has("calm")).toBe(true);
  expect(open().classes.has("calm")).toBe(false);
});

test("index.html に船の画面を入れられなければ、組み立てを止める", () => {
  const { transformIndexHtml } = inlineLoading() as unknown as { transformIndexHtml: { handler: (html: string, context: { path: string }) => string } };
  expect(transformIndexHtml.handler("<body></body>", { path: "/lookout.html" })).toBe("<body></body>");
  expect(transformIndexHtml.handler("<body><p></p></body>", { path: "/index.html" })).toContain("window.loading");
  expect(() => transformIndexHtml.handler('<body class="town"></body>', { path: "/index.html" })).toThrow("<body>");
});
