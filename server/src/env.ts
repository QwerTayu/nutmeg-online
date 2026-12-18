import type { Town } from "./town";

export interface Env {
  TOWN: DurableObjectNamespace<Town>;
  DB: D1Database;
  GITHUB_ORG: string;
  TOWN_BOTS?: number | string;
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
  SESSION_SECRET: string;
  GITHUB_WEBHOOK_SECRET: string;
}
