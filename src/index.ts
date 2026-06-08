#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ToolCache } from "./cache.js";
import { getConfigPath, loadConfig } from "./config.js";
import { registerMetaTools } from "./metaTools.js";
import { UpstreamManager } from "./upstream.js";

export async function serve(configPath?: string): Promise<void> {
  const config = await loadConfig(configPath);
  const cache = new ToolCache(config.cache);
  const upstream = new UpstreamManager(config);
  await upstream.connectAll();

  const server = new McpServer({
    name: "mcp-toolmux",
    version: "0.4.0"
  });

  registerMetaTools(server, upstream, cache, config);

  const transport = new StdioServerTransport();
  await server.connect(transport);

  process.on("SIGINT", async () => {
    await upstream.close();
    process.exit(0);
  });
  process.on("SIGTERM", async () => {
    await upstream.close();
    process.exit(0);
  });
}

function isDirectRun(): boolean {
  return process.argv[1] === fileURLToPath(import.meta.url);
}

if (isDirectRun()) {
  serve(getConfigPath()).catch((error) => {
    console.error("mcp-toolmux failed to start:", error);
    process.exit(1);
  });
}
