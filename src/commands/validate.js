"use strict";

const chalk = require("chalk");
const SwaggerParser = require("@apidevtools/swagger-parser");
const { parseSpec } = require("../specParser");
const { summarizeSchemes } = require("../authResolver");
const { schemaToZod } = require("../schemaTransformer");

/**
 * Registers the `validate` command on the commander program.
 */
module.exports = function registerValidate(program) {
  program
    .command("validate")
    .description("Validate an OpenAPI spec and report compatibility with mcp-smith")
    .requiredOption("--spec <source>", "URL or local file path to the OpenAPI spec")
    .action(async (options) => {
      try {
        const exitCode = await runValidate(options);
        process.exit(exitCode);
      } catch (err) {
        console.error(chalk.red(`\nError: ${err.message}`));
        process.exit(1);
      }
    });
};

async function runValidate(options) {
  const { spec } = options;
  const issues = [];
  const warnings = [];

  console.log(chalk.cyan(`\nValidating spec: ${spec}\n`));

  // --- Step 1: swagger-parser validation ---
  try {
    await SwaggerParser.validate(spec);
    console.log(chalk.green("  ✓ Spec is valid OpenAPI"));
  } catch (err) {
    issues.push(`Spec validation failed: ${err.message}`);
    console.log(chalk.red(`  ✗ Spec validation failed: ${err.message}`));
    // Try to continue even if strict validation fails
  }

  // --- Step 2: Parse with our parser ---
  let parsedSpec;
  try {
    parsedSpec = await parseSpec(spec);
    console.log(
      chalk.green(
        `  ✓ Parsed "${parsedSpec.title}" (${parsedSpec.specVersion})`
      )
    );
  } catch (err) {
    issues.push(`Failed to parse spec: ${err.message}`);
    console.log(chalk.red(`  ✗ Failed to parse: ${err.message}`));
    printSummary(0, [], issues, warnings);
    return 1;
  }

  const endpoints = parsedSpec.endpoints || [];

  // --- Step 3: Endpoint report ---
  console.log(chalk.cyan(`\n  Endpoints: ${endpoints.length}`));

  if (endpoints.length === 0) {
    warnings.push("No endpoints found in spec");
    console.log(chalk.yellow("  ⚠ No endpoints found"));
  }

  // --- Step 4: Missing operationId check ---
  const missingOpIds = endpoints.filter((ep) => !ep.operationId);
  if (missingOpIds.length > 0) {
    warnings.push(`${missingOpIds.length} endpoint(s) missing operationId`);
    console.log(
      chalk.yellow(
        `  ⚠ ${missingOpIds.length} endpoint(s) missing operationId — names will be derived from method+path`
      )
    );
    for (const ep of missingOpIds.slice(0, 5)) {
      console.log(chalk.dim(`      ${ep.method} ${ep.path}`));
    }
    if (missingOpIds.length > 5) {
      console.log(chalk.dim(`      ... and ${missingOpIds.length - 5} more`));
    }
  } else {
    console.log(chalk.green("  ✓ All endpoints have operationId"));
  }

  // --- Step 5: Auth schemes ---
  const schemeSummaries = summarizeSchemes(parsedSpec.securitySchemes);
  if (schemeSummaries.length > 0) {
    console.log(chalk.cyan(`\n  Auth schemes:`));
    for (const s of schemeSummaries) {
      const supported = s.type !== "unknown";
      const icon = supported ? chalk.green("✓") : chalk.yellow("⚠");
      console.log(`    ${icon} ${s.name}: ${s.type}`);
      if (s.type === "oauth2") {
        warnings.push(`OAuth2 scheme "${s.name}" detected — only bearer token fallback will be generated`);
        console.log(chalk.dim("        (OAuth2 flows not fully supported — bearer token fallback will be used)"));
      }
      if (!supported) {
        warnings.push(`Unknown auth scheme type for "${s.name}"`);
      }
    }
  } else {
    console.log(chalk.dim("\n  Auth schemes: none detected"));
  }

  // --- Step 6: Schema compatibility check ---
  const unsupported = checkSchemaCompatibility(endpoints);
  if (unsupported.length > 0) {
    console.log(chalk.cyan(`\n  Schema compatibility:`));
    for (const u of unsupported) {
      warnings.push(`Unsupported schema: ${u}`);
      console.log(chalk.yellow(`    ⚠ ${u}`));
    }
  } else {
    console.log(chalk.green("\n  ✓ All schemas compatible"));
  }

  // --- Step 7: Method breakdown ---
  const methodCounts = {};
  for (const ep of endpoints) {
    methodCounts[ep.method] = (methodCounts[ep.method] || 0) + 1;
  }
  console.log(chalk.cyan("\n  Methods:"));
  for (const [method, count] of Object.entries(methodCounts).sort()) {
    console.log(`    ${method}: ${count}`);
  }

  // --- Summary ---
  printSummary(endpoints.length, schemeSummaries, issues, warnings);

  return issues.length > 0 ? 1 : 0;
}

function checkSchemaCompatibility(endpoints) {
  const unsupported = new Set();

  for (const ep of endpoints) {
    // Check parameters
    for (const param of ep.parameters || []) {
      const schema = param.schema || {};
      checkSchemaNode(schema, `${ep.method} ${ep.path} param "${param.name}"`, unsupported);
    }

    // Check request body
    if (ep.requestBody && ep.requestBody.schema) {
      checkSchemaNode(
        ep.requestBody.schema,
        `${ep.method} ${ep.path} requestBody`,
        unsupported
      );
    }
  }

  return Array.from(unsupported);
}

function checkSchemaNode(schema, context, unsupported) {
  if (!schema || typeof schema !== "object") return;

  const type = schema.type;

  // Flag types we can't cleanly convert
  if (type === "file") {
    unsupported.add(`"file" type at ${context} — will use z.unknown()`);
  }

  // Check nested schemas
  if (schema.properties) {
    for (const [key, val] of Object.entries(schema.properties)) {
      checkSchemaNode(val, `${context}.${key}`, unsupported);
    }
  }
  if (schema.items) {
    checkSchemaNode(schema.items, `${context}[]`, unsupported);
  }
  if (schema.oneOf) {
    for (const variant of schema.oneOf) {
      checkSchemaNode(variant, `${context}(oneOf)`, unsupported);
    }
  }
  if (schema.anyOf) {
    for (const variant of schema.anyOf) {
      checkSchemaNode(variant, `${context}(anyOf)`, unsupported);
    }
  }
}

function printSummary(endpointCount, schemes, issues, warnings) {
  console.log(chalk.bold("\n─── Summary ───"));
  console.log(`  Endpoints:  ${endpointCount}`);
  console.log(`  Auth:       ${schemes.length > 0 ? schemes.map((s) => s.name).join(", ") : "none"}`);
  console.log(`  Issues:     ${issues.length === 0 ? chalk.green("0") : chalk.red(issues.length)}`);
  console.log(`  Warnings:   ${warnings.length === 0 ? chalk.green("0") : chalk.yellow(warnings.length)}`);

  if (issues.length === 0) {
    console.log(chalk.bold.green("\n✓ Spec is compatible with mcp-smith\n"));
  } else {
    console.log(chalk.bold.red("\n✗ Spec has issues that may prevent generation\n"));
  }
}
