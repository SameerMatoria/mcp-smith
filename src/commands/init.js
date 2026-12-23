"use strict";

const path = require("path");
const fs = require("fs-extra");
const chalk = require("chalk");
const inquirer = require("inquirer");
const { createConfig } = require("../configLoader");

/**
 * Registers the `init` command — interactive wizard to create an OpenAPI spec
 * and .mcpsmithrc config file.
 */
module.exports = function registerInit(program) {
  program
    .command("init")
    .description("Interactive wizard to create an OpenAPI spec and mcp-smith config")
    .option("--dir <directory>", "Target directory", ".")
    .action(async (options) => {
      try {
        await runInit(options);
      } catch (err) {
        console.error(chalk.red(`\nError: ${err.message}`));
        if (process.env.DEBUG) console.error(err.stack);
        process.exit(1);
      }
    });
};

async function runInit(options) {
  const targetDir = path.resolve(options.dir);

  console.log(chalk.bold.cyan("\nmcp-smith init — Create an MCP server config\n"));

  // --- Step 1: API basics ---
  const basics = await inquirer.prompt([
    {
      type: "input",
      name: "title",
      message: "API name:",
      default: "My API",
      validate: (v) => (v.trim() ? true : "Required"),
    },
    {
      type: "input",
      name: "baseUrl",
      message: "Base URL:",
      default: "http://localhost:3000",
      validate: (v) => (v.trim() ? true : "Required"),
    },
    {
      type: "input",
      name: "version",
      message: "API version:",
      default: "1.0.0",
    },
    {
      type: "list",
      name: "authType",
      message: "Authentication type:",
      choices: [
        { name: "None", value: null },
        { name: "Bearer token", value: "bearer" },
        { name: "API Key (header)", value: "apikey-header" },
        { name: "API Key (query param)", value: "apikey-query" },
        { name: "Basic auth", value: "basic" },
      ],
    },
  ]);

  let envVar = "API_KEY";
  if (basics.authType) {
    const authConfig = await inquirer.prompt([
      {
        type: "input",
        name: "envVar",
        message: "Environment variable name for the credential:",
        default: "API_KEY",
      },
    ]);
    envVar = authConfig.envVar;
  }

  // --- Step 2: Add endpoints ---
  console.log(chalk.cyan("\nNow let's add some endpoints.\n"));

  const endpoints = [];
  let addMore = true;

  while (addMore) {
    const ep = await inquirer.prompt([
      {
        type: "list",
        name: "method",
        message: "HTTP method:",
        choices: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      },
      {
        type: "input",
        name: "path",
        message: "Path (e.g. /users/{id}):",
        validate: (v) => (v.startsWith("/") ? true : "Path must start with /"),
      },
      {
        type: "input",
        name: "summary",
        message: "Description:",
        default: "",
      },
      {
        type: "input",
        name: "operationId",
        message: "Operation ID (leave blank to auto-derive):",
        default: "",
      },
    ]);

    // Auto-detect path params
    const pathParamNames = [];
    const pathParamRegex = /\{([^}]+)\}/g;
    let match;
    while ((match = pathParamRegex.exec(ep.path)) !== null) {
      pathParamNames.push(match[1]);
    }

    // Ask about query params
    const hasQuery = await inquirer.prompt([
      {
        type: "confirm",
        name: "addQuery",
        message: "Add query parameters?",
        default: false,
      },
    ]);

    const queryParams = [];
    if (hasQuery.addQuery) {
      let addMoreQuery = true;
      while (addMoreQuery) {
        const qp = await inquirer.prompt([
          {
            type: "input",
            name: "name",
            message: "  Query param name:",
          },
          {
            type: "list",
            name: "type",
            message: "  Type:",
            choices: ["string", "integer", "boolean", "number"],
          },
          {
            type: "confirm",
            name: "required",
            message: "  Required?",
            default: false,
          },
          {
            type: "confirm",
            name: "more",
            message: "  Add another query param?",
            default: false,
          },
        ]);
        queryParams.push({ name: qp.name, type: qp.type, required: qp.required });
        addMoreQuery = qp.more;
      }
    }

    // Ask about request body for POST/PUT/PATCH
    let bodyProps = [];
    if (["POST", "PUT", "PATCH"].includes(ep.method)) {
      const hasBody = await inquirer.prompt([
        {
          type: "confirm",
          name: "addBody",
          message: "Add request body properties?",
          default: true,
        },
      ]);

      if (hasBody.addBody) {
        let addMoreBody = true;
        while (addMoreBody) {
          const bp = await inquirer.prompt([
            {
              type: "input",
              name: "name",
              message: "  Body property name:",
            },
            {
              type: "list",
              name: "type",
              message: "  Type:",
              choices: ["string", "integer", "boolean", "number", "array", "object"],
            },
            {
              type: "confirm",
              name: "required",
              message: "  Required?",
              default: true,
            },
            {
              type: "confirm",
              name: "more",
              message: "  Add another body property?",
              default: false,
            },
          ]);
          bodyProps.push({ name: bp.name, type: bp.type, required: bp.required });
          addMoreBody = bp.more;
        }
      }
    }

    endpoints.push({ ...ep, pathParamNames, queryParams, bodyProps });

    const cont = await inquirer.prompt([
      {
        type: "confirm",
        name: "addMore",
        message: "Add another endpoint?",
        default: true,
      },
    ]);
    addMore = cont.addMore;
  }

  // --- Step 3: Generate the OpenAPI spec ---
  const spec = buildSpec(basics, endpoints);
  const specPath = path.join(targetDir, "openapi.json");
  await fs.ensureDir(targetDir);
  await fs.writeFile(specPath, JSON.stringify(spec, null, 2) + "\n", "utf8");
  console.log(chalk.green(`\n✓ OpenAPI spec written to ${specPath}`));

  // --- Step 4: Generate .mcpsmithrc ---
  const serverName = basics.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  const configPath = createConfig(targetDir, {
    spec: "./openapi.json",
    output: `./${serverName}-mcp-server`,
    auth: basics.authType,
    envVar,
    name: serverName,
    env: { API_BASE_URL: basics.baseUrl },
  });
  console.log(chalk.green(`✓ Config written to ${configPath}`));

  // --- Done ---
  console.log(chalk.bold.green(`\n✓ Project initialized!\n`));
  console.log(`  Endpoints: ${chalk.cyan(endpoints.length)}`);
  console.log(`  Spec:      ${chalk.dim(specPath)}`);
  console.log(`  Config:    ${chalk.dim(configPath)}`);
  console.log(
    chalk.dim(`
Next steps:
  1. Edit openapi.json to refine schemas if needed
  2. Run: mcp-smith install
     (reads config from .mcpsmithrc automatically)
`)
  );
}

