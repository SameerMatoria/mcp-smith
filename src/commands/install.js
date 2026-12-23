"use strict";

const path = require("path");
const fs = require("fs-extra");
const chalk = require("chalk");
const { execFileSync } = require("child_process");
const { parseSpec } = require("../specParser");
const { generateTools } = require("../toolGenerator");
const { emitAll } = require("../codeEmitter");
const { buildPackage } = require("../packageBuilder");
const { getTemplate } = require("../templateRegistry");
const { loadConfig } = require("../configLoader");
const { injectClaudeDesktopConfig } = require("../claudeDesktopConfig");

/**
 * Registers the `install` command on the commander program.
 * One command: spec → generate → npm install → build → add to Claude Desktop.
 */
module.exports = function registerInstall(program) {
  program
    .command("install")
    .description(
      "Generate, build, and install an MCP server into Claude Desktop — all in one step"
    )
    .option("--spec <source>", "URL or local file path to the OpenAPI spec")
    .option("--template <name>", "Use a popular API template (e.g. github, stripe, notion)")
    .option("--output <dir>", "Output directory (default: ~/.mcp-smith/servers/<name>)")
    .option("--auth <type>", "Auth type override: bearer | basic | apikey-header | apikey-query")
    .option("--env-var <name>", "Environment variable name for auth credential")
    .option("--env <key=value>", "Set environment variable for the server (repeatable)", collect, [])
    .option("--name <serverName>", "Custom server name for Claude Desktop config")
    .option("--include-tags <tags>", "Only include these OpenAPI tags (comma-separated)")
    .option("--exclude-methods <methods>", "Skip these HTTP methods (comma-separated)")
    .option("--skip-claude-config", "Skip adding to Claude Desktop config")
    .option("--yes", "Skip all confirmation prompts")
    .action(async (options) => {
      try {
        await runInstall(options);
      } catch (err) {
        console.error(chalk.red(`\nError: ${err.message}`));
        if (process.env.DEBUG) console.error(err.stack);
        process.exit(1);
      }
    });
};

function collect(val, arr) {
  arr.push(val);
  return arr;
}

