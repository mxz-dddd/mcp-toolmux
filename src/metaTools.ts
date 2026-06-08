import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ToolCache } from "./cache.js";
import { handleBatch, handleCall, handleParallel, handlePipeline, handleStatus } from "./handlers.js";
import { asMcpResult } from "./results.js";
import type { ToolMuxConfig, UpstreamLike } from "./types.js";

export function registerMetaTools(
  server: McpServer,
  upstream: UpstreamLike,
  cache: ToolCache,
  config: Pick<ToolMuxConfig, "maxConcurrency">
): void {
  server.registerTool(
    "toolmux_status",
    {
      title: "ToolMux Status",
      description: "Inspect downstream MCP servers, registered tools, and cache stats.",
      inputSchema: {
        server: z.string().optional()
      }
    },
    async (input) => asMcpResult(await handleStatus(input, upstream, cache))
  );

  server.registerTool(
    "toolmux_call",
    {
      title: "ToolMux Call",
      description: "Call one downstream MCP tool through the ToolMux proxy.",
      inputSchema: {
        server: z.string().optional(),
        tool: z.string(),
        arguments: z.record(z.unknown()).optional(),
        timeoutMs: z.number().int().positive().optional()
      }
    },
    async (input) => asMcpResult(await handleCall(input, upstream, cache))
  );

  server.registerTool(
    "toolmux_parallel",
    {
      title: "ToolMux Parallel",
      description: "Call multiple downstream MCP tools concurrently with partial failure handling.",
      inputSchema: {
        calls: z.array(z.object({
          server: z.string().optional(),
          tool: z.string(),
          arguments: z.record(z.unknown()).optional(),
          timeoutMs: z.number().int().positive().optional()
        }))
      }
    },
    async (input) => asMcpResult(await handleParallel(input, upstream, cache, config.maxConcurrency))
  );

  server.registerTool(
    "toolmux_batch",
    {
      title: "ToolMux Batch",
      description: "Call one downstream MCP tool with multiple argument sets.",
      inputSchema: {
        server: z.string().optional(),
        tool: z.string(),
        items: z.array(z.object({
          arguments: z.record(z.unknown()).optional(),
          timeoutMs: z.number().int().positive().optional()
        }))
      }
    },
    async (input) => asMcpResult(await handleBatch(input, upstream, cache, config.maxConcurrency))
  );

  server.registerTool(
    "toolmux_pipeline",
    {
      title: "ToolMux Pipeline",
      description: "Run dependent downstream MCP tool calls serially with input mapping.",
      inputSchema: {
        steps: z.array(z.object({
          server: z.string().optional(),
          tool: z.string(),
          arguments: z.record(z.unknown()).optional(),
          inputMapping: z.record(z.string()).optional(),
          timeoutMs: z.number().int().positive().optional()
        }))
      }
    },
    async (input) => asMcpResult(await handlePipeline(input, upstream, cache))
  );
}
