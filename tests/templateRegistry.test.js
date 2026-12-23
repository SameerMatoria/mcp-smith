"use strict";

const { getTemplate, listTemplateNames, getAllTemplates } = require("../src/templateRegistry");

describe("templateRegistry", () => {
  test("listTemplateNames returns all template keys", () => {
    const names = listTemplateNames();
    expect(names).toContain("github");
    expect(names).toContain("stripe");
    expect(names).toContain("petstore");
    expect(names.length).toBeGreaterThanOrEqual(5);
  });

  test("getTemplate returns correct template by exact name", () => {
    const t = getTemplate("github");
    expect(t).toBeDefined();
    expect(t.name).toBe("GitHub REST API");
    expect(t.authType).toBe("bearer");
    expect(t.envVar).toBe("GITHUB_TOKEN");
    expect(t.specUrl).toContain("github");
  });

  test("getTemplate is case-insensitive", () => {
    const t = getTemplate("GitHub");
    expect(t).toBeDefined();
    expect(t.serverName).toBe("github");
  });

  test("getTemplate returns null for unknown template", () => {
    expect(getTemplate("nonexistent-api-xyz")).toBeNull();
  });

  test("getTemplate matches by partial name", () => {
    const t = getTemplate("pet");
    expect(t).toBeDefined();
    expect(t.serverName).toBe("petstore");
  });

  test("every template has required fields", () => {
    const all = getAllTemplates();
    for (const [key, t] of Object.entries(all)) {
      expect(t.name).toBeTruthy();
      expect(t.serverName).toBeTruthy();
      expect(t.description).toBeTruthy();
      expect(t.specUrl).toBeTruthy();
      expect(t.envVar).toBeTruthy();
    }
  });
});
