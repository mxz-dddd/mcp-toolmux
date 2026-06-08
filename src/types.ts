import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import type { CompressedToolSummary } from "./schemaCompression.js";

export type ServerConfig = {
  command: string;
  args?: string[];
  env?: Record<string, string>;
};

export type CacheConfig = {
  enabled: boolean;
  ttlSeconds: number;
  maxEntries: number;
};

export type ToolMuxMode = "standard" | "meta-only";

export type SchemaCompressionConfig = {
  enabled: boolean;
  descriptionMaxLength: number;
  includeInputSchema: boolean;
  includeRequired: boolean;
};

export type ToolMuxConfig = {
  mode: ToolMuxMode;
  servers: Record<string, ServerConfig>;
  maxConcurrency: number;
  cache: CacheConfig;
  schemaCompression: SchemaCompressionConfig;
};

export type ToolTarget = {
  server: string;
  tool: string;
};

export type ToolCallInput = {
  server?: string;
  tool: string;
  arguments?: Record<string, unknown>;
  timeoutMs?: number;
};

export type ParallelInput = {
  calls: ToolCallInput[];
};

export type ToolMuxError = {
  code: string;
  message: string;
  details?: unknown;
};

export type ToolMuxCallResult = {
  ok: true;
  server: string;
  tool: string;
  cached: boolean;
  result: unknown;
} | {
  ok: false;
  server?: string;
  tool?: string;
  cached?: false;
  error: ToolMuxError;
};

export type ToolMuxStatus = {
  servers: Array<{
    name: string;
    toolCount: number;
    tools: string[];
  }>;
  cache: {
    enabled: boolean;
    size: number;
    maxEntries: number;
    ttlSeconds: number;
    hits: number;
    misses: number;
    hitRate: number;
  };
};

export type UpstreamLike = {
  toolsByServer: Map<string, Tool[]>;
  resolveTool(server: string | undefined, tool: string): ToolTarget;
  callTool(target: ToolTarget, args: Record<string, unknown>, timeoutMs: number): Promise<unknown>;
  searchTools(params: {
    query?: string;
    server?: string;
    limit?: number;
    descriptionMaxLength?: number;
    includeInputSchema?: boolean;
    includeRequired?: boolean;
  }): CompressedToolSummary[];
};
