"use strict";

const chalk = require("chalk");
const Table = require("cli-table3");
const { getAllTemplates } = require("../templateRegistry");

/**
 * Registers the `templates` command — lists all available API templates.
 */
module.exports = function registerTemplates(program) {
  program
    .command("templates")
    .description("List available API templates for quick MCP server generation")
    .action(() => {
      const templates = getAllTemplates();
      const entries = Object.entries(templates);

      console.log(chalk.bold(`\nAvailable Templates (${entries.length})\n`));

      const table = new Table({
        head: [
          chalk.cyan("Name"),
          chalk.cyan("API"),
          chalk.cyan("Auth"),
          chalk.cyan("Description"),
        ],
        colWidths: [16, 22, 16, 44],
        wordWrap: true,
      });

      for (const [key, t] of entries) {
        table.push([
          chalk.bold(key),
          t.name,
          t.authType || chalk.dim("none"),
          t.description,
        ]);
      }

      console.log(table.toString());

      console.log(chalk.dim(`
Usage:
  mcp-smith install --template <name>
  mcp-smith install --template github --env GITHUB_TOKEN=ghp_xxx
  mcp-smith preview --spec <template-spec-url>
`));
    });
};
