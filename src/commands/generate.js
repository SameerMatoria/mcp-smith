"use strict";

const path = require("path");
const fs = require("fs-extra");
const chalk = require("chalk");
const inquirer = require("inquirer");
const { parseSpec } = require("../specParser");
const { generateTools } = require("../toolGenerator");
const { emitAll } = require("../codeEmitter");
const { buildPackage } = require("../packageBuilder");

/**
 * Registers the `generate` command on the commander program.
 */
module.exports = function registerGenerate(program) {
  program
    .command("generate")
    .description("Generate a complete MCP server from an OpenAPI spec")
    .requiredOption("--spec <source>", "URL or local file path to the OpenAPI spec")
    .requiredOption("--output <dir>", "Output directory for the generated MCP server")
    .option("--auth <type>", "Auth type override: bearer | basic | apikey-header | apikey-query")
    .option("--env-var <name>", "Environment variable name for auth credential", "API_KEY")
    .option("--include-tags <tags>", "Only generate tools for these OpenAPI tags (comma-separated)")
    .option("--exclude-methods <methods>", "Skip these HTTP methods (comma-separated, e.g. DELETE,PATCH)")
    .option("--yes", "Skip overwrite confirmation prompt")
    .action(async (options) => {
      try {
        await runGenerate(options);
      } catch (err) {
        console.error(chalk.red(`\nError: ${err.message}`));
        if (process.env.DEBUG) console.error(err.stack);
        process.exit(1);
      }
    });
};

async function runGenerate(options) {
  const { spec, output, auth, envVar, yes } = options;
  const outputDir = path.resolve(output);

  // Parse filter options
  const includeTags = options.includeTags
    ? options.includeTags.split(",").map((t) => t.trim())
    : null;
  const excludeMethods = options.excludeMethods
    ? options.excludeMethods.split(",").map((m) => m.trim().toUpperCase())
    : null;

  // --- Step 1: Check for existing output dir ---
  const outputExists = await fs.pathExists(outputDir);
  if (outputExists && !yes) {
    const { confirm } = await inquirer.prompt([
      {
        type: "confirm",
        name: "confirm",
        message: `Output directory "${outputDir}" already exists. Overwrite?`,
        default: false,
      },
    ]);
    if (!confirm) {
      console.log(chalk.yellow("\nAborted."));
      process.exit(0);
    }
  }

  // --- Step 2: Parse spec ---
  console.log(chalk.cyan(`\n[1/4] Loading spec from: ${spec}`));
  const parsedSpec = await parseSpec(spec);
  console.log(
    chalk.green(
      `      ✓ "${parsedSpec.title}" (${parsedSpec.specVersion}) — spec loaded`
    )
  );

  // --- Step 3: Generate tool definitions ---
  console.log(chalk.cyan("\n[2/4] Generating tool definitions..."));
  const tools = generateTools(parsedSpec, {
    includeTags,
    excludeMethods,
  });

  if (tools.length === 0) {
    console.log(chalk.yellow("\nNo tools generated — check your filters or spec."));
    process.exit(0);
  }
  console.log(chalk.green(`      ✓ ${tools.length} tool${tools.length !== 1 ? "s" : ""} generated`));

  // --- Step 4: Emit TypeScript files ---
  console.log(chalk.cyan("\n[3/4] Emitting TypeScript source files..."));
  await emitAll({
    tools,
    parsedSpec,
    outputDir,
    authOptions: {
      envVar: envVar || "API_KEY",
      authType: auth || null,
    },
  });
  console.log(chalk.green(`      ✓ TypeScript files written`));

  // --- Step 5: Generate package files ---
  console.log(chalk.cyan("\n[4/4] Writing package.json, tsconfig.json, README.md..."));
  await buildPackage({ outputDir, parsedSpec, tools });
  console.log(chalk.green(`      ✓ Package files written`));

  // --- Done ---
  console.log(
    chalk.bold.green(`\n✓ MCP server generated successfully!\n`)
  );
  console.log(`  Output:  ${chalk.cyan(outputDir)}`);
  console.log(`  Tools:   ${chalk.cyan(tools.length)}`);
  if (envVar) {
    console.log(`  Auth:    set ${chalk.yellow(envVar)}=<your-credential>`);
  }

  console.log(chalk.dim(`
Next steps:
  cd ${output}
  npm install
  npm run build
  npm start
`));
}
