import { isRecord, parseJson } from "./json";

export type ActivityKind = "push" | "pull_request_merged" | "pull_request_review";

export type ActivityEvent = {
  readonly repository?: string;
  readonly source: "github";
  readonly deliveryId: string;
  readonly githubUserId: number;
  readonly githubLogin: string;
  readonly kind: ActivityKind;
  readonly at: number;
};

type GithubUser = { readonly id: number; readonly login: string; readonly isBot: boolean };

export function parseGithubWebhook({
  event,
  deliveryId,
  body,
}: {
  event: string | null;
  deliveryId: string | null;
  body: string;
}): ActivityEvent[] | null {
  const payload = parseJson(body);
  if (!event || !deliveryId || !isRecord(payload)) return null;

  const activity = (kind: ActivityKind, actor: unknown, time: unknown): ActivityEvent[] | null => {
    const user = parseUser(actor);
    const at = parseTime(time);
    if (user === null || at === null) return null;
    if (user.isBot) return [];
    const repo = isRecord(payload.repository) ? payload.repository.full_name : null;
    return [{ ...(typeof repo === "string" ? { repository: repo } : {}), source: "github", deliveryId, githubUserId: user.id, githubLogin: user.login, kind, at }];
  };

  switch (event) {
    case "push": {
      if (payload.deleted === true) return [];
      const repository = isRecord(payload.repository) ? payload.repository : {};
      return activity("push", payload.sender, repository.pushed_at);
    }
    case "pull_request": {
      const pr = payload.pull_request;
      if (!isRecord(pr)) return null;
      if (payload.action !== "closed" || pr.merged !== true) return [];
      return activity("pull_request_merged", pr.user, pr.merged_at);
    }
    case "pull_request_review": {
      const review = payload.review;
      if (!isRecord(review)) return null;
      if (payload.action !== "submitted") return [];
      return activity("pull_request_review", review.user, review.submitted_at);
    }
    default:
      return [];
  }
}

function parseUser(value: unknown): GithubUser | null {
  if (!isRecord(value)) return null;
  const { id, login, type } = value;
  if (typeof id !== "number" || !Number.isInteger(id) || typeof login !== "string") return null;
  return { id, login, isBot: type === "Bot" };
}

function parseTime(value: unknown): number | null {
  if (typeof value === "number") return value * 1000;
  if (typeof value !== "string") return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}
