import { describe, expect, test } from "vitest";
import { counts, parseConsent, parseOptIn } from "./activity";

const optedInAt = Date.parse("2026-12-17T12:00:00Z");
const MINUTE = 60_000;

describe("counts", () => {
  test("counts activity after the member opted in", () => {
    expect(counts({ name: "モナ", optedInAt }, optedInAt + MINUTE)).toBe(true);
  });

  test("counts activity at the moment the member opted in", () => {
    expect(counts({ name: "モナ", optedInAt }, optedInAt)).toBe(true);
  });

  test("does not reach back to activity before the member opted in", () => {
    expect(counts({ name: "モナ", optedInAt }, optedInAt - 1)).toBe(false);
  });

  test("does not count a member who has not opted in, or opted out", () => {
    expect(counts({ name: "モナ", optedInAt: null }, optedInAt + MINUTE)).toBe(false);
  });

  test("does not count someone who is not in the member table", () => {
    expect(counts(null, optedInAt + MINUTE)).toBe(false);
  });
});

describe("parseConsent", () => {
  test("reads an opted-in member row", () => {
    expect(parseConsent({ name: "モナ", activity_opt_in: 1, opted_in_at: optedInAt })).toEqual({ name: "モナ", optedInAt });
  });

  test("reads an opted-out member row", () => {
    expect(parseConsent({ name: "モナ", activity_opt_in: 0, opted_in_at: null })).toEqual({ name: "モナ", optedInAt: null });
  });

  test("treats a row that says on without a time as off", () => {
    expect(parseConsent({ name: "モナ", activity_opt_in: 1, opted_in_at: null })).toEqual({ name: "モナ", optedInAt: null });
  });

  test("reads no row as no member", () => {
    expect(parseConsent(null)).toBeNull();
  });
});

describe("parseOptIn", () => {
  test.each([
    [true, '{"optIn":true}'],
    [false, '{"optIn":false}'],
  ])("reads optIn %s from JSON", (optIn, body) => {
    expect(parseOptIn("application/json", body)).toBe(optIn);
    expect(parseOptIn("application/json; charset=utf-8", body)).toBe(optIn);
  });

  test.each([
    ["a form post, which another site could send", "application/x-www-form-urlencoded", "optIn=true"],
    ["plain text that looks like JSON", "text/plain", '{"optIn":true}'],
    ["no content type", null, '{"optIn":true}'],
    ["optIn as a string", "application/json", '{"optIn":"true"}'],
    ["no optIn", "application/json", "{}"],
    ["broken JSON", "application/json", "{"],
  ])("rejects %s", (_, contentType, body) => {
    expect(parseOptIn(contentType, body)).toBeNull();
  });
});
