import type { Town } from "./town";

export interface Env {
  VOICE_ENABLED?: string;
  VOICE_MONTHLY_GB?: string;
  REALTIME_APP_ID?: string;
  REALTIME_APP_TOKEN?: string;
  REALTIME_API_BASE?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  TOWN: DurableObjectNamespace<Town>;
  DB: D1Database;
  GITHUB_ORG: string;
  TOWN_BOTS?: number | string;
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
  SESSION_SECRET: string;
  GITHUB_WEBHOOK_SECRET: string;
}
