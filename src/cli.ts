#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import { access, writeFile } from "node:fs/promises";
import { serve } from "./index.js";
import { loadConfig } from "./config.js";
import { runDoctor, type DoctorReport } from "./doctor.js";
import { UpstreamManager } from "./upstream.js";

const VERSION = "0.4.0";

export async function main(argv = process.argv.slice(2)): Promise<number> {
  const command = argv[0];

  if (!command || command === "--help" || command === "-h") {
    console.log(helpText());
    return 0;
  }
  if (command === "--version" || command === "-v") {
    console.log(VERSION);
    return 0;
  }

  try {
    switch (command) {
      case "serve":
        await runServe(argv.slice(1));
        return 0;
      case "doctor":
        return await runDoctorCommand(argv.slice(1));
      case "tools":
        await runToolsCommand(argv.slice(1));
        return 0;
      case "init":
        await runInitCommand(argv.slice(1));
        return 0;
      default:
        console.error(`Unknown command: ${command}`);
        console.error("Run mcp-toolmux --help for usage.");
        return 1;
    }
  } catch (error) {
    console.error(messageFrom(error));
    return 1;
  }
}

async function runServe(argv: string[]): Promise<void> {
  const configPath = getOption(argv, "--config");
  console.error(`mcp-toolmux starting stdio server${configPath ? ` with config ${configPath}` : ""}`);
  await serve(configPath);
}

async function runDoctorCommand(argv: string[]): Promise<number> {
  const configPath = getOption(argv, "--config") ?? "mcp-toolmux.config.json";
  const report = await runDoctor(configPath);
  printDoctorReport(report);
  return report.ok ? 0 : 1;
}

async function runToolsCommand(argv: string[]): Promise<void> {
  const configPath = getOption(argv, "--config");
  const config = await loadConfig(configPath);
  const upstream = new UpstreamManager(config);
  try {
    await upstream.connectAll();
    const tools = upstream.listToolSummaries({
      descriptionMaxLength: config.schemaCompression.descriptionMaxLength,
      includeInputSchema: config.schemaCompression.includeInputSchema,
      includeRequired: config.schemaCompression.includeRequired
    });
    console.log(JSON.stringify({
      mode: config.mode,
      servers: [...upstream.toolsByServer.entries()].map(([name, serverTools]) => ({
        name,
        toolCount: serverTools.length
      })),
      tools
    }, null, 2));
  } finally {
    await upstream.close();
  }
}

async function runInitCommand(argv: string[]): Promise<void> {
  const output = getOption(argv, "--output") ?? "mcp-toolmux.config.json";
  if (await exists(output)) {
    throw new Error(`Refusing to overwrite existing file: ${output}`);
  }
  await writeFile(output, `${JSON.stringify(defaultConfig(), null, 2)}\n`, { flag: "wx" });
  console.error(`Created ${output}`);
  console.error("Build the project before using the fake server: npm run build");
}

function printDoctorReport(report: DoctorReport): void {
  console.log(`ok: ${report.ok}`);
  console.log("checks:");
  for (const check of report.checks) {
    console.log(`  - ${check}`);
  }
  console.log("warnings:");
  for (const warning of report.warnings) {
    console.log(`  - ${warning}`);
  }
  console.log("errors:");
  for (const error of report.errors) {
    console.log(`  - ${error}`);
  }
}

function getOption(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  if (index === -1) {
    return undefined;
  }
  const value = argv[index + 1];
  if (!value || value.startsWith("--")) {
    throw new Error(`Missing value for ${name}`);
  }
  return value;
}

function defaultConfig() {
  return {
    mode: "standard",
    schemaCompression: {
      enabled: true,
      descriptionMaxLength: 180,
      includeInputSchema: false,
      includeRequired: true
    },
    servers: {
      fake: {
        command: "node",
        args: ["dist/examples/fake-mcp-server.js"]
      }
    },
    maxConcurrency: 5,
    cache: {
      enabled: true,
      ttlSeconds: 300,
      maxEntries: 256
    }
  };
}

function helpText(): string {
  return `mcp-toolmux ${VERSION}

Usage:
  mcp-toolmux serve --config path/to/config.json
  mcp-toolmux doctor --config path/to/config.json
  mcp-toolmux tools --config path/to/config.json
  mcp-toolmux init --output mcp-toolmux.config.json
  mcp-toolmux --help
  mcp-toolmux --version

Commands:
  serve    Start the stdio MCP proxy server. Logs go to stderr.
  doctor   Validate config and command availability without starting a long-running server.
  tools    Print compressed downstream tool summaries as JSON.
  init     Create a starter standard-mode config without overwriting existing files.
`;
}

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().then((code) => {
    process.exitCode = code;
  }).catch((error) => {
    console.error(messageFrom(error));
    process.exitCode = 1;
  });
}
