import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

const URL_BASE = process.env.WEBHOOK_URL ?? "http://127.0.0.1:8787";
const endpoint = `${URL_BASE}/webhooks/github`;

function readSecret(): string {
  const devVars = readFileSync(new URL("../server/.dev.vars", import.meta.url), "utf8");
  const secret = devVars.match(/^GITHUB_WEBHOOK_SECRET=(.+)$/m)?.[1]?.trim();
  if (!secret) throw new Error("server/.dev.vars に GITHUB_WEBHOOK_SECRET がない（README の手順で作る）");
  return secret;
}

function sign(secret: string, body: string): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

async function post(body: string, signature: string | null): Promise<{ status: number; deliveryId: string }> {
  const deliveryId = randomUUID();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "GitHub-Hookshot/check-webhook",
    "X-GitHub-Event": "pull_request",
    "X-GitHub-Delivery": deliveryId,
  };
  if (signature !== null) headers["X-Hub-Signature-256"] = signature;
  const response = await fetch(endpoint, { method: "POST", headers, body });
  return { status: response.status, deliveryId };
}

function check(condition: boolean, label: string, detail?: unknown): void {
  if (!condition) throw new Error(`NG  ${label}${detail === undefined ? "" : `\n    ${JSON.stringify(detail)}`}`);
  console.log(`ok  ${label}`);
}

async function main(): Promise<void> {
  const secret = readSecret();
  const body = readFileSync(new URL("../shared/src/fixtures/github/pull_request_closed.json", import.meta.url), "utf8");

  const signed = await post(body, sign(secret, body));
  check(signed.status === 202, "正しく署名したマージ済みの PR は 202", signed);
  console.log(`    delivery ${signed.deliveryId}（wrangler dev のログに github activity の行が出る）`);

  const otherSecret = await post(body, sign(`${secret}-other`, body));
  check(otherSecret.status === 401, "別の secret で署名したものは 401", otherSecret);

  const tampered = await post(body.replace('"merged": true', '"merged": false'), sign(secret, body));
  check(tampered.status === 401, "署名のあとで本文を変えたものは 401", tampered);

  const unsigned = await post(body, null);
  check(unsigned.status === 401, "署名のないものは 401", unsigned);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
