import { isDeepStrictEqual } from "node:util";
import { distance, positionAt } from "../shared/src/motion.ts";
import { Page, withTownChrome } from "./browser.ts";
import { freshMemberId } from "./dev-session.ts";
import { check, sleep } from "./peer.ts";
import { OUTDOOR } from "./town.ts";
import { delayedWalk, enter, verifyStop, you } from "./walk-screen.ts";

async function walk(page: Page, other: Page) {
  const key = (type: "keyDown" | "keyUp", code: string, autoRepeat = false) =>
    page.send("Input.dispatchKeyEvent", { type, code, key: code === "KeyS" ? "s" : code, autoRepeat });
  const chart = async (to: { x: number; y: number }) => {
    await page.click("#minimap");
    const { left, top, width, height } = await page.evaluate<{ left: number; top: number; width: number; height: number }>('document.querySelector("#chart").getBoundingClientRect().toJSON()');
    await page.tap({ x: left + (to.x + 0.5) * width / OUTDOOR.width, y: top + (to.y + 0.5) * height / OUTDOOR.height });
  };
  const tile = await delayedWalk(page, other, () => key("keyDown", "ArrowRight"), async () => {
    await key("keyDown", "ArrowRight", true);
    await key("keyUp", "ArrowRight");
  });
  let x = tile.x;
  for (const delay of [0, 300]) {
    await page.evaluate(`window.delayedMoves = 0; window.moveDelay = ${delay}`);
    const before = page.movesSent;
    await key("keyDown", "ArrowRight");
    await sleep(40);
    await key("keyUp", "ArrowRight");
    await page.next("moved");
    const end = (await page.next("moved"))?.motion.path.at(-1);
    check(end !== undefined && end.x > x && end.x < x + 0.5 && end.y === tile.y && page.movesSent === before + 2,
      `40 ms で離すと半マス以内で止まる（遅れ ${delay} ms）`);
    await verifyStop(page, other, end);
    x = end.x;
    if (delay) check(await page.evaluate("window.delayedMoves === 2"), "歩き始めと停止の返事を遅らせた");
  }
  await page.evaluate("window.moveDelay = 0");
  // 曲がる所（x = 21）より手前の、決まったマスから歩く。船から降りるマスも、遅い機械で歩く長さも、毎回違う。
  // 地図で自分の丸の近くを押すと、歩かずに人を選ぶので、離れているときだけ戻る。
  if (x > 19) {
    const start = { x: 16, y: 37 };
    await chart(start);
    check(await page.next("moved") !== undefined, "曲がる前のマスへ戻る");
    await verifyStop(page, other, start);
    x = start.x;
  }
  const beforeTurn = page.movesSent;
  await key("keyDown", "ArrowRight");
  const right = await page.next("moved");
  check(right !== undefined, "もう一度右に歩く");
  await sleep((21 - x) * 250);
  await key("keyDown", "ArrowUp");
  const turn = await page.next("moved");
  check(turn !== undefined, "右上へ曲がった");
  const { path } = turn.motion;
  const i = path.findIndex((p, k) => p.y < (path[k - 1]?.y ?? p.y));
  const a = path[i - 1]!, b = path[i]!;
  check(b.x - a.x === a.y - b.y && b.x - a.x > 1, "右上へ直線を歩く");
  const speed = (m: typeof turn.motion, t: number) => 10 * distance(positionAt(m, t), positionAt(m, t + 100));
  const t = turn.motion.startedAt + distance(path[0], a) * 250;
  check(Math.abs(speed(turn.motion, t) - speed(right.motion, right.motion.startedAt)) < 0.001, "斜めと横の速さが同じ");
  check(path.some((p, k) => p.x === 23.1875 && path[k + 1]?.x === p.x && path[k + 1]!.y < p.y),
    "壁に当たると上に滑る");
  check(await other.next("moved", 2000, m => isDeepStrictEqual(m, turn)) !== undefined, "別の画面も同じ道、時刻、速さを受け取る");
  await sleep(1100);
  await key("keyUp", "ArrowRight");
  const straight = await page.next("moved");
  check(straight !== undefined && straight.motion.path.at(-1)?.x === 23.1875, "右を離すと上に進む");
  await sleep(180);
  await key("keyUp", "ArrowUp");
  const stop = (await page.next("moved"))?.motion.path.at(-1);
  check(stop !== undefined && stop.x === 23.1875 && page.movesSent === beforeTurn + 4, "押す、曲がる、離すたびに1通");
  await verifyStop(page, other, stop);
  await page.loading(() => page.send("Page.reload"));
  await page.townReady();
  const saved = (await page.next("snapshot"))?.members.find(m => m.memberId === you);
  check(isDeepStrictEqual(saved?.motion.path, [stop]), "読み込み直しても小数の停止位置にいる");
  await verifyStop(page, other, stop);
  const corner = { x: 20, y: 35 };
  const goal = { x: 23, y: 28 };
  for (const [from, to] of [[stop, corner], [corner, goal]] as const) {
    const before = page.movesSent;
    if (to === corner) {
      await page.tap(await page.evaluate<typeof corner>(`window.tileOnScreen(${JSON.stringify(to)})`));
    } else {
      await chart(to);
    }
    const moved = await page.next("moved", 3000, m => m.memberId === you);
    check(moved !== undefined && isDeepStrictEqual(page.lastMovePath, [from, to]), "斜めの道は始点と終点だけ");
    await verifyStop(page, other, to);
    check(page.movesSent === before + 1, to === corner ? "クリックで1通" : "全体マップで1通");
  }
  const afterTurn = page.movesSent;
  for (const selector of ["#menu-button", "#online", "#minimap", "#stamp-button"]) {
    await page.click(selector);
    await key("keyDown", "ArrowRight");
    await key("keyUp", "ArrowRight");
    await sleep(100);
    check(page.movesSent === afterTurn, `${selector} を開いている間は歩かない`);
    await page.click(selector === "#minimap" ? "#map-close" : selector);
  }
  await page.click("#say");
  const before = page.movesSent;
  await key("keyDown", "ArrowRight");
  await key("keyUp", "ArrowRight");
  await page.send("Input.insertText", { text: "wasd" });
  await sleep(200);
  check(await page.evaluate<boolean>('document.querySelector("#say").value === "wasd"') && page.movesSent === before, "ひとことの入力中は歩かない");
}

await withTownChrome("keys", async port => {
  const page = await enter(port, you);
  await withTownChrome("watch", async second => walk(page, await enter(second, freshMemberId())));
});
