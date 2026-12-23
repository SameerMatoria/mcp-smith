"use strict";

const { resolveAuth, summarizeSchemes, detectAuthType } = require("../src/authResolver");

describe("resolveAuth", () => {
  test("detects bearer auth", () => {
    const schemes = { bearerAuth: { type: "http", scheme: "bearer" } };
    const result = resolveAuth(schemes);
    expect(result.authType).toBe("bearer");
    expect(result.isBearerAuth).toBe(true);
    expect(result.hasAuth).toBe(true);
  });

  test("detects apikey-header", () => {
    const schemes = { apiKey: { type: "apiKey", in: "header", name: "X-API-Key" } };
    const result = resolveAuth(schemes);
    expect(result.authType).toBe("apikey-header");
    expect(result.isApiKeyHeader).toBe(true);
    expect(result.apiKeyHeaderName).toBe("X-API-Key");
  });

  test("detects apikey-query", () => {
    const schemes = { apiKey: { type: "apiKey", in: "query", name: "token" } };
    const result = resolveAuth(schemes);
    expect(result.authType).toBe("apikey-query");
    expect(result.isApiKeyQuery).toBe(true);
    expect(result.apiKeyQueryName).toBe("token");
  });

  test("detects apikey-cookie", () => {
    const schemes = { sessionAuth: { type: "apiKey", in: "cookie", name: "session_id" } };
    const result = resolveAuth(schemes);
    expect(result.authType).toBe("apikey-cookie");
    expect(result.isApiKeyCookie).toBe(true);
    expect(result.apiKeyCookieName).toBe("session_id");
  });

  test("detects basic auth", () => {
    const schemes = { basicAuth: { type: "http", scheme: "basic" } };
    const result = resolveAuth(schemes);
    expect(result.authType).toBe("basic");
    expect(result.isBasicAuth).toBe(true);
  });

  test("detects oauth2", () => {
    const schemes = { oauth: { type: "oauth2", flows: { clientCredentials: {} } } };
    const result = resolveAuth(schemes);
    expect(result.authType).toBe("oauth2");
    expect(result.isOAuth2).toBe(true);
  });

  test("returns none when no schemes", () => {
    const result = resolveAuth({});
    expect(result.authType).toBe("none");
    expect(result.hasAuth).toBe(false);
  });

  test("respects CLI override", () => {
    const schemes = { bearerAuth: { type: "http", scheme: "bearer" } };
    const result = resolveAuth(schemes, { authType: "basic" });
    expect(result.authType).toBe("basic");
  });

  test("respects custom envVar", () => {
    const result = resolveAuth({}, { envVar: "MY_TOKEN" });
    expect(result.envVar).toBe("MY_TOKEN");
  });
});

describe("detectAuthType priority", () => {
  test("bearer wins over apikey", () => {
    const entries = [
      ["apiKey", { type: "apiKey", in: "header", name: "X-Key" }],
      ["bearer", { type: "http", scheme: "bearer" }],
    ];
    const result = detectAuthType(entries);
    expect(result.type).toBe("bearer");
  });

  test("apikey-cookie comes before basic", () => {
    const entries = [
      ["basic", { type: "http", scheme: "basic" }],
      ["cookie", { type: "apiKey", in: "cookie", name: "sid" }],
    ];
    const result = detectAuthType(entries);
    expect(result.type).toBe("apikey-cookie");
  });
});

describe("summarizeSchemes", () => {
  test("recognizes cookie auth type", () => {
    const schemes = { sid: { type: "apiKey", in: "cookie", name: "sid" } };
    const result = summarizeSchemes(schemes);
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("apikey-cookie");
  });

  test("returns empty for no schemes", () => {
    expect(summarizeSchemes({})).toEqual([]);
  });
});
