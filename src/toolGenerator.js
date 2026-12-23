"use strict";

const { deriveToolName } = require("./namingEngine");
const { buildZodSchema } = require("./schemaTransformer");

/**
 * Converts all parsed endpoints into tool definition objects.
 *
 * @param {object} parsedSpec - output of specParser.parseSpec()
 * @param {object} [options]
 * @param {string[]} [options.includeTags]   - only include these tags
 * @param {string[]} [options.excludeMethods] - skip these HTTP methods
 * @returns {ToolDefinition[]}
 */
function generateTools(parsedSpec, options = {}) {
  const { includeTags, excludeMethods } = options;

  let endpoints = parsedSpec.endpoints || [];

  // Apply tag filter
  if (includeTags && includeTags.length > 0) {
    const tagSet = new Set(includeTags.map((t) => t.toLowerCase()));
    endpoints = endpoints.filter((ep) =>
      ep.tags.some((t) => tagSet.has(t.toLowerCase()))
    );
  }

  // Apply method filter
  if (excludeMethods && excludeMethods.length > 0) {
    const methodSet = new Set(excludeMethods.map((m) => m.toUpperCase()));
    endpoints = endpoints.filter((ep) => !methodSet.has(ep.method));
  }

  const usedNames = new Set();
  const tools = [];

  for (const ep of endpoints) {
    try {
      const tool = buildToolDefinition(ep, usedNames);
      tools.push(tool);
    } catch (err) {
      console.warn(
        `[mcp-smith] Warning: skipping ${ep.method} ${ep.path} — ${err.message}`
      );
    }
  }

  return tools;
}

/**
 * Builds a single ToolDefinition from a normalized endpoint.
 *
 * @param {object} endpoint
 * @param {Set<string>} usedNames
 * @returns {ToolDefinition}
 */
function buildToolDefinition(endpoint, usedNames) {
  const name = deriveToolName(
    endpoint.operationId,
    endpoint.method,
    endpoint.path,
    usedNames
  );

  const description =
    endpoint.summary ||
    endpoint.description ||
    `${endpoint.method} ${endpoint.path}`;

  // Separate params by location
  const allParams = endpoint.parameters || [];
  const pathParams = allParams.filter((p) => p.in === "path");
  const queryParams = allParams.filter((p) => p.in === "query");
  const headerParams = allParams.filter((p) => p.in === "header");

  // Build Zod schema string — includes all params + body properties
  const zodSchema = buildZodSchema(allParams, endpoint.requestBody);

  // Detect primary response type
  const responseType = detectResponseType(endpoint.responses);

  // Build path template with JS template literal syntax: /repos/${owner}/${repo}
  const pathTemplate = buildPathTemplate(endpoint.path);

  return {
    name,
    description,
    method: endpoint.method,
    path: endpoint.path,
    pathTemplate,
    pathParams,
    queryParams,
    headerParams,
    bodySchema: endpoint.requestBody,
    zodSchema,
    responseType,
    tags: endpoint.tags || [],
    operationId: endpoint.operationId,
  };
}

/**
 * Converts /repos/{owner}/{repo}/issues → /repos/${encodeURIComponent(String(owner))}/${encodeURIComponent(String(repo))}/issues
 * Applies URI encoding to prevent broken URLs from special characters in path params.
 */
function buildPathTemplate(path) {
  return path.replace(/\{([^}]+)\}/g, "${encodeURIComponent(String($1))}");
}

/**
 * Detects the primary response content type across all responses.
 */
function detectResponseType(responses) {
  if (!responses) return "unknown";

  // Prefer 200/201/default
  const priority = ["200", "201", "default"];
  for (const code of priority) {
    if (responses[code]) {
      return responses[code].responseType || "unknown";
    }
  }

  // Fall back to first response
  const first = Object.values(responses)[0];
  return first?.responseType || "unknown";
}

module.exports = { generateTools, buildToolDefinition };
