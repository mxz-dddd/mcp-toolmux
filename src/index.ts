#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ToolCache } from "./cache.js";
import { loadConfig } from "./config.js";
import { registerMetaTools } from "./metaTools.js";
import { UpstreamManager } from "./upstream.js";

async function main(): Promise<void> {
  const config = await loadConfig();
  const cache = new ToolCache(config.cache);
  const upstream = new UpstreamManager(config);
  await upstream.connectAll();

  const server = new McpServer({
    name: "mcp-toolmux",
    version: "0.1.0"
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

main().catch((error) => {
  console.error("mcp-toolmux failed to start:", error);
  process.exit(1);
});
