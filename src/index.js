"use strict";

const { parseSpec } = require("./specParser");
const { deriveToolName, sanitizeToSnakeCase, deriveFromMethodAndPath } = require("./namingEngine");
const { buildZodSchema, schemaToZod } = require("./schemaTransformer");
const { generateTools } = require("./toolGenerator");
const { emitAll } = require("./codeEmitter");
const { buildPackage } = require("./packageBuilder");
const { resolveAuth, summarizeSchemes } = require("./authResolver");
const { loadConfig, createConfig } = require("./configLoader");
const { getTemplate, listTemplateNames, getAllTemplates } = require("./templateRegistry");
const {
  injectClaudeDesktopConfig,
  removeClaudeDesktopConfig,
  listClaudeDesktopServers,
} = require("./claudeDesktopConfig");

module.exports = {
  parseSpec,
  deriveToolName,
  sanitizeToSnakeCase,
  deriveFromMethodAndPath,
  buildZodSchema,
  schemaToZod,
  generateTools,
  emitAll,
  buildPackage,
  resolveAuth,
  summarizeSchemes,
  loadConfig,
  createConfig,
  getTemplate,
  listTemplateNames,
  getAllTemplates,
  injectClaudeDesktopConfig,
  removeClaudeDesktopConfig,
  listClaudeDesktopServers,
};
