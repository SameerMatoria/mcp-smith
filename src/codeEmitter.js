"use strict";

const path = require("path");
const fs = require("fs-extra");
const Handlebars = require("handlebars");
const prettier = require("prettier");
const { resolveAuth } = require("./authResolver");

// Register Handlebars helpers
Handlebars.registerHelper("escapeDescription", (str) => {
  if (!str) return "";
  return String(str).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, " ");
});

/**
 * Emits all generated TypeScript source files to the output directory.
 *
 * Output structure:
 *   <outputDir>/
 *     src/
 *       index.ts          — MCP server entry point
 *       tools/
 *         <name>.ts       — one file per tool
 *       lib/
 *         client.ts       — shared axios client
 *
 * @param {object} params
 * @param {ToolDefinition[]} params.tools
 * @param {object} params.parsedSpec - full parsed spec (for title, version, auth)
 * @param {string} params.outputDir
 * @param {object} [params.authOptions] - { envVar, authType }
 */
async function emitAll({ tools, parsedSpec, outputDir, authOptions = {} }) {
  const templatesDir = path.join(__dirname, "..", "templates");

  // Ensure output directories exist
  await fs.ensureDir(path.join(outputDir, "src", "tools"));
  await fs.ensureDir(path.join(outputDir, "src", "lib"));

  const prettierConfig = await loadPrettierConfig();

  // 1. Clean up stale tool files from previous generation
  const toolsDir = path.join(outputDir, "src", "tools");
  const expectedToolFiles = new Set(tools.map((t) => `${t.name}.ts`));
  try {
    const existingFiles = await fs.readdir(toolsDir);
    const staleFiles = existingFiles.filter(
      (f) => f.endsWith(".ts") && !expectedToolFiles.has(f)
    );
    await Promise.all(
      staleFiles.map((f) => fs.remove(path.join(toolsDir, f)))
    );
    if (staleFiles.length > 0) {
      console.log(`[mcp-smith] Cleaned up ${staleFiles.length} stale tool file(s)`);
    }
  } catch {
    // toolsDir may not exist yet on first run — that's fine
  }

  // 2. Emit each tool file (parallel)
  const toolTemplate = loadTemplate(path.join(templatesDir, "tool.ts.hbs"));
  await Promise.all(
    tools.map(async (tool) => {
      const source = renderTool(toolTemplate, tool);
      const formatted = await formatTypeScript(source, prettierConfig);
      const filePath = path.join(outputDir, "src", "tools", `${tool.name}.ts`);
      await fs.writeFile(filePath, formatted, "utf8");
    })
  );

  // 3. Emit server entry point
  const serverTemplate = loadTemplate(path.join(templatesDir, "server.ts.hbs"));
  const serverSource = serverTemplate({
    tools,
    serverName: slugify(parsedSpec.title),
    serverVersion: parsedSpec.version || "1.0.0",
  });
  const formattedServer = await formatTypeScript(serverSource, prettierConfig);
  await fs.writeFile(
    path.join(outputDir, "src", "index.ts"),
    formattedServer,
    "utf8"
  );

  // 4. Emit client
  const clientTemplate = loadTemplate(path.join(templatesDir, "client.ts.hbs"));
  const clientContext = buildClientContext(parsedSpec, authOptions);
  const clientSource = clientTemplate(clientContext);
  const formattedClient = await formatTypeScript(clientSource, prettierConfig);
  await fs.writeFile(
    path.join(outputDir, "src", "lib", "client.ts"),
    formattedClient,
    "utf8"
  );

  return {
    toolsCount: tools.length,
    outputDir,
  };
}

/**
 * Renders a single tool file from the tool template.
 */
