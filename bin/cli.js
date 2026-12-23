#!/usr/bin/env node
"use strict";

const { program } = require("commander");
const { version } = require("../package.json");

program
  .name("mcp-smith")
  .description("Auto-generate MCP servers from OpenAPI/Swagger specifications")
  .version(version);

// Load sub-commands
require("../src/commands/preview")(program);
require("../src/commands/generate")(program);
require("../src/commands/validate")(program);
require("../src/commands/install")(program);
require("../src/commands/templates")(program);
require("../src/commands/init")(program);

program.parse(process.argv);
