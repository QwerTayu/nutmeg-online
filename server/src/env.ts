import type { Town } from "./town";

export interface Env {
  TOWN: DurableObjectNamespace<Town>;
}
