import { expect, test } from "vitest";
import { avatarUrl } from "./avatar";

test("GitHub の ID からアイコンの URL を作る", () => {
  expect(avatarUrl("583231")).toBe("https://avatars.githubusercontent.com/u/583231?s=64");
});

test.each(["bot:583231", "guest", "", "0", "583231/", "1000000000000", "9999999999999"])(
  "仮の人や GitHub の ID でない値では画像を頼まない (%s)",
  id => expect(avatarUrl(id)).toBeNull(),
);
