import { selectTown, Page, withTownChrome } from "./browser.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshTown, signedSession } from "./dev-session.ts";
import { addMembers, localD1 } from "./local-d1.ts";
import { check } from "./peer.ts";

const townPage = selectTown();

const url = process.env.AVATAR_URL ?? "http://localhost:5173";
const shots = process.env.AVATAR_SHOTS;
const me = { id: "583231", name: "octocat", login: "octocat" };

async function screen(port: number): Promise<void> {
  const page = await Page.open(port);
  const session = signedSession({ memberId: me.id, login: me.login, name: me.name });
  for (const [name, value] of [[SESSION_COOKIE, session], [DEV_TOWN_COOKIE, freshTown()]] as const) {
    await page.send("Network.setCookie", { name, value, url, httpOnly: true, sameSite: "Lax" });
  }
  for (const blocked of [true, false]) {
    await page.send("Network.setBlockedURLs", { urls: blocked ? ["*avatars.githubusercontent.com*"] : [] });
    await page.loading(() => page.send("Page.navigate", { url: townPage(url) }));
    await page.townReady();
    const mode = blocked ? "画像を塞いだとき" : "画像を読めるとき";
    // 新しい町では、はじめての人として船で着くので、降りるまで待つ。
    check(await page.waitFor("window.avatarsOnScreen?.()?.length === 1 && !window.arrivalOnScreen()", 15_000), mode + "に町に入れる");
    await page.click("#online");
    check(await page.waitFor('!!document.querySelector("#visit-rows .who i")'), mode + "に履歴が出る");
    // 3D の hasIcon は、札が出ていなくても false になる。名前も見て、札が出ていることを確かめる。
    check(await page.waitFor(`window.avatarsOnScreen()[0].name === ${JSON.stringify(me.name)} && window.avatarsOnScreen()[0].hasIcon === ${!blocked} &&
      ["faces", "online-rows", "visit-rows"].every(id =>
        !!document.querySelector("#" + id + " i canvas") === ${!blocked})`),
      mode + "に町と一覧と履歴に" + (blocked ? "色の丸が残る" : "アイコンが出る"));
    if (shots) await page.screenshot(shots + (blocked ? "/blocked.png" : "/icon.png"));
  }
}

addMembers([me]);
try {
  localD1("UPDATE members SET settings_confirmed = 1 WHERE github_id = 583231");
  await withTownChrome("check-avatars", screen);
} finally {
  localD1("DELETE FROM members WHERE github_id = 583231");
}
