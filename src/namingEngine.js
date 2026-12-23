"use strict";

const MAX_NAME_LENGTH = 64;

/**
 * Derives a clean, snake_case tool name from an endpoint.
 *
 * Priority:
 *  1. operationId — sanitized to snake_case
 *  2. method + path — derived systematically
 *
 * @param {string|null} operationId
 * @param {string} method - HTTP method (GET, POST, etc.)
 * @param {string} path - e.g. /repos/{owner}/{repo}/issues
 * @param {Set<string>} [usedNames] - set of already-used names (for dedup)
 * @returns {string} clean tool name
 */
function deriveToolName(operationId, method, path, usedNames = new Set()) {
  let name;

  if (operationId && operationId.trim()) {
    name = sanitizeToSnakeCase(operationId.trim());
  } else {
    name = deriveFromMethodAndPath(method, path);
  }

  // Truncate
  if (name.length > MAX_NAME_LENGTH) {
    name = name.slice(0, MAX_NAME_LENGTH);
    // Avoid trailing underscores after truncation
    name = name.replace(/_+$/, "");
  }

  // Ensure not empty after all transforms
  if (!name) {
    name = "unknown_endpoint";
  }

  // Deduplicate
  name = deduplicateName(name, usedNames);
  usedNames.add(name);

  return name;
}

/**
 * Sanitizes an arbitrary string to snake_case.
 * Handles camelCase, PascalCase, kebab-case, dot.notation, spaces, etc.
 *
 * Examples:
 *   "createIssue"    → "create_issue"
 *   "GetUserById"    → "get_user_by_id"
 *   "list-repos"     → "list_repos"
 *   "my.api.method"  → "my_api_method"
 */
function sanitizeToSnakeCase(str) {
  // Insert underscore before uppercase letters that follow lowercase letters or digits
  // (handles camelCase and PascalCase)
  let result = str
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2");

  result = result
    .toLowerCase()
    .replace(/[\s\-\.\/]+/g, "_") // spaces, hyphens, dots, slashes → underscore
    .replace(/[^a-z0-9_]/g, "_") // any remaining non-alphanumeric → underscore
    .replace(/_+/g, "_") // collapse multiple underscores
    .replace(/^_+|_+$/g, ""); // strip leading/trailing underscores

  return result;
}

/**
 * Derives a name from HTTP method + path when operationId is absent.
 *
 * Rules:
 *  - GET    → "get_..."
 *  - POST   → "create_..."
 *  - PUT    → "update_..."   (full replace)
 *  - PATCH  → "patch_..."
 *  - DELETE → "delete_..."
 *  - HEAD   → "head_..."
 *
 * Path segments:
 *  - Literal segments  → kept as-is
 *  - {param} segments  → replaced with "by_{param}" if it's the last segment,
 *                         or just the param name otherwise
 *
 * Examples:
 *  POST /repos/{owner}/{repo}/issues      → "create_repos_owner_repo_issues"
 *  GET  /users/{id}                       → "get_users_by_id"
 *  GET  /users/{userId}/posts/{postId}    → "get_users_userId_posts_by_postId"
 */
function deriveFromMethodAndPath(method, path) {
  const prefix = methodToPrefix(method.toUpperCase());

  const segments = path
    .split("/")
    .filter(Boolean) // remove empty strings from leading "/"
    .map((seg, idx, arr) => {
      const isParam = seg.startsWith("{") && seg.endsWith("}");
      if (!isParam) return sanitizeToSnakeCase(seg);

      const paramName = seg.slice(1, -1); // strip { }
      const isLast = idx === arr.length - 1;
      return isLast ? `by_${sanitizeToSnakeCase(paramName)}` : sanitizeToSnakeCase(paramName);
    });

  const pathPart = segments.join("_").replace(/_+/g, "_").replace(/^_|_$/g, "");

  return pathPart ? `${prefix}_${pathPart}` : prefix;
}

/**
 * Maps HTTP method to a readable verb prefix.
 */
function methodToPrefix(method) {
  const map = {
    GET: "get",
    POST: "create",
    PUT: "update",
    PATCH: "patch",
    DELETE: "delete",
    HEAD: "head",
    OPTIONS: "options",
    TRACE: "trace",
  };
  return map[method] || method.toLowerCase();
}

/**
 * Ensures a name is unique within usedNames by appending _2, _3, etc.
 */
function deduplicateName(name, usedNames) {
  if (!usedNames.has(name)) return name;

  let counter = 2;
  let candidate = `${name}_${counter}`;

  while (usedNames.has(candidate)) {
    counter++;
    candidate = `${name}_${counter}`;
  }

  return candidate;
}

module.exports = { deriveToolName, sanitizeToSnakeCase, deriveFromMethodAndPath };
