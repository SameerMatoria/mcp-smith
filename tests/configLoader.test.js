"use strict";

const path = require("path");
const fs = require("fs-extra");
const os = require("os");
const { loadConfig, createConfig } = require("../src/configLoader");

describe("configLoader", () => {
  let tmpDir;

  beforeEach(async () => {
    tmpDir = path.join(os.tmpdir(), `mcp-smith-test-${Date.now()}`);
    await fs.ensureDir(tmpDir);
  });

  afterEach(async () => {
    await fs.remove(tmpDir);
  });

  test("loadConfig returns null when no config found", () => {
    const result = loadConfig(tmpDir);
    expect(result).toBeNull();
  });

  test("createConfig writes .mcpsmithrc and loadConfig reads it", () => {
    const configPath = createConfig(tmpDir, {
      spec: "./my-api.json",
      output: "./server",
      auth: "bearer",
      envVar: "MY_TOKEN",
    });

    expect(fs.existsSync(configPath)).toBe(true);

    const loaded = loadConfig(tmpDir);
    expect(loaded).not.toBeNull();
    expect(loaded.spec).toBe("./my-api.json");
    expect(loaded.auth).toBe("bearer");
    expect(loaded.envVar).toBe("MY_TOKEN");
  });

  test("loadConfig reads .mcpsmithrc.json", () => {
    fs.writeFileSync(
      path.join(tmpDir, ".mcpsmithrc.json"),
      JSON.stringify({ spec: "./alt.json", name: "alt-api" }),
      "utf8"
    );

    const loaded = loadConfig(tmpDir);
    expect(loaded.spec).toBe("./alt.json");
    expect(loaded.name).toBe("alt-api");
  });

  test("loadConfig reads mcp-smith.config.json", () => {
    fs.writeFileSync(
      path.join(tmpDir, "mcp-smith.config.json"),
      JSON.stringify({ spec: "./config.json" }),
      "utf8"
    );

    const loaded = loadConfig(tmpDir);
    expect(loaded.spec).toBe("./config.json");
  });
});
