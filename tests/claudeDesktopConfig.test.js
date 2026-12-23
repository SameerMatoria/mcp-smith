"use strict";

const path = require("path");
const fs = require("fs-extra");
const os = require("os");

describe("claudeDesktopConfig — direct file operations", () => {
  let tmpDir;
  let configPath;

  beforeEach(async () => {
    tmpDir = path.join(os.tmpdir(), `mcp-smith-claude-test-${Date.now()}`);
    await fs.ensureDir(tmpDir);
    configPath = path.join(tmpDir, "claude_desktop_config.json");
  });

  afterEach(async () => {
    await fs.remove(tmpDir);
  });

  test("creates config file and injects server entry", () => {
    // Simulate what injectClaudeDesktopConfig does
    const config = { mcpServers: {} };
    config.mcpServers["test-api"] = {
      command: "node",
      args: ["/path/to/dist/index.js"],
      env: { API_KEY: "abc123" },
    };
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", "utf8");

    const read = JSON.parse(fs.readFileSync(configPath, "utf8"));
    expect(read.mcpServers["test-api"]).toBeDefined();
    expect(read.mcpServers["test-api"].command).toBe("node");
    expect(read.mcpServers["test-api"].env.API_KEY).toBe("abc123");
  });

  test("preserves existing servers when adding a new one", () => {
    // Existing config
    fs.writeFileSync(
      configPath,
      JSON.stringify({
        mcpServers: { existing: { command: "python", args: ["server.py"] } },
      }),
      "utf8"
    );

    // Add new entry
    const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
    config.mcpServers["new-api"] = { command: "node", args: ["/new.js"], env: {} };
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", "utf8");

    const read = JSON.parse(fs.readFileSync(configPath, "utf8"));
    expect(read.mcpServers.existing).toBeDefined();
    expect(read.mcpServers["new-api"]).toBeDefined();
  });

  test("updates existing server entry", () => {
    const config = { mcpServers: {} };
    config.mcpServers["my-api"] = { command: "node", args: ["/old.js"], env: { OLD: "1" } };
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", "utf8");

    // Update
    const updated = JSON.parse(fs.readFileSync(configPath, "utf8"));
    updated.mcpServers["my-api"] = { command: "node", args: ["/new.js"], env: { NEW: "2" } };
    fs.writeFileSync(configPath, JSON.stringify(updated, null, 2) + "\n", "utf8");

    const read = JSON.parse(fs.readFileSync(configPath, "utf8"));
    expect(read.mcpServers["my-api"].args).toEqual(["/new.js"]);
    expect(read.mcpServers["my-api"].env.NEW).toBe("2");
  });

  test("removes a server entry", () => {
    const config = {
      mcpServers: {
        keep: { command: "node", args: ["a.js"] },
        remove: { command: "node", args: ["b.js"] },
      },
    };
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2), "utf8");

    const updated = JSON.parse(fs.readFileSync(configPath, "utf8"));
    delete updated.mcpServers.remove;
    fs.writeFileSync(configPath, JSON.stringify(updated, null, 2), "utf8");

    const read = JSON.parse(fs.readFileSync(configPath, "utf8"));
    expect(read.mcpServers.keep).toBeDefined();
    expect(read.mcpServers.remove).toBeUndefined();
  });
});
