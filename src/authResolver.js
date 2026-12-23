"use strict";

/**
 * Analyzes security schemes from a parsed spec and resolves
 * the auth configuration for the generated client.
 *
 * Supports:
 *  - Bearer token: type: http, scheme: bearer
 *  - API Key in header: type: apiKey, in: header
 *  - API Key in query: type: apiKey, in: query
 *  - Basic auth: type: http, scheme: basic
 *  - API Key in cookie: type: apiKey, in: cookie
 *  - OAuth2: emits a placeholder comment (not fully supported)
 *  - No auth / unknown: generates a commented placeholder
 *
 * @param {object} securitySchemes - from parsedSpec.securitySchemes
 * @param {object} [overrides] - CLI overrides
 * @param {string} [overrides.authType] - force a specific auth type
 * @param {string} [overrides.envVar] - env variable name (default: "API_KEY")
 * @returns {AuthConfig}
 */
function resolveAuth(securitySchemes, overrides = {}) {
  const envVar = overrides.envVar || "API_KEY";
  const schemes = securitySchemes || {};
  const schemeEntries = Object.entries(schemes);

  // If CLI override is provided, use it directly
  if (overrides.authType) {
    const scheme = findSchemeForType(schemeEntries, overrides.authType) || {};
    return buildAuthConfig(overrides.authType, scheme, envVar, schemeEntries);
  }

  // Auto-detect from security schemes
  const detected = detectAuthType(schemeEntries);

  return buildAuthConfig(detected.type, detected.scheme, envVar, schemeEntries);
}

/**
 * Detects the primary auth type from security scheme entries.
 * Priority: bearer > apikey-header > apikey-query > apikey-cookie > basic > oauth2 > none
 */
function detectAuthType(schemeEntries) {
  for (const [_name, scheme] of schemeEntries) {
    if (!scheme) continue;

    // Bearer token
    if (scheme.type === "http" && scheme.scheme === "bearer") {
      return { type: "bearer", scheme };
    }
  }

  for (const [_name, scheme] of schemeEntries) {
    if (!scheme) continue;

    // API Key in header
    if (scheme.type === "apiKey" && scheme.in === "header") {
      return { type: "apikey-header", scheme };
    }
  }

  for (const [_name, scheme] of schemeEntries) {
    if (!scheme) continue;

    // API Key in query
    if (scheme.type === "apiKey" && scheme.in === "query") {
      return { type: "apikey-query", scheme };
    }
  }

  for (const [_name, scheme] of schemeEntries) {
    if (!scheme) continue;

    // API Key in cookie
    if (scheme.type === "apiKey" && scheme.in === "cookie") {
      return { type: "apikey-cookie", scheme };
    }
  }

  for (const [_name, scheme] of schemeEntries) {
    if (!scheme) continue;

    // Basic auth
    if (scheme.type === "http" && scheme.scheme === "basic") {
      return { type: "basic", scheme };
    }
  }

  for (const [_name, scheme] of schemeEntries) {
    if (!scheme) continue;

    // OAuth2 — detected but only partially supported
    if (scheme.type === "oauth2") {
      return { type: "oauth2", scheme };
    }
  }

  return { type: "none", scheme: {} };
}

/**
 * Finds the first scheme matching a given auth type string.
 */
function findSchemeForType(schemeEntries, authType) {
  const matchers = {
    bearer: (s) => s.type === "http" && s.scheme === "bearer",
    basic: (s) => s.type === "http" && s.scheme === "basic",
    "apikey-header": (s) => s.type === "apiKey" && s.in === "header",
    "apikey-query": (s) => s.type === "apiKey" && s.in === "query",
    "apikey-cookie": (s) => s.type === "apiKey" && s.in === "cookie",
    oauth2: (s) => s.type === "oauth2",
  };

  const matcher = matchers[authType];
  if (!matcher) return null;

  for (const [_name, scheme] of schemeEntries) {
    if (scheme && matcher(scheme)) return scheme;
  }
  return null;
}

/**
 * Builds the full auth config object from resolved type + scheme details.
 * When multiple auth schemes exist, also includes secondary schemes so the
 * generated client can support all of them.
 */
function buildAuthConfig(authType, scheme, envVar, allSchemeEntries) {
  const config = {
    authType,
    envVar,
    hasAuth: authType !== "none",
    isOAuth2: authType === "oauth2",
    isBearerAuth: authType === "bearer",
    isBasicAuth: authType === "basic",
    isApiKeyHeader: authType === "apikey-header",
    isApiKeyQuery: authType === "apikey-query",
    isApiKeyCookie: authType === "apikey-cookie",
    apiKeyHeaderName: scheme.name || "X-API-Key",
    apiKeyCookieName: scheme.name || "session",
    apiKeyQueryName: scheme.name || "api_key",
    description: describeAuth(authType, scheme, envVar),
    oauthFlows: scheme.flows || null,
    // Multi-auth: secondary schemes detected alongside the primary
    hasMultiAuth: false,
    secondaryApiKeyHeader: null,
    secondaryApiKeyHeaderName: null,
    secondaryBearer: false,
  };

  // Detect secondary auth schemes (e.g. API has both bearer + API key)
  if (allSchemeEntries && allSchemeEntries.length > 1) {
    for (const [_name, s] of allSchemeEntries) {
      if (!s) continue;
      // If primary is bearer, check for a secondary API key header
      if (authType === "bearer" && s.type === "apiKey" && s.in === "header") {
        config.hasMultiAuth = true;
        config.secondaryApiKeyHeader = true;
        config.secondaryApiKeyHeaderName = s.name || "X-API-Key";
      }
      // If primary is apikey-header, check for a secondary bearer
      if (authType === "apikey-header" && s.type === "http" && s.scheme === "bearer") {
        config.hasMultiAuth = true;
        config.secondaryBearer = true;
      }
    }
  }

  return config;
}

/**
 * Produces a human-readable auth description string.
 */
function describeAuth(authType, scheme, envVar) {
  switch (authType) {
    case "bearer":
      return `Bearer token — set ${envVar}=<your-token>`;
    case "basic":
      return `Basic auth — set ${envVar}=username:password`;
    case "apikey-header":
      return `API key in header "${scheme.name || "X-API-Key"}" — set ${envVar}=<your-key>`;
    case "apikey-query":
      return `API key in query param "${scheme.name || "api_key"}" — set ${envVar}=<your-key>`;
    case "apikey-cookie":
      return `API key in cookie "${scheme.name || "session"}" — set ${envVar}=<your-cookie-value>`;
    case "oauth2":
      return `OAuth2 detected — manual configuration required (set ${envVar}=<your-token> as a bearer fallback)`;
    default:
      return "No auth configured";
  }
}

/**
 * Summarizes all detected auth schemes for display (used by validate/preview).
 */
function summarizeSchemes(securitySchemes) {
  const schemes = securitySchemes || {};
  const entries = Object.entries(schemes);

  if (entries.length === 0) return [];

  return entries.map(([name, scheme]) => {
    let type = "unknown";
    if (scheme.type === "http" && scheme.scheme === "bearer") type = "bearer";
    else if (scheme.type === "http" && scheme.scheme === "basic") type = "basic";
    else if (scheme.type === "apiKey" && scheme.in === "header") type = "apikey-header";
    else if (scheme.type === "apiKey" && scheme.in === "query") type = "apikey-query";
    else if (scheme.type === "apiKey" && scheme.in === "cookie") type = "apikey-cookie";
    else if (scheme.type === "oauth2") type = "oauth2";

    return { name, type, scheme };
  });
}

module.exports = { resolveAuth, summarizeSchemes, detectAuthType };
