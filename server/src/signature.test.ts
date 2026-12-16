import { describe, expect, test } from "vitest";
import { verifyGithubSignature } from "./signature";

// GitHub の説明にある例: https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries
const secret = "It's a Secret to Everybody";
const body = new TextEncoder().encode("Hello, World!");
const signature = "sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17";

describe("verifyGithubSignature", () => {
  test("accepts the signature GitHub computes for the body", async () => {
    expect(await verifyGithubSignature({ secret, body, signature })).toBe(true);
  });

  test("rejects a body that was changed after signing", async () => {
    const changed = new TextEncoder().encode("Hello, World?");
    expect(await verifyGithubSignature({ secret, body: changed, signature })).toBe(false);
  });

  test("rejects a signature made with another secret", async () => {
    expect(await verifyGithubSignature({ secret: "another secret", body, signature })).toBe(false);
  });

  test.each([
    ["missing", null],
    ["empty", ""],
    ["the old sha1 form", "sha1=01dc10d0c83e72ed246219cdd91669667fe2ca59"],
    ["truncated", signature.slice(0, -2)],
  ])("rejects a %s signature header", async (_, header) => {
    expect(await verifyGithubSignature({ secret, body, signature: header })).toBe(false);
  });

  test("never verifies when the secret is not set", async () => {
    expect(await verifyGithubSignature({ secret: "", body, signature })).toBe(false);
  });
});
