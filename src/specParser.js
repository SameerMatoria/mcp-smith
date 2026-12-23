"use strict";

const SwaggerParser = require("@apidevtools/swagger-parser");

/**
 * Loads and dereferences an OpenAPI spec from a URL or file path.
 * Normalizes OpenAPI 2.0, 3.0, and 3.1 into a unified internal format.
 *
 * @param {string} source - URL or local file path to the spec
 * @returns {Promise<ParsedSpec>} Normalized spec object
 */
async function parseSpec(source) {
  let api;

  try {
    api = await SwaggerParser.dereference(source);
  } catch (err) {
    throw new Error(`Failed to load spec from "${source}": ${err.message}`);
  }

  const version = detectVersion(api);
  const endpoints = extractEndpoints(api, version);
  const securitySchemes = extractSecuritySchemes(api, version);
  const baseUrl = extractBaseUrl(api, version);

  return {
    title: api.info?.title || "Untitled API",
    version: api.info?.version || "0.0.0",
    specVersion: version,
    baseUrl,
    endpoints,
    securitySchemes,
  };
}

/**
 * Detects whether the spec is OpenAPI 2.0 ("swagger") or 3.x ("openapi").
 */
function detectVersion(api) {
  if (api.swagger && api.swagger.startsWith("2")) return "2.0";
  if (api.openapi && api.openapi.startsWith("3")) return "3.x";
  return "unknown";
}

/**
 * Extracts the base URL from the spec.
 * OpenAPI 3.x: first entry in servers[].url
 * Swagger 2.0: scheme + host + basePath
 */
function extractBaseUrl(api, version) {
  if (version === "3.x") {
    const servers = api.servers || [];
    if (servers.length > 0 && servers[0].url) {
      let url = servers[0].url;
      // Resolve server variables with defaults: {variable} → default value
      const vars = servers[0].variables || {};
      for (const [varName, varDef] of Object.entries(vars)) {
        const defaultVal = varDef.default || varName;
        url = url.replace(`{${varName}}`, defaultVal);
      }
      return url.replace(/\/+$/, ""); // strip trailing slash
    }
  }

  if (version === "2.0") {
    const host = api.host || "";
    const basePath = api.basePath || "";
    const schemes = api.schemes || ["https"];
    if (host) {
      const scheme = schemes.includes("https") ? "https" : schemes[0] || "https";
      return `${scheme}://${host}${basePath}`.replace(/\/+$/, "");
    }
  }

  return "";
}

/**
 * Extracts all endpoints from the spec paths.
 * Returns an array of normalized endpoint objects.
 */
function extractEndpoints(api, version) {
  const paths = api.paths || {};
  const endpoints = [];

  if (Object.keys(paths).length === 0) {
    console.warn("[mcp-smith] Warning: spec has no paths defined.");
  }

  for (const [path, pathItem] of Object.entries(paths)) {
    if (!pathItem || typeof pathItem !== "object") continue;

    // Extract path-level parameters (shared across all operations on this path)
    const pathLevelParams = pathItem.parameters || [];

    const HTTP_METHODS = ["get", "post", "put", "patch", "delete", "head", "options", "trace"];

    for (const method of HTTP_METHODS) {
      const operation = pathItem[method];
      if (!operation) continue;

      try {
        const endpoint = normalizeEndpoint(path, method.toUpperCase(), operation, version, api, pathLevelParams);
        endpoints.push(endpoint);
      } catch (err) {
        console.warn(
          `[mcp-smith] Warning: skipping ${method.toUpperCase()} ${path} — ${err.message}`
        );
      }
    }
  }

  return endpoints;
}

/**
 * Normalizes a single operation into a unified endpoint object.
 * Merges path-level parameters with operation-level parameters.
 * Operation-level params override path-level params with the same name+in.
 */
function normalizeEndpoint(path, method, operation, version, api, pathLevelParams = []) {
  const operationId = operation.operationId || null;

  if (!operationId) {
    console.warn(
      `[mcp-smith] Warning: missing operationId for ${method} ${path} — will derive name`
    );
  }

  const operationParams = extractParameters(operation, version);
  const pathParams = extractParameters({ parameters: pathLevelParams }, version);

  // Merge: operation-level params win over path-level params with same name+in
  const opParamKeys = new Set(operationParams.map((p) => `${p.in}:${p.name}`));
  const mergedParams = [
    ...operationParams,
    ...pathParams.filter((p) => !opParamKeys.has(`${p.in}:${p.name}`)),
  ];

  const requestBody = extractRequestBody(operation, version);
  const responses = extractResponses(operation);
  const tags = operation.tags || [];
  const security = operation.security || api.security || [];

  return {
    operationId,
    path,
    method,
    summary: operation.summary || operation.description || null,
    description: operation.description || operation.summary || null,
    tags,
    parameters: mergedParams,
    requestBody,
    responses,
    security,
  };
}

