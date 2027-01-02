import { mkdirSync } from "node:fs";
import { Page, townAt, withTownChrome } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { addMembers, localD1, removeMembers, type LocalMember } from "./local-d1.ts";
import { check, sleep } from "./peer.ts";

const url = process.env.HARBOR_URL ?? "http://localhost:5173";
const shots = process.env.HARBOR_SHOTS;
const town = freshTown();
const me = { id: freshMemberId(), login: "octocat", name: "旅人" };
const other = { id: freshMemberId(), login: "octocat-other", name: "船乗り" };
const drawn = `window.town3d?.people().find(p => p.memberId === "${me.id}")?.look`;
const opened = 'document.querySelector("#creator[open]")';
const gone = `!${opened} && window.contexts.filter(gl => !gl.isContextLost()).length === 1`;

async function open(port: number, member: LocalMember) {
  const page = await Page.open(port);
  const session = signedSession({ memberId: member.id, login: member.login, name: member.name });
  for (const [name, value] of [
    [SESSION_COOKIE, session],
    [DEV_TOWN_COOKIE, town],
  ] as const) {
    await page.send("Network.setCookie", { name, value, url, httpOnly: true });
  }
  await page.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.contexts = [];
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(type, ...args) {
        const gl = get.call(this, type, ...args);
        if (type.startsWith("webgl") && gl && !window.contexts.includes(gl)) window.contexts.push(gl);
        return gl;
      };`,
  });
  await page.loading(() => page.send("Page.navigate", { url: townAt(url) }));
  return page;
}

async function key(page: Page, key: string, windowsVirtualKeyCode: number) {
  for (const type of ["keyDown", "keyUp"]) await page.send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode });
}

async function change(page: Page) {
  await page.click("#menu-button");
  check(await page.waitFor('!document.querySelector("#visits-opt-in").disabled && !document.querySelector("#activity-opt-in").disabled'), "メニューの設定を読み終えた");
  await page.evaluate('document.querySelector("#change-look").scrollIntoView({block:"center"})');
  await page.click("#change-look");
  check(
    await page.waitFor(`!!${opened} && document.querySelector("#go").textContent === "この姿にする"`, 15000),
    "メニューから甲板を開く",
  );
}

async function verify(page: Page, witness: Page) {
  check(
    await page.waitFor(`!!${opened} && document.querySelector("#go").textContent === "この姿で上陸する" && !window.town3d`, 30000),
    "初回は町に入る前に選ぶ",
  );
  await key(page, "Escape", 27);
  // ブラウザが閉じてしまっても、開き直す。
  await sleep(300);
  check(
    await page.evaluate(`!!${opened} && document.querySelector("#tag span").textContent === "旅人"`),
    "初回は本人の名前が出て、閉じられない",
  );
  await page.evaluate('document.querySelector("[data-tab=species]").focus()');
  await key(page, "ArrowRight", 39);
  check(await page.waitFor('document.querySelector("[data-tab=face]").getAttribute("aria-selected")==="true"'), "右キーで顔を選べる");
  await key(page, "ArrowLeft", 37);
  await page.click('[data-v="beast"]');
  await page.evaluate(`document.querySelector('[data-v="rabbit"]').scrollIntoView({block:"nearest"})`);
  await page.click('[data-v="rabbit"]');
  check(
    await page.waitFor('Array.from(document.querySelectorAll("#body canvas")).every(c=>c.dataset.key)', 15000),
    "選択肢の絵を描いた",
  );
  for (const [width, height] of [
    [844, 390],
    [1280, 800],
    [390, 844],
  ] as const) {
    await page.resize({ width, height, mobile: width < 1000, deviceScaleFactor: width === 390 ? 3 : 1 });
    await sleep(400);
    check(
      await page.evaluate(
        `["#go","#panel","#tabs"].every(s=>{const e=document.querySelector(s),r=e.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth && r.bottom<=innerHeight && e.scrollWidth<=e.clientWidth+1})`,
      ),
      `${width}×${height} で欄が収まる`,
    );
    if (shots) await page.screenshot(`${shots}/looks-${width}.png`, width, height);
    if (width === 844) {
      // iPhone を横にしたときの、左の切り欠きと下の線。
      await page.send("Emulation.setSafeAreaInsetsOverride", { insets: { left: 59, right: 59, bottom: 21 } });
      const gaps = await page.evaluate<number[]>('[document.querySelector("#undo").getBoundingClientRect().left, innerWidth - document.querySelector("#go").getBoundingClientRect().right, innerHeight - document.querySelector("#go").getBoundingClientRect().bottom]');
      check(gaps[0]! >= 59 && gaps[1]! >= 59 && gaps[2]! >= 21, "横向きの iPhone で、ボタンが切り欠きと下の線を避ける", gaps);
      await page.send("Emulation.setSafeAreaInsetsOverride", { insets: {} });
    }
  }
  // 初回の保存だけ通信の失敗にする。押し直しは D1 まで通す。
  await page.evaluate(`(() => {
    const send = window.fetch;
    window.fetch = (path, init) => {
      if (path === "/auth/me/look" && init?.method === "POST") {
        window.fetch = send;
        return Promise.reject(new TypeError());
      }
      return send(path, init);
    };
  })()`);
  await page.click("#go");
  check(
    await page.waitFor(
      `!!${opened} && !!document.querySelector("#creator [role=alert]").textContent && !document.querySelector("#go").disabled && document.querySelector("#cancel").checkVisibility()`,
    ),
    "保存できなければ甲板でやり直せる",
  );
  await page.click("#go");
  await page.townReady();
  check(
    await page.waitFor(`${gone} && window.contexts.length === 2 && ${drawn}?.startsWith("22")`),
    "兎で上陸し、甲板の WebGL を手放した",
  );
  const original = await page.evaluate<string>(drawn);
  check(await witness.waitFor(`${drawn} === "${original}"`, 15000), "相手にも同じ姿で出た");
  await page.loading(() => page.send("Page.reload"));
  await page.townReady();
  check(await page.evaluate(`!${opened} && ${drawn} === "${original}"`), "開き直しても選び直さずに同じ姿で入った");
  await change(page);
  const moves = page.movesSent;
  const frame = await page.evaluate<number>("window.drawnAt");
  await page.evaluate('document.querySelector("#view").focus()');
  await key(page, "ArrowRight", 39);
  await sleep(300);
  check(await page.evaluate(`window.drawnAt === ${frame}`), "甲板の間は町を描かない");
  check(page.movesSent === moves, "矢印で町を歩かなかった");
  await page.click('[data-v="elf"]');
  await page.click("#go");
  const changed = "1" + original.slice(1);
  check(
    (await page.waitFor(`${gone} && ${drawn} === "${changed}"`, 15000)) && (await witness.waitFor(`${drawn} === "${changed}"`, 15000)),
    "両画面でエルフに替わった",
  );
  if (shots) await witness.screenshot(`${shots}/looks-town.png`);
  for (const escape of [false, true]) {
    await change(page);
    await page.click('[data-v="human"]');
    if (escape) await key(page, "Escape", 27);
    else await page.click("#cancel");
    check(
      (await page.waitFor(gone)) &&
        (await page.evaluate<boolean>(`fetch("/auth/me/look").then(r=>r.json()).then(r=>r.look === "${changed}")`)) &&
        (await witness.evaluate<boolean>(`${drawn} === "${changed}"`)),
      "やめても姿は変わらず、町の WebGL だけ残る",
    );
  }
  // 保存できないままでも、町には入れる。
  localD1(`UPDATE members SET look=NULL WHERE github_id=${Number(me.id)}`);
  await page.loading(() => page.send("Page.reload"));
  check(await page.waitFor(`!!${opened}`, 30000), "選んでいない人に戻すと、また甲板が出る");
  await page.evaluate(`(() => {
    const send = window.fetch;
    window.fetch = (path, init) => path === "/auth/me/look" && init?.method === "POST" ? Promise.resolve(new Response("", { status: 500 })) : send(path, init);
  })()`);
  await page.click("#go");
  check(await page.waitFor('document.querySelector("#cancel")?.checkVisibility() && document.querySelector("#cancel").textContent === "あとで選ぶ"'), "保存できないと「あとで選ぶ」が出る");
  await page.click("#cancel");
  await page.townReady();
  check(await page.evaluate(`!${opened} && !${drawn}`), "あとで選ぶと、選ばないまま町に入る");
  localD1(`UPDATE members SET look=NULL WHERE github_id=${Number(me.id)}`);
  await page.loading(() => page.send("Page.navigate", { url: new URL("/?town3d=0", url).href }));
  check(
    await page.waitFor(
      `window.avatarsOnScreen?.().length && !window.town3d && !${opened} && document.querySelector("#change-look").hidden`,
      30000,
    ),
    "未選択でも 2D では甲板もボタンも出ない",
  );
}

if (shots) mkdirSync(shots, { recursive: true });
addMembers([me, other]);
try {
  localD1(
    `UPDATE members SET settings_confirmed=1, look=CASE WHEN github_id=${Number(me.id)} THEN NULL ELSE look END WHERE github_id IN (${Number(me.id)},${Number(other.id)})`,
  );
  // Cookie を共有しない 2 人の画面で見る。
  await withTownChrome("looks-other", async (port) => {
    const witness = await open(port, other);
    await witness.townReady();
    await withTownChrome("looks", async (second) => verify(await open(second, me), witness));
  });
} finally {
  removeMembers([me, other]);
}
