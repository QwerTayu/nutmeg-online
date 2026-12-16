import { describe, expect, test } from "vitest";
import { parseAccessToken, parseGithubUser, parseMembership } from "./github";

// 応答の例は GitHub のドキュメントの見本から作る（https://docs.github.com/en/rest/users/users#get-the-authenticated-user）。
const octocat = {
  login: "octocat",
  id: 1,
  node_id: "MDQ6VXNlcjE=",
  avatar_url: "https://github.com/images/error/octocat_happy.gif",
  type: "User",
  name: "monalisa octocat",
  company: "GitHub",
};

describe("parseGithubUser", () => {
  test("reads the member id, login, display name and avatar", () => {
    expect(parseGithubUser(octocat)).toEqual({
      memberId: "1",
      login: "octocat",
      name: "monalisa octocat",
      avatarUrl: "https://github.com/images/error/octocat_happy.gif",
    });
  });

  test.each([
    ["no display name", null],
    ["an empty display name", ""],
    ["a display name of spaces", "  "],
  ])("names a user with %s by their login", (_, name) => {
    expect(parseGithubUser({ ...octocat, name })?.name).toBe("octocat");
  });

  test.each([
    ["no id", { ...octocat, id: undefined }],
    ["an id given as a string", { ...octocat, id: "1" }],
    ["no login", { ...octocat, login: undefined }],
    ["no avatar", { ...octocat, avatar_url: undefined }],
    ["an error body", { message: "Bad credentials" }],
    ["a non-object", "octocat"],
  ])("rejects a user with %s", (_, data) => {
    expect(parseGithubUser(data)).toBeNull();
  });
});

describe("parseAccessToken", () => {
  test("reads the user access token", () => {
    expect(parseAccessToken({ access_token: "ghu_example", expires_in: 28800, token_type: "bearer", scope: "" })).toBe(
      "ghu_example",
    );
  });

  test("reads no token from the error GitHub sends with status 200", () => {
    expect(
      parseAccessToken({ error: "bad_verification_code", error_description: "The code passed is incorrect or expired." }),
    ).toBeNull();
  });
});

describe("parseMembership", () => {
  test("lets in an active member", () => {
    expect(parseMembership(200, { state: "active", role: "member" })).toBe("member");
  });

  test("does not let in a member who has not accepted the invitation yet", () => {
    expect(parseMembership(200, { state: "pending", role: "member" })).toBe("outsider");
  });

  test("does not let in a user with no membership", () => {
    expect(parseMembership(404, { message: "Not Found" })).toBe("outsider");
  });

  test.each([
    ["the organization blocked the app", 403],
    ["GitHub is down", 502],
    ["the token is bad", 401],
  ])("cannot tell when %s", (_, status) => {
    expect(parseMembership(status, { message: "x" })).toBeNull();
  });

  test("cannot tell from a 200 without a state", () => {
    expect(parseMembership(200, {})).toBeNull();
  });
});