/**
 * Extracts and normalizes parameters from an operation.
 */
function extractParameters(operation, _version) {
  const params = operation.parameters || [];
  const result = [];

  for (const param of params) {
    if (!param || typeof param !== "object") continue;

    try {
      result.push({
        name: param.name || "unnamed",
        in: param.in || "query",
        required: param.required === true,
        description: param.description || null,
        schema: param.schema || inferSchemaFromParam(param),
      });
    } catch (err) {
      console.warn(`[mcp-smith] Warning: could not parse parameter — ${err.message}`);
    }
  }

  return result;
}

/**
 * Infers a schema from an OpenAPI 2.0-style parameter (no nested schema field).
 */
function inferSchemaFromParam(param) {
  return {
    type: param.type || "string",
    format: param.format,
    enum: param.enum,
    items: param.items,
  };
}

/**
 * Extracts request body schema (OpenAPI 3.x requestBody or 2.0 body param).
 */
function extractRequestBody(operation, version) {
  // OpenAPI 3.x
  if (version === "3.x" && operation.requestBody) {
    const content = operation.requestBody.content || {};
    const jsonContent = content["application/json"] || content["*/*"] || Object.values(content)[0];

    if (!jsonContent) return null;

    return {
      required: operation.requestBody.required === true,
      schema: jsonContent.schema || null,
      description: operation.requestBody.description || null,
    };
  }

  // OpenAPI 2.0 — body param
  if (version === "2.0") {
    const bodyParam = (operation.parameters || []).find((p) => p.in === "body");
    if (bodyParam) {
      return {
        required: bodyParam.required === true,
        schema: bodyParam.schema || null,
        description: bodyParam.description || null,
      };
    }

    // formData
    const formParams = (operation.parameters || []).filter((p) => p.in === "formData");
    if (formParams.length > 0) {
      return {
        required: formParams.some((p) => p.required),
        schema: {
          type: "object",
          properties: Object.fromEntries(
            formParams.map((p) => [p.name, { type: p.type || "string" }])
          ),
          required: formParams.filter((p) => p.required).map((p) => p.name),
        },
        description: "Form data",
      };
    }
  }

  return null;
}

/**
 * Extracts response info — primarily to detect response type.
 */
function extractResponses(operation) {
  const responses = operation.responses || {};
  const result = {};

  for (const [statusCode, response] of Object.entries(responses)) {
    if (!response || typeof response !== "object") continue;

    let responseType = "unknown";
    const content = response.content || {};

    if (content["application/json"]) responseType = "json";
    else if (content["text/plain"] || content["text/html"]) responseType = "text";
    else if (Object.keys(content).length > 0) responseType = "binary";
    // OpenAPI 2.0 schema on response directly
    else if (response.schema) responseType = "json";

    result[statusCode] = {
      description: response.description || null,
      responseType,
    };
  }

  return result;
}

/**
 * Extracts security schemes from the spec.
 */
function extractSecuritySchemes(api, version) {
  const schemes = {};

  if (version === "3.x") {
    const defs = api.components?.securitySchemes || {};
    for (const [name, scheme] of Object.entries(defs)) {
      schemes[name] = normalizeScheme(scheme);
    }
  } else if (version === "2.0") {
    const defs = api.securityDefinitions || {};
    for (const [name, scheme] of Object.entries(defs)) {
      schemes[name] = normalizeScheme(scheme);
    }
  }

  return schemes;
}

/**
 * Normalizes a security scheme to a consistent shape.
 */
function normalizeScheme(scheme) {
  if (!scheme) return { type: "unknown" };

  return {
    type: scheme.type || "unknown",
    scheme: scheme.scheme || null, // e.g. "bearer", "basic"
    in: scheme.in || null, // "header", "query", "cookie"
    name: scheme.name || null, // header/query param name for apiKey
    flows: scheme.flows || null, // OAuth2
    description: scheme.description || null,
  };
}

module.exports = { parseSpec };
