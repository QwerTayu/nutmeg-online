import { parseGithubWebhook } from "@nutmeg/shared";
import type { Env } from "./env";
import { verifyGithubSignature } from "./signature";

export { Town } from "./town";

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/ws") return env.TOWN.getByName("town").fetch(request);
    if (url.pathname === "/webhooks/github" && request.method === "POST") return receiveGithubWebhook(request, env);
    return new Response("not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;

async function receiveGithubWebhook(request: Request, env: Env): Promise<Response> {
  const body = new Uint8Array(await request.arrayBuffer());
  const signature = request.headers.get("X-Hub-Signature-256");
  if (!(await verifyGithubSignature({ secret: env.GITHUB_WEBHOOK_SECRET, body, signature }))) {
    return new Response("bad signature", { status: 401 });
  }
  const events = parseGithubWebhook({
    event: request.headers.get("X-GitHub-Event"),
    deliveryId: request.headers.get("X-GitHub-Delivery"),
    body: new TextDecoder().decode(body),
  });
  if (events === null) return new Response("malformed payload", { status: 400 });
  console.log("github activity", JSON.stringify(events));
  return new Response(null, { status: 202 });
}
