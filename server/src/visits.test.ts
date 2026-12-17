import { describe, expect, test } from "vitest";
import { parseRecordVisits } from "./visits";

describe("parseRecordVisits", () => {
  test("reads a member who records visits, which is how every member starts", () => {
    expect(parseRecordVisits({ record_visits: 1 })).toBe(true);
  });

  test("reads a member who turned recording off", () => {
    expect(parseRecordVisits({ record_visits: 0 })).toBe(false);
  });

  test.each([
    ["no row (not in the member table)", null],
    ["a row without the column (before migration 0003)", { name: "モナ" }],
    ["a value that is neither 0 nor 1", { record_visits: 2 }],
  ])("reads %s as unknown", (_, row) => {
    expect(parseRecordVisits(row)).toBeNull();
  });
});
