import { existsSync, readFileSync } from "node:fs";
import { STAMP_IDS } from "@nutmeg/shared";
import { expect, test } from "vitest";
import { STAMP_LICENSE_URL, stampTextureKey, stampUrl } from "./stamps";

const publicFile = (path: string) => new URL(`../public${path}`, import.meta.url);

test.each(STAMP_IDS)("スタンプ %s の SVG が client/public/stamps にある", (id) => {
  const file = publicFile(stampUrl(id));
  expect(existsSync(file)).toBe(true);
  expect(readFileSync(file, "utf8").trimStart().startsWith("<svg")).toBe(true);
});

test("スタンプを開くボタンは、端末の絵文字ではなく Twemoji の SVG を出す", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const button = html.match(/<button id="stamp-button"[^>]*>(.*?)<\/button>/)?.[1];
  expect(button).toMatch(/<img src="\/stamps\/stamp-button\.svg"/);
  expect(button).not.toMatch(/\p{Extended_Pictographic}/u);
  expect(readFileSync(publicFile("/stamps/stamp-button.svg"), "utf8").trimStart().startsWith("<svg")).toBe(true);
});

test("ライセンスの文と README が client/public/stamps にある", () => {
  expect(existsSync(publicFile(STAMP_LICENSE_URL))).toBe(true);
  expect(existsSync(publicFile("/stamps/README.txt"))).toBe(true);
});

test("スタンプの URL とテクスチャの鍵を作る", () => {
  expect(stampUrl("wave")).toBe("/stamps/wave.svg");
  expect(stampTextureKey("wave")).toBe("stamp:wave");
});
