import { expect, test } from "vitest";
import { LOOK, decodeLook, encodeLook, parseLook } from "./look";

test("見本と同じ順に全ての選択肢を保存できる", () => {
  const last = parseLook("22535387365")!;
  expect(decodeLook(last)).toEqual({
    species: "beast", ear: "rabbit", skin: "umber", eyes: "smile", eye: "slate", beard: "full",
    hair: "buzz", hairColor: "coral", outfit: "merchant", dye: "slate", hat: "bandana",
  });
  for (const [key, list] of Object.entries(LOOK)) {
    for (const [value] of list) {
      const look = { ...decodeLook(last), [key]: value };
      expect(decodeLook(parseLook(encodeLook(look))!)).toEqual(look);
    }
  }
});

test.each([null, 0, {}, "", "0000000000", "000000000000", "30000000000", "00000000006", "0000000000!", "00000 00000"])(
  "壊れた姿 %j は受け取らない", raw => expect(parseLook(raw)).toBeNull(),
);
