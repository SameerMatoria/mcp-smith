"use strict";

const path = require("path");
const { parseSpec } = require("../src/specParser");

const SIMPLE_FIXTURE = path.join(__dirname, "fixtures", "simple.openapi.json");
const PATH_PARAMS_FIXTURE = path.join(__dirname, "fixtures", "path-level-params.openapi.json");
const SERVERS_FIXTURE = path.join(__dirname, "fixtures", "with-servers.openapi.json");

describe("parseSpec", () => {
  test("parses a minimal OpenAPI 3.0 spec", async () => {
    const result = await parseSpec(SIMPLE_FIXTURE);

    expect(result).toHaveProperty("title");
    expect(result).toHaveProperty("endpoints");
    expect(result).toHaveProperty("securitySchemes");
    expect(result).toHaveProperty("baseUrl");
    expect(Array.isArray(result.endpoints)).toBe(true);
    expect(result.specVersion).toBe("3.x");
  });

  test("extracts endpoints with correct shape", async () => {
    const result = await parseSpec(SIMPLE_FIXTURE);

    expect(result.endpoints.length).toBeGreaterThan(0);

    const ep = result.endpoints[0];
    expect(ep).toHaveProperty("operationId");
    expect(ep).toHaveProperty("path");
    expect(ep).toHaveProperty("method");
    expect(ep).toHaveProperty("parameters");
    expect(ep).toHaveProperty("requestBody");
    expect(ep).toHaveProperty("responses");
    expect(Array.isArray(ep.parameters)).toBe(true);
  });

  test("throws a clear error for invalid source", async () => {
    await expect(parseSpec("./nonexistent.json")).rejects.toThrow("Failed to load spec");
  });

  test("extracts base URL from servers array", async () => {
    const result = await parseSpec(SERVERS_FIXTURE);
    expect(result.baseUrl).toBe("https://api.example.com/v1");
  });

  test("merges path-level parameters with operation-level", async () => {
    const result = await parseSpec(PATH_PARAMS_FIXTURE);
    const ep = result.endpoints.find((e) => e.operationId === "getOrgRepo");
    expect(ep).toBeDefined();
    // Should have both orgId (path-level) and repoId (operation-level)
    const paramNames = ep.parameters.map((p) => p.name);
    expect(paramNames).toContain("orgId");
    expect(paramNames).toContain("repoId");
  });

  test("operation-level params override path-level params with same name", async () => {
    const result = await parseSpec(PATH_PARAMS_FIXTURE);
    const ep = result.endpoints.find((e) => e.operationId === "getOrgRepo");
    // repoId is defined at both levels — operation should win
    const repoIdParams = ep.parameters.filter((p) => p.name === "repoId");
    expect(repoIdParams.length).toBe(1);
  });
});