/**
 * Builds an OpenAPI 3.0 spec object from wizard answers.
 */
function buildSpec(basics, endpoints) {
  const spec = {
    openapi: "3.0.3",
    info: {
      title: basics.title,
      version: basics.version,
    },
    servers: [{ url: basics.baseUrl }],
    paths: {},
  };

  // Add security scheme if auth is configured
  if (basics.authType) {
    spec.components = { securitySchemes: {} };
    spec.security = [];

    switch (basics.authType) {
      case "bearer":
        spec.components.securitySchemes.bearerAuth = {
          type: "http",
          scheme: "bearer",
        };
        spec.security.push({ bearerAuth: [] });
        break;
      case "apikey-header":
        spec.components.securitySchemes.apiKeyAuth = {
          type: "apiKey",
          in: "header",
          name: "X-API-Key",
        };
        spec.security.push({ apiKeyAuth: [] });
        break;
      case "apikey-query":
        spec.components.securitySchemes.apiKeyAuth = {
          type: "apiKey",
          in: "query",
          name: "api_key",
        };
        spec.security.push({ apiKeyAuth: [] });
        break;
      case "basic":
        spec.components.securitySchemes.basicAuth = {
          type: "http",
          scheme: "basic",
        };
        spec.security.push({ basicAuth: [] });
        break;
    }
  }

  for (const ep of endpoints) {
    if (!spec.paths[ep.path]) spec.paths[ep.path] = {};

    const method = ep.method.toLowerCase();
    const operation = {};

    if (ep.operationId) operation.operationId = ep.operationId;
    if (ep.summary) operation.summary = ep.summary;

    // Path params
    const parameters = [];
    for (const paramName of ep.pathParamNames) {
      parameters.push({
        name: paramName,
        in: "path",
        required: true,
        schema: { type: "string" },
      });
    }

    // Query params
    for (const qp of ep.queryParams) {
      parameters.push({
        name: qp.name,
        in: "query",
        required: qp.required,
        schema: { type: qp.type },
      });
    }

    if (parameters.length > 0) operation.parameters = parameters;

    // Request body
    if (ep.bodyProps.length > 0) {
      const properties = {};
      const required = [];
      for (const bp of ep.bodyProps) {
        properties[bp.name] = { type: bp.type };
        if (bp.required) required.push(bp.name);
      }
      operation.requestBody = {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties,
              ...(required.length > 0 ? { required } : {}),
            },
          },
        },
      };
    }

    // Responses
    const successCode = method === "post" ? "201" : method === "delete" ? "204" : "200";
    operation.responses = {
      [successCode]: {
        description: method === "delete" ? "Deleted" : "Success",
        ...(method !== "delete"
          ? {
              content: {
                "application/json": {
                  schema: { type: "object" },
                },
              },
            }
          : {}),
      },
    };

    spec.paths[ep.path][method] = operation;
  }

  return spec;
}
