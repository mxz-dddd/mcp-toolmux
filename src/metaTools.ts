import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ToolCache } from "./cache.js";
import {
  handleBatch,
  handleCall,
  handleParallel,
  handlePipeline,
  handleSearchTools,
  handleStatus
} from "./handlers.js";
import { asMcpResult } from "./results.js";
import type { ToolMuxConfig, UpstreamLike } from "./types.js";

type MetaToolConfig = Pick<ToolMuxConfig, "maxConcurrency" | "mode" | "schemaCompression">;

export function registerMetaTools(
  server: McpServer,
  upstream: UpstreamLike,
  cache: ToolCache,
  config: MetaToolConfig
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
    "toolmux_search_tools",
    {
      title: "ToolMux Search Tools",
      description: "Search downstream MCP tools and return compressed tool summaries.",
      inputSchema: {
        query: z.string().optional(),
        server: z.string().optional(),
        limit: z.number().int().positive().max(100).optional(),
        descriptionMaxLength: z.number().int().positive().optional(),
        includeInputSchema: z.boolean().optional()
      }
    },
    async (input) => asMcpResult(await handleSearchTools(input, upstream, config.schemaCompression))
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

  if (config.mode === "standard") {
    registerDirectDownstreamTools(server, upstream, cache);
  }
}

function registerDirectDownstreamTools(
  server: McpServer,
  upstream: UpstreamLike,
  cache: ToolCache
): void {
  for (const [serverName, tools] of upstream.toolsByServer.entries()) {
    for (const tool of tools) {
      const qualifiedName = `${serverName}__${tool.name}`;
      server.registerTool(
        qualifiedName,
        {
          title: qualifiedName,
          description: tool.description,
          inputSchema: makeDirectToolInputSchema((tool as { inputSchema?: unknown }).inputSchema) as any
        },
        async (input: Record<string, unknown>) => asMcpResult(await handleCall({
          tool: qualifiedName,
          arguments: input ?? {}
        }, upstream, cache))
      );
    }
  }
}

function makeDirectToolInputSchema(inputSchema: unknown): z.ZodType<Record<string, unknown>> {
  if (!isRecord(inputSchema) || inputSchema.type !== "object" || !isRecord(inputSchema.properties)) {
    return z.record(z.unknown());
  }

  const required = new Set(
    Array.isArray(inputSchema.required)
      ? inputSchema.required.filter((item): item is string => typeof item === "string")
      : []
  );
  const shape: Record<string, z.ZodTypeAny> = {};

  for (const [key, propertySchema] of Object.entries(inputSchema.properties)) {
    const property = jsonSchemaPropertyToZod(propertySchema);
    shape[key] = required.has(key) ? property : property.optional();
  }

  return z.object(shape).passthrough();
}

function jsonSchemaPropertyToZod(propertySchema: unknown): z.ZodTypeAny {
  if (!isRecord(propertySchema)) {
    return z.unknown();
  }

  switch (propertySchema.type) {
    case "string":
      return z.string();
    case "number":
    case "integer":
      return z.number();
    case "boolean":
      return z.boolean();
    case "array":
      return z.array(z.unknown());
    case "object":
      return z.record(z.unknown());
    default:
      return z.unknown();
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
