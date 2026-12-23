"use strict";

/**
 * Registry of popular API templates with pre-configured spec URLs and auth.
 * Each template provides everything needed for `mcp-smith install --template <name>`.
 */

const TEMPLATES = {
  petstore: {
    name: "Petstore",
    serverName: "petstore",
    description: "Swagger Petstore — classic demo API",
    specUrl: "https://petstore3.swagger.io/api/v3/openapi.json",
    authType: null,
    envVar: "API_KEY",
    envPlaceholder: "special-key",
    tags: ["OpenAPI", "Demo"],
  },

  jsonplaceholder: {
    name: "JSONPlaceholder",
    serverName: "jsonplaceholder",
    description: "Free fake REST API for testing (posts, comments, users, todos)",
    specUrl: "https://raw.githubusercontent.com/typicode/jsonplaceholder/master/public/openapi.json",
    authType: null,
    envVar: "API_KEY",
    envPlaceholder: "",
    tags: ["REST", "Testing", "Free"],
  },

  github: {
    name: "GitHub REST API",
    serverName: "github",
    description: "GitHub REST API v3 — repos, issues, PRs, users, and more",
    specUrl: "https://raw.githubusercontent.com/github/rest-api-description/main/descriptions-next/api.github.com/api.github.com.json",
    authType: "bearer",
    envVar: "GITHUB_TOKEN",
    envPlaceholder: "ghp_xxxxxxxxxxxx",
    tags: ["Git", "DevTools"],
    notes: "Generate a personal access token at https://github.com/settings/tokens",
  },

  notion: {
    name: "Notion API",
    serverName: "notion",
    description: "Notion API — databases, pages, blocks, users",
    specUrl: "https://raw.githubusercontent.com/DefinitelyNotSimon13/notion-openapi-spec/main/openapi.json",
    authType: "bearer",
    envVar: "NOTION_TOKEN",
    envPlaceholder: "ntn_xxxxxxxxxxxx",
    tags: ["Productivity", "Databases"],
    notes: "Create an integration at https://www.notion.so/my-integrations",
  },

  openweather: {
    name: "OpenWeatherMap",
    serverName: "openweather",
    description: "Current weather, forecasts, and historical data",
    specUrl: "https://raw.githubusercontent.com/APIs-guru/openapi-directory/main/APIs/openweathermap.org/2.5/openapi.yaml",
    authType: "apikey-query",
    envVar: "OPENWEATHER_API_KEY",
    envPlaceholder: "<your-api-key>",
    tags: ["Weather", "Free Tier"],
    notes: "Get a free API key at https://openweathermap.org/api",
  },

  stripe: {
    name: "Stripe API",
    serverName: "stripe",
    description: "Stripe payments API — charges, customers, subscriptions",
    specUrl: "https://raw.githubusercontent.com/stripe/openapi/master/openapi/spec3.json",
    authType: "bearer",
    envVar: "STRIPE_SECRET_KEY",
    envPlaceholder: "sk_test_xxxxxxxxxxxx",
    tags: ["Payments", "Finance"],
    notes: "Use test mode keys from https://dashboard.stripe.com/test/apikeys",
  },

  gitlab: {
    name: "GitLab API",
    serverName: "gitlab",
    description: "GitLab REST API v4 — projects, merge requests, pipelines",
    specUrl: "https://gitlab.com/gitlab-org/gitlab/-/raw/master/doc/api/openapi/openapi.yaml",
    authType: "apikey-header",
    envVar: "GITLAB_TOKEN",
    envPlaceholder: "glpat-xxxxxxxxxxxx",
    tags: ["Git", "DevTools", "CI/CD"],
    notes: "Generate a personal access token at https://gitlab.com/-/user_settings/personal_access_tokens",
  },

  hackernews: {
    name: "Hacker News API",
    serverName: "hackernews",
    description: "Hacker News Firebase API — stories, comments, users",
    specUrl: "https://raw.githubusercontent.com/HackerNews/API/master/openapi.yaml",
    authType: null,
    envVar: "API_KEY",
    envPlaceholder: "",
    tags: ["News", "Free", "No Auth"],
  },
};

/**
 * Get a template by name (case-insensitive).
 * @param {string} name
 * @returns {object|null}
 */
function getTemplate(name) {
  const key = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  // Try exact match first
  if (TEMPLATES[key]) return TEMPLATES[key];
  // Try fuzzy match
  for (const [k, v] of Object.entries(TEMPLATES)) {
    if (k.startsWith(key) || v.name.toLowerCase().includes(name.toLowerCase())) {
      return v;
    }
  }
  return null;
}

/**
 * List all available template names.
 * @returns {string[]}
 */
function listTemplateNames() {
  return Object.keys(TEMPLATES);
}

/**
 * Get all templates with full details.
 * @returns {object}
 */
function getAllTemplates() {
  return TEMPLATES;
}

module.exports = { getTemplate, listTemplateNames, getAllTemplates, TEMPLATES };
