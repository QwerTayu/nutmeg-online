import { readFileSync } from "node:fs";
import { devVar } from "./dev-session.ts";
import { check } from "./peer.ts";
import { postWebhook, sign } from "./webhook.ts";

const EVENT = "pull_request";

async function main(): Promise<void> {
  const body = readFileSync(new URL("../shared/src/fixtures/github/pull_request_closed.json", import.meta.url), "utf8");

  const signed = await postWebhook({ event: EVENT, body });
  check(signed.status === 202, "正しく署名したマージ済みの PR は 202", signed);
  console.log(`    delivery ${signed.deliveryId}（wrangler dev のログに github activity の行が出る）`);

  const otherSecret = await postWebhook({ event: EVENT, body, signature: sign(body, `${devVar("GITHUB_WEBHOOK_SECRET")}-other`) });
  check(otherSecret.status === 401, "別の secret で署名したものは 401", otherSecret);

  const tampered = await postWebhook({ event: EVENT, body: body.replace('"merged": true', '"merged": false'), signature: sign(body) });
  check(tampered.status === 401, "署名のあとで本文を変えたものは 401", tampered);

  const unsigned = await postWebhook({ event: EVENT, body, signature: null });
  check(unsigned.status === 401, "署名のないものは 401", unsigned);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