async function runInstall(options) {
  // --- Resolve spec source (--spec or --template) ---
  let specSource = options.spec;
  let templateConfig = null;

  if (options.template) {
    templateConfig = getTemplate(options.template);
    if (!templateConfig) {
      const { listTemplateNames } = require("../templateRegistry");
      console.error(
        chalk.red(`Unknown template: "${options.template}"`)
      );
      console.log(
        chalk.dim(`Available templates: ${listTemplateNames().join(", ")}`)
      );
      process.exit(1);
    }
    specSource = templateConfig.specUrl;
    console.log(
      chalk.cyan(`\nUsing template: ${chalk.bold(templateConfig.name)}`)
    );
    console.log(chalk.dim(`  ${templateConfig.description}`));
  }

  if (!specSource) {
    // Try loading from config file
    const config = loadConfig();
    if (config && config.spec) {
      specSource = config.spec;
    } else {
      console.error(
        chalk.red("No spec provided. Use --spec <url/path> or --template <name>")
      );
      process.exit(1);
    }
  }

  // --- Step 1: Parse spec ---
  console.log(chalk.cyan(`\n[1/6] Loading spec from: ${specSource}`));
  const parsedSpec = await parseSpec(specSource);
  console.log(
    chalk.green(`      ✓ "${parsedSpec.title}" (${parsedSpec.specVersion})`)
  );

  // --- Resolve server name ---
  const rawName =
    options.name ||
    (templateConfig && templateConfig.serverName) ||
    slugify(parsedSpec.title);
  const serverName = sanitizeServerName(rawName);

  // --- Resolve output directory ---
  const defaultBase = path.join(
    process.env.HOME || process.env.USERPROFILE || ".",
    ".mcp-smith",
    "servers"
  );
  const outputDir = options.output
    ? path.resolve(options.output)
    : path.join(defaultBase, serverName);

  // Prevent writing to sensitive system directories
  validateOutputDir(outputDir);

  // --- Resolve auth ---
  // If user didn't set --env-var explicitly, but provided --env with a non-standard key
  // (e.g. --env HABITER_API_KEY=xxx), auto-detect it as the auth env var name.
  let envVar = options.envVar || (templateConfig && templateConfig.envVar) || null;
  if (!envVar && options.env && options.env.length > 0) {
    // Find the first --env key that isn't API_BASE_URL (likely the auth credential)
    for (const pair of options.env) {
      const eq = pair.indexOf("=");
      if (eq > 0) {
        const key = pair.slice(0, eq);
        if (key !== "API_BASE_URL") {
          envVar = key;
          break;
        }
      }
    }
  }
  envVar = envVar || "API_KEY";

  const authType =
    options.auth ||
    (templateConfig && templateConfig.authType) ||
    null;

  // --- Parse filters ---
  const includeTags = options.includeTags
    ? options.includeTags.split(",").map((t) => t.trim())
    : null;
  const excludeMethods = options.excludeMethods
    ? options.excludeMethods.split(",").map((m) => m.trim().toUpperCase())
    : null;

  // --- Step 2: Generate tool definitions ---
  console.log(chalk.cyan("[2/6] Generating tool definitions..."));
  const tools = generateTools(parsedSpec, { includeTags, excludeMethods });
  if (tools.length === 0) {
    console.log(chalk.yellow("\nNo tools generated — check your filters or spec."));
    process.exit(0);
  }
  console.log(
    chalk.green(`      ✓ ${tools.length} tool${tools.length !== 1 ? "s" : ""}`)
  );

  // --- Step 3: Emit TypeScript source ---
  console.log(chalk.cyan("[3/6] Emitting TypeScript source..."));
  await fs.ensureDir(outputDir);
  await emitAll({
    tools,
    parsedSpec,
    outputDir,
    authOptions: { envVar, authType },
  });
  await buildPackage({ outputDir, parsedSpec, tools });
  console.log(chalk.green(`      ✓ Source written to ${outputDir}`));

  // --- Step 4: npm install ---
  console.log(chalk.cyan("[4/6] Installing dependencies..."));
  try {
    execFileSync("npm", ["install"], {
      cwd: outputDir,
      stdio: "pipe",
      timeout: 120000,
      shell: true,
    });
    console.log(chalk.green("      ✓ npm install complete"));
  } catch (err) {
    console.error(chalk.red(`      ✗ npm install failed: ${err.message}`));
    process.exit(1);
  }

  // --- Step 5: Build (tsc) ---
  console.log(chalk.cyan("[5/6] Building TypeScript..."));
  try {
    // Use the local typescript binary directly to avoid npx resolving the wrong "tsc" package
    const tscBin = path.join(outputDir, "node_modules", ".bin", "tsc");
    execFileSync(tscBin, [], { cwd: outputDir, stdio: "pipe", timeout: 120000, shell: true });
    console.log(chalk.green("      ✓ tsc build complete"));
  } catch (err) {
    const stderr = err.stderr ? err.stderr.toString().trim() : err.message;
    console.error(chalk.red(`      ✗ tsc failed:\n${stderr}`));
    process.exit(1);
  }

  // --- Step 6: Inject into Claude Desktop config ---
  if (!options.skipClaudeConfig) {
    console.log(chalk.cyan("[6/6] Adding to Claude Desktop config..."));

    // Build env vars map — if spec has no servers/baseUrl, derive from the spec source URL
    let resolvedBaseUrl = parsedSpec.baseUrl || "";
    if (!resolvedBaseUrl && specSource.startsWith("http")) {
      try {
        const specUrl = new URL(specSource);
        resolvedBaseUrl = `${specUrl.protocol}//${specUrl.host}`;
      } catch {
        // ignore — leave empty
      }
    }
    const envVars = { API_BASE_URL: resolvedBaseUrl };

    // Parse --env key=value pairs (validate names to prevent injection)
    const VALID_ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
    const DANGEROUS_ENV_NAMES = new Set(["PATH", "NODE_OPTIONS", "LD_PRELOAD", "LD_LIBRARY_PATH", "DYLD_INSERT_LIBRARIES"]);
    let authCredentialProvided = false;
    for (const pair of options.env || []) {
      const eq = pair.indexOf("=");
      if (eq > 0) {
        const key = pair.slice(0, eq);
        const value = pair.slice(eq + 1);
        if (!VALID_ENV_NAME.test(key)) {
          console.error(chalk.red(`Invalid environment variable name: "${key}"`));
          process.exit(1);
        }
        if (DANGEROUS_ENV_NAMES.has(key)) {
          console.error(chalk.red(`Refusing to set dangerous environment variable: "${key}"`));
          process.exit(1);
        }
        envVars[key] = value;
        // If user provides the auth env var via --env, mark it as provided
        if (key === envVar) {
          authCredentialProvided = true;
        }
      }
    }

    // Only add a placeholder for the auth env var if user didn't provide it via --env
    if (!authCredentialProvided) {
      envVars[envVar] = (templateConfig && templateConfig.envPlaceholder) || "<your-credential>";
    }

    const entryPoint = path.join(outputDir, "dist", "index.js");
    const result = injectClaudeDesktopConfig(serverName, entryPoint, envVars);

    if (result.success) {
      console.log(chalk.green(`      ✓ Added "${serverName}" to ${result.configPath}`));
    } else {
      console.log(
        chalk.yellow(`      ! Could not auto-configure: ${result.reason}`)
      );
      console.log(chalk.dim(`      Add manually to your claude_desktop_config.json`));
    }
  } else {
    console.log(chalk.dim("[6/6] Skipped Claude Desktop config (--skip-claude-config)"));
  }

  // --- Done ---
  console.log(chalk.bold.green(`\n✓ MCP server installed successfully!\n`));
  console.log(`  Server:  ${chalk.cyan(serverName)}`);
  console.log(`  Tools:   ${chalk.cyan(tools.length)}`);
  console.log(`  Output:  ${chalk.dim(outputDir)}`);
  console.log(`  Auth:    set ${chalk.yellow(envVar)}=<your-credential>`);

  if (!options.skipClaudeConfig) {
    console.log(
      chalk.dim(`\nRestart Claude Desktop to start using the "${serverName}" tools.`)
    );
  }
}

function slugify(str) {
  if (!str) return "mcp-server";
  return str
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function sanitizeServerName(name) {
  const sanitized = slugify(name);
  if (!sanitized || sanitized.length > 128) {
    throw new Error(`Invalid server name: "${name}" (must be 1-128 alphanumeric/hyphen characters)`);
  }
  return sanitized;
}

function validateOutputDir(outputDir) {
  const resolved = path.resolve(outputDir);
  // Block writing to system-critical directories
  const blockedPrefixes = process.platform === "win32"
    ? ["C:\\Windows", "C:\\Program Files", "C:\\Program Files (x86)"]
    : ["/usr", "/bin", "/sbin", "/etc", "/sys", "/proc", "/boot"];
  for (const blocked of blockedPrefixes) {
    if (resolved.toLowerCase().startsWith(blocked.toLowerCase())) {
      throw new Error(`Refusing to write to system directory: ${resolved}`);
    }
  }
}
