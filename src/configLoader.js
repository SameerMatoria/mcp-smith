"use strict";

const path = require("path");
const fs = require("fs-extra");

/**
 * Loads mcp-smith config from the current directory or parents.
 * Looks for: .mcpsmithrc, .mcpsmithrc.json, mcp-smith.config.json
 *
 * Config shape:
 * {
 *   spec: "./openapi.json",
 *   output: "./my-mcp-server",
 *   auth: "bearer",
 *   envVar: "API_TOKEN",
 *   name: "my-api",
 *   includeTags: ["Users", "Tasks"],
 *   excludeMethods: ["DELETE"],
 *   env: { API_BASE_URL: "https://api.example.com" }
 * }
 *
 * @param {string} [startDir] - Directory to start searching from (default: cwd)
 * @returns {object|null} parsed config or null
 */
function loadConfig(startDir) {
  const configNames = [".mcpsmithrc", ".mcpsmithrc.json", "mcp-smith.config.json"];
  let dir = startDir || process.cwd();

  // Walk up the directory tree
  for (let i = 0; i < 10; i++) {
    for (const name of configNames) {
      const filePath = path.join(dir, name);
      if (fs.existsSync(filePath)) {
        try {
          const raw = fs.readFileSync(filePath, "utf8");
          const config = JSON.parse(raw);
          config._configPath = filePath;
          return config;
        } catch (err) {
          console.warn(`[mcp-smith] Warning: could not parse ${filePath} — ${err.message}`);
          return null;
        }
      }
    }

    const parent = path.dirname(dir);
    if (parent === dir) break; // reached root
    dir = parent;
  }

  return null;
}

/**
 * Creates a default .mcpsmithrc file in the given directory.
 */
function createConfig(dir, options = {}) {
  const config = {
    spec: options.spec || "./openapi.json",
    output: options.output || "./mcp-server",
    auth: options.auth || null,
    envVar: options.envVar || "API_KEY",
    name: options.name || null,
    env: options.env || {},
  };

  const filePath = path.join(dir, ".mcpsmithrc");
  fs.writeFileSync(filePath, JSON.stringify(config, null, 2) + "\n", "utf8");
  return filePath;
}

module.exports = { loadConfig, createConfig };
