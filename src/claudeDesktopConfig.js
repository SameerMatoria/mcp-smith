"use strict";

const path = require("path");
const fs = require("fs-extra");
const os = require("os");

/**
 * Finds the Claude Desktop config file path based on the OS.
 * Windows: %APPDATA%\Claude\claude_desktop_config.json
 * macOS:   ~/Library/Application Support/Claude/claude_desktop_config.json
 * Linux:   ~/.config/Claude/claude_desktop_config.json
 */
function getClaudeConfigPath() {
  const platform = os.platform();

  if (platform === "win32") {
    // Check Windows Store (sandboxed) path first — this is where the
    // Microsoft Store version of Claude Desktop stores its config
    const localAppData = process.env.LOCALAPPDATA;
    if (localAppData) {
      const packagesDir = path.join(localAppData, "Packages");
      try {
        const entries = fs.readdirSync(packagesDir);
        const claudePkg = entries.find((e) => e.startsWith("Claude_"));
        if (claudePkg) {
          const storePath = path.join(
            packagesDir,
            claudePkg,
            "LocalCache",
            "Roaming",
            "Claude",
            "claude_desktop_config.json"
          );
          if (fs.existsSync(storePath) || fs.existsSync(path.dirname(storePath))) {
            return storePath;
          }
        }
      } catch {
        // Fall through to standard path
      }
    }

    // Standard (non-Store) install path
    const appData = process.env.APPDATA;
    if (!appData) return null;
    return path.join(appData, "Claude", "claude_desktop_config.json");
  }

  if (platform === "darwin") {
    return path.join(
      os.homedir(),
      "Library",
      "Application Support",
      "Claude",
      "claude_desktop_config.json"
    );
  }

  // Linux
  return path.join(
    process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"),
    "Claude",
    "claude_desktop_config.json"
  );
}

/**
 * Injects an MCP server entry into the Claude Desktop config file.
 * Creates the file if it doesn't exist.
 * Updates the entry if one with the same name already exists.
 *
 * @param {string} serverName - Key in mcpServers (e.g. "github", "bookstore-api")
 * @param {string} entryPoint - Absolute path to dist/index.js
 * @param {object} envVars - Environment variables to pass { API_BASE_URL: "...", API_KEY: "..." }
 * @returns {{ success: boolean, configPath: string, reason?: string }}
 */
function injectClaudeDesktopConfig(serverName, entryPoint, envVars = {}) {
  const configPath = getClaudeConfigPath();

  if (!configPath) {
    return { success: false, configPath: "", reason: "Could not determine config path" };
  }

  try {
    // Ensure the directory exists
    fs.ensureDirSync(path.dirname(configPath));

    // Load existing config or start fresh
    let config = {};
    if (fs.existsSync(configPath)) {
      try {
        const raw = fs.readFileSync(configPath, "utf8");
        config = JSON.parse(raw);
      } catch {
        // If file exists but is malformed, back it up and start fresh
        const backup = configPath + ".backup";
        fs.copyFileSync(configPath, backup);
        config = {};
      }
    }

    // Ensure mcpServers key exists
    if (!config.mcpServers) {
      config.mcpServers = {};
    }

    // Add/update the server entry
    config.mcpServers[serverName] = {
      command: "node",
      args: [entryPoint],
      env: envVars,
    };

    // Write back
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", "utf8");

    return { success: true, configPath };
  } catch (err) {
    return { success: false, configPath, reason: err.message };
  }
}

/**
 * Removes an MCP server entry from the Claude Desktop config.
 *
 * @param {string} serverName
 * @returns {{ success: boolean, configPath: string, reason?: string }}
 */
function removeClaudeDesktopConfig(serverName) {
  const configPath = getClaudeConfigPath();
  if (!configPath || !fs.existsSync(configPath)) {
    return { success: false, configPath: configPath || "", reason: "Config file not found" };
  }

  try {
    const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
    if (config.mcpServers && config.mcpServers[serverName]) {
      delete config.mcpServers[serverName];
      fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", "utf8");
      return { success: true, configPath };
    }
    return { success: false, configPath, reason: `Server "${serverName}" not found in config` };
  } catch (err) {
    return { success: false, configPath, reason: err.message };
  }
}

/**
 * Lists all MCP servers currently in the Claude Desktop config.
 * @returns {{ servers: object, configPath: string } | null}
 */
function listClaudeDesktopServers() {
  const configPath = getClaudeConfigPath();
  if (!configPath || !fs.existsSync(configPath)) return null;

  try {
    const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
    return { servers: config.mcpServers || {}, configPath };
  } catch {
    return null;
  }
}

module.exports = {
  getClaudeConfigPath,
  injectClaudeDesktopConfig,
  removeClaudeDesktopConfig,
  listClaudeDesktopServers,
};
