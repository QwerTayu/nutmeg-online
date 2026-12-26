import { type MemberId, OUTBOUND_MS, SHIP_SEATS, VOYAGE_MS } from "@nutmeg/shared";
import { expect, test } from "vitest";
import { board } from "./voyage";

const [a, b, c] = ["1", "2", "3"] as [MemberId, MemberId, MemberId];

test("1 人で来ると、港の船が、その時刻に迎えに出る", () => {
  expect(board(null, a, 1000)).toEqual({ sailedAt: 1000, riders: [a] });
});

test("続けて来た人は、船が沖へ向かっている間なら同じ船に乗り、前の人の立つところは変わらない", () => {
  const first = board(null, a, 1000)!;
  expect(board(first, b, 1000 + OUTBOUND_MS - 1)).toEqual({ sailedAt: 1000, riders: [a, b] });
  expect(first.riders).toEqual([a]);
});

test("船が戻り始めてから降ろし終えるまでに来た人は乗れず、泊まったら次の船が出る", () => {
  const first = board(null, a, 1000)!;
  expect(board(first, b, 1000 + OUTBOUND_MS)).toBeNull();
  expect(board(first, b, 1000 + VOYAGE_MS - 1)).toBeNull();
  expect(board(first, c, 1000 + VOYAGE_MS)).toEqual({ sailedAt: 1000 + VOYAGE_MS, riders: [c] });
});

test("満員の船には乗れない", () => {
  let voyage = board(null, a, 1000)!;
  for (let i = 1; i < SHIP_SEATS; i++) voyage = board(voyage, String(i + 1) as MemberId, 1000 + i)!;
  expect(voyage.riders).toHaveLength(SHIP_SEATS);
  expect(board(voyage, "99" as MemberId, 1100)).toBeNull();
});
