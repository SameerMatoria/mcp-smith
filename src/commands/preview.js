"use strict";

const chalk = require("chalk");
const Table = require("cli-table3");
const { parseSpec } = require("../specParser");
const { deriveToolName } = require("../namingEngine");

/**
 * Registers the `preview` command on the commander program.
 */
module.exports = function registerPreview(program) {
  program
    .command("preview")
    .description("Preview tools that would be generated from an OpenAPI spec (no files written)")
    .requiredOption("--spec <source>", "URL or local file path to the OpenAPI spec")
    .option("--include-tags <tags>", "Only show endpoints with these tags (comma-separated)")
    .option("--exclude-methods <methods>", "Skip these HTTP methods (comma-separated, e.g. DELETE,PATCH)")
    .action(async (options) => {
      try {
        await runPreview(options);
      } catch (err) {
        console.error(chalk.red(`\nError: ${err.message}`));
        process.exit(1);
      }
    });
};

async function runPreview(options) {
  const { spec, includeTags, excludeMethods } = options;

  console.log(chalk.cyan(`\nLoading spec from: ${spec}`));

  const parsed = await parseSpec(spec);

  console.log(
    chalk.green(`\n✓ Loaded "${parsed.title}" (${parsed.specVersion})\n`)
  );

  // Filter endpoints
  let endpoints = parsed.endpoints;

  if (includeTags) {
    const tags = includeTags.split(",").map((t) => t.trim().toLowerCase());
    endpoints = endpoints.filter((ep) =>
      ep.tags.some((t) => tags.includes(t.toLowerCase()))
    );
  }

  if (excludeMethods) {
    const methods = excludeMethods.split(",").map((m) => m.trim().toUpperCase());
    endpoints = endpoints.filter((ep) => !methods.includes(ep.method));
  }

  if (endpoints.length === 0) {
    console.log(chalk.yellow("No endpoints matched your filters."));
    return;
  }

  // Derive tool names (dedup across all endpoints)
  const usedNames = new Set();
  const rows = endpoints.map((ep) => {
    const toolName = deriveToolName(ep.operationId, ep.method, ep.path, usedNames);
    const paramCount = countParams(ep);
    const description = truncate(ep.summary || ep.description || "(no description)", 55);
    return { toolName, method: ep.method, path: ep.path, paramCount, description };
  });

  // Render table
  const table = new Table({
    head: [
      chalk.bold.white("Tool Name"),
      chalk.bold.white("Method"),
      chalk.bold.white("Path"),
      chalk.bold.white("Params"),
      chalk.bold.white("Description"),
    ],
    colWidths: [36, 9, 42, 8, 57],
    style: { head: [], border: ["grey"] },
    wordWrap: true,
  });

  for (const row of rows) {
    table.push([
      chalk.cyan(row.toolName),
      colorMethod(row.method),
      row.path,
      String(row.paramCount),
      chalk.dim(row.description),
    ]);
  }

  console.log(table.toString());

  // Summary
  console.log(
    chalk.green(`\n✓ ${rows.length} tool${rows.length !== 1 ? "s" : ""} would be generated\n`)
  );

  // Auth schemes summary
  const schemeNames = Object.keys(parsed.securitySchemes);
  if (schemeNames.length > 0) {
    console.log(chalk.dim(`  Auth schemes: ${schemeNames.join(", ")}`));
  } else {
    console.log(chalk.dim("  Auth schemes: none detected"));
  }

  console.log();
}

function countParams(ep) {
  let count = (ep.parameters || []).length;
  if (ep.requestBody) count += 1; // count request body as one logical param group
  return count;
}

function truncate(str, max) {
  if (!str) return "";
  return str.length > max ? str.slice(0, max - 1) + "…" : str;
}

function colorMethod(method) {
  const colors = {
    GET: chalk.green,
    POST: chalk.blue,
    PUT: chalk.yellow,
    PATCH: chalk.magenta,
    DELETE: chalk.red,
    HEAD: chalk.cyan,
    OPTIONS: chalk.dim,
    TRACE: chalk.dim,
  };
  const fn = colors[method] || chalk.white;
  return fn(method);
}
