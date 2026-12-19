import { describe, expect, test } from "vitest";
import { parseGithubWebhook } from "./activity";
import push from "./fixtures/github/push.json";
import pullRequestClosed from "./fixtures/github/pull_request_closed.json";
import pullRequestReview from "./fixtures/github/pull_request_review.json";

const deliveryId = "72d3162e-cc78-11e3-81ab-4c9367dc0958";
const parse = (event: string, payload: unknown) =>
  parseGithubWebhook({ event, deliveryId, body: JSON.stringify(payload) });

describe("parseGithubWebhook", () => {
  test("a push is one activity for the pusher, at the push time", () => {
    expect(parse("push", push)).toEqual([
      {
        source: "github",
        repository: "example-org/town",
        deliveryId,
        githubUserId: 583231,
        githubLogin: "octocat",
        kind: "push",
        at: Date.parse("2026-12-16T01:00:00Z"),
      },
    ]);
  });

  test("a merged pull request is credited to its author, not to whoever merged it", () => {
    expect(parse("pull_request", pullRequestClosed)).toEqual([
      {
        source: "github",
        repository: "example-org/town",
        deliveryId,
        githubUserId: 583231,
        githubLogin: "octocat",
        kind: "pull_request_merged",
        at: Date.parse("2026-12-16T01:05:00Z"),
      },
    ]);
  });

  test("a pull request closed without merging is not activity", () => {
    const unmerged = {
      ...pullRequestClosed,
      pull_request: { ...pullRequestClosed.pull_request, merged: false, merged_at: null },
    };
    expect(parse("pull_request", unmerged)).toEqual([]);
  });

  test("other pull request actions are not activity", () => {
    expect(parse("pull_request", { ...pullRequestClosed, action: "opened" })).toEqual([]);
  });

  test("a submitted review is credited to the reviewer", () => {
    expect(parse("pull_request_review", pullRequestReview)).toEqual([
      {
        source: "github",
        repository: "example-org/town",
        deliveryId,
        githubUserId: 2,
        githubLogin: "monalisa",
        kind: "pull_request_review",
        at: Date.parse("2026-12-16T01:10:00Z"),
      },
    ]);
  });

  test("an edited review is not activity", () => {
    expect(parse("pull_request_review", { ...pullRequestReview, action: "edited" })).toEqual([]);
  });

  test("a push by a bot is not activity", () => {
    const byBot = { ...push, sender: { login: "dependabot[bot]", id: 49699333, type: "Bot" } };
    expect(parse("push", byBot)).toEqual([]);
  });

  test("a merged pull request opened by a bot is not activity", () => {
    const fromBot = {
      ...pullRequestClosed,
      pull_request: {
        ...pullRequestClosed.pull_request,
        user: { login: "dependabot[bot]", id: 49699333, type: "Bot" },
      },
    };
    expect(parse("pull_request", fromBot)).toEqual([]);
  });

  test("deleting a branch is not activity", () => {
    expect(parse("push", { ...push, deleted: true, head_commit: null, commits: [] })).toEqual([]);
  });

  test("events it does not count, like ping, are accepted with no activity", () => {
    expect(parse("ping", { zen: "Keep it logically awesome.", hook_id: 1 })).toEqual([]);
  });

  test("a payload without its sender is malformed", () => {
    const { sender: _, ...noSender } = push;
    expect(parse("push", noSender)).toBeNull();
  });

  test("a body that is not JSON is malformed", () => {
    expect(parseGithubWebhook({ event: "push", deliveryId, body: "payload=%7B%7D" })).toBeNull();
  });

  test("a request without the event or delivery header is malformed", () => {
    const body = JSON.stringify(push);
    expect(parseGithubWebhook({ event: null, deliveryId, body })).toBeNull();
    expect(parseGithubWebhook({ event: "push", deliveryId: null, body })).toBeNull();
  });
});
