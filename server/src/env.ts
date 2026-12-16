import type { Town } from "./town";

export interface Env {
  TOWN: DurableObjectNamespace<Town>;
  GITHUB_WEBHOOK_SECRET: string;
}