function renderTool(template, tool) {
  const pathParamNames = tool.pathParams.map((p) => p.name).join(", ");
  const hasBodyOrQuery = tool.queryParams.length > 0 || tool.bodySchema !== null;

  // Determine the body argument for non-GET requests
  let bodyArg = "{}";
  if (tool.bodySchema) {
    if (tool.pathParams.length > 0 || tool.queryParams.length > 0) {
      bodyArg = "rest";
    } else {
      bodyArg = "args";
    }
  } else if (tool.queryParams.length > 0) {
    // Only use "rest" when there are query params (rest is destructured from args)
    bodyArg = "rest";
  }
  // When there are only path params and no body/query, bodyArg stays "{}"

  const method = tool.method.toUpperCase();

  const hasQueryOrHeaders = tool.queryParams.length > 0 || tool.headerParams.length > 0;
  const hasBothQueryAndHeaders = tool.queryParams.length > 0 && tool.headerParams.length > 0;

  return template({
    name: tool.name,
    description: tool.description,
    zodSchema: tool.zodSchema,
    zodSchemaRef: `${tool.name}.schema`,
    pathTemplate: tool.pathTemplate,
    pathParams: tool.pathParams,
    queryParams: tool.queryParams,
    headerParams: tool.headerParams,
    pathParamNames,
    hasBodyOrQuery,
    hasQueryOrHeaders,
    hasBothQueryAndHeaders,
    bodyArg,
    method,
    isGet: method === "GET",
    isPost: method === "POST",
    isPut: method === "PUT",
    isPatch: method === "PATCH",
    isDelete: method === "DELETE",
    isJsonResponse: tool.responseType === "json" || tool.responseType === "unknown",
  });
}

/**
 * Builds the context object for the client template using authResolver.
 */
function buildClientContext(parsedSpec, authOptions) {
  const authConfig = resolveAuth(parsedSpec.securitySchemes, {
    authType: authOptions.authType || null,
    envVar: authOptions.envVar || "API_KEY",
  });

  const baseUrl = parsedSpec.baseUrl || "";

  return {
    baseUrl,
    envVar: authConfig.envVar,
    hasAuth: authConfig.hasAuth,
    authDescription: authConfig.description,
    isBearerAuth: authConfig.isBearerAuth,
    isApiKeyHeader: authConfig.isApiKeyHeader,
    isApiKeyQuery: authConfig.isApiKeyQuery,
    isApiKeyCookie: authConfig.isApiKeyCookie,
    isBasicAuth: authConfig.isBasicAuth,
    isOAuth2: authConfig.isOAuth2,
    apiKeyHeaderName: authConfig.apiKeyHeaderName,
    apiKeyQueryName: authConfig.apiKeyQueryName,
    apiKeyCookieName: authConfig.apiKeyCookieName,
    hasMultiAuth: authConfig.hasMultiAuth,
    secondaryApiKeyHeader: authConfig.secondaryApiKeyHeader,
    secondaryApiKeyHeaderName: authConfig.secondaryApiKeyHeaderName,
    secondaryBearer: authConfig.secondaryBearer,
  };
}

/**
 * Loads and compiles a Handlebars template from disk.
 */
function loadTemplate(filePath) {
  const source = fs.readFileSync(filePath, "utf8");
  return Handlebars.compile(source);
}

/**
 * Formats a TypeScript source string with prettier.
 * If prettier fails, returns the unformatted string + a warning.
 */
async function formatTypeScript(source, config) {
  try {
    return await prettier.format(source, {
      ...config,
      parser: "typescript",
    });
  } catch (err) {
    console.warn(`[mcp-smith] Warning: prettier failed — ${err.message}`);
    return source;
  }
}

async function loadPrettierConfig() {
  try {
    const configPath = path.join(__dirname, "..", ".prettierrc");
    const raw = await fs.readFile(configPath, "utf8");
    return JSON.parse(raw);
  } catch {
    return { semi: true, singleQuote: false, tabWidth: 2, trailingComma: "es5" };
  }
}

function slugify(str) {
  if (!str) return "mcp-server";
  return str
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

module.exports = { emitAll };
