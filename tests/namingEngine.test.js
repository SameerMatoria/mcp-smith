"use strict";

const {
  deriveToolName,
  sanitizeToSnakeCase,
  deriveFromMethodAndPath,
} = require("../src/namingEngine");

describe("sanitizeToSnakeCase", () => {
  test("converts camelCase", () => {
    expect(sanitizeToSnakeCase("createIssue")).toBe("create_issue");
  });

  test("converts PascalCase", () => {
    expect(sanitizeToSnakeCase("GetUserById")).toBe("get_user_by_id");
  });

  test("converts consecutive uppercase (acronym)", () => {
    expect(sanitizeToSnakeCase("parseHTTPRequest")).toBe("parse_http_request");
  });

  test("converts kebab-case", () => {
    expect(sanitizeToSnakeCase("list-repos")).toBe("list_repos");
  });

  test("converts dot.notation", () => {
    expect(sanitizeToSnakeCase("my.api.method")).toBe("my_api_method");
  });

  test("collapses multiple underscores", () => {
    expect(sanitizeToSnakeCase("foo__bar")).toBe("foo_bar");
  });

  test("strips leading/trailing underscores", () => {
    expect(sanitizeToSnakeCase("_foo_")).toBe("foo");
  });

  test("handles spaces", () => {
    expect(sanitizeToSnakeCase("Create New Issue")).toBe("create_new_issue");
  });

  test("strips special characters", () => {
    expect(sanitizeToSnakeCase("foo!bar@baz")).toBe("foo_bar_baz");
  });
});

describe("deriveFromMethodAndPath", () => {
  test("GET /users → get_users", () => {
    expect(deriveFromMethodAndPath("GET", "/users")).toBe("get_users");
  });

  test("GET /users/{id} → get_users_by_id", () => {
    expect(deriveFromMethodAndPath("GET", "/users/{id}")).toBe("get_users_by_id");
  });

  test("POST /repos/{owner}/{repo}/issues → create_repos_owner_repo_issues", () => {
    expect(deriveFromMethodAndPath("POST", "/repos/{owner}/{repo}/issues")).toBe(
      "create_repos_owner_repo_issues"
    );
  });

  test("DELETE /users/{userId} → delete_users_by_userId", () => {
    expect(deriveFromMethodAndPath("DELETE", "/users/{userId}")).toBe(
      "delete_users_by_user_id"
    );
  });

  test("PUT /items/{id} → update_items_by_id", () => {
    expect(deriveFromMethodAndPath("PUT", "/items/{id}")).toBe("update_items_by_id");
  });

  test("GET /users/{userId}/posts/{postId} → last param gets by_ prefix", () => {
    expect(deriveFromMethodAndPath("GET", "/users/{userId}/posts/{postId}")).toBe(
      "get_users_user_id_posts_by_post_id"
    );
  });
});

describe("deriveToolName", () => {
  test("uses operationId when present", () => {
    const used = new Set();
    expect(deriveToolName("createIssue", "POST", "/issues", used)).toBe("create_issue");
  });

  test("falls back to method+path when operationId is null", () => {
    const used = new Set();
    expect(deriveToolName(null, "GET", "/users", used)).toBe("get_users");
  });

  test("falls back when operationId is empty string", () => {
    const used = new Set();
    expect(deriveToolName("", "POST", "/items", used)).toBe("create_items");
  });

  test("deduplicates by appending _2", () => {
    const used = new Set(["create_issue"]);
    expect(deriveToolName("createIssue", "POST", "/issues", used)).toBe("create_issue_2");
  });

  test("deduplicates to _3 when _2 also taken", () => {
    const used = new Set(["create_issue", "create_issue_2"]);
    expect(deriveToolName("createIssue", "POST", "/issues", used)).toBe("create_issue_3");
  });

  test("truncates to 64 chars", () => {
    const longId = "a".repeat(100);
    const used = new Set();
    const result = deriveToolName(longId, "GET", "/x", used);
    expect(result.length).toBeLessThanOrEqual(64);
  });

  test("adds name to usedNames set", () => {
    const used = new Set();
    deriveToolName("listUsers", "GET", "/users", used);
    expect(used.has("list_users")).toBe(true);
  });
});
