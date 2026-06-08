import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { ToolMuxConfig } from "./types.js";

export type ConfigValidationResult = {
  ok: boolean;
  errors: string[];
  warnings: string[];
  config?: ToolMuxConfig;
};

const TOP_LEVEL_FIELDS = new Set([
  "mode",
  "servers",
  "maxConcurrency",
  "cache",
  "schemaCompression"
]);
const SERVER_FIELDS = new Set(["command", "args", "env"]);

const serverConfigSchema = z.object({
  command: z.string().min(1, "server command must be a non-empty string"),
  args: z.array(z.string()).optional(),
  env: z.record(z.string()).optional()
});

const configSchema = z.object({
  mode: z.enum(["standard", "meta-only"]).default("standard"),
  servers: z.record(serverConfigSchema).refine((servers) => Object.keys(servers).length > 0, {
    message: "servers must include at least one downstream MCP server"
  }),
  maxConcurrency: z.number().int().positive().default(5),
  cache: z.object({
    enabled: z.boolean().default(true),
    ttlSeconds: z.number().int().positive().default(300),
    maxEntries: z.number().int().positive().default(256)
  }).default({
    enabled: true,
    ttlSeconds: 300,
    maxEntries: 256
  }),
  schemaCompression: z.object({
    enabled: z.boolean().default(true),
    descriptionMaxLength: z.number().int().positive().default(180),
    includeInputSchema: z.boolean().default(false),
    includeRequired: z.boolean().default(true)
  }).default({
    enabled: true,
    descriptionMaxLength: 180,
    includeInputSchema: false,
    includeRequired: true
  })
});

export function getConfigPath(argv = process.argv.slice(2)): string {
  const index = argv.indexOf("--config");
  if (index >= 0) {
    const value = argv[index + 1];
    if (!value) {
      throw new Error("Missing value after --config");
    }
    return path.resolve(value);
  }

  return path.resolve(process.cwd(), "mcp-toolmux.config.json");
}

export function validateConfigObject(raw: unknown): ConfigValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!isRecord(raw)) {
    return {
      ok: false,
      errors: ["config must be a JSON object"],
      warnings
    };
  }

  for (const key of Object.keys(raw)) {
    if (!TOP_LEVEL_FIELDS.has(key)) {
      warnings.push(`unknown top-level field: ${key}`);
    }
  }

  validateServers(raw.servers, errors, warnings);
  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) {
    errors.push(...formatZodErrors(parsed.error));
  }

  return {
    ok: errors.length === 0,
    errors: unique(errors),
    warnings: unique(warnings),
    config: parsed.success ? parsed.data : undefined
  };
}

export async function loadConfig(configPath?: string): Promise<ToolMuxConfig> {
  const resolvedPath = configPath ? path.resolve(configPath) : getConfigPath();
  let rawText: string;
  try {
    rawText = await readFile(resolvedPath, "utf8");
  } catch (error) {
    throw new Error(`Unable to read config file ${resolvedPath}: ${messageFrom(error)}`);
  }

  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch (error) {
    throw new Error(`Invalid JSON in config file ${resolvedPath}: ${messageFrom(error)}`);
  }

  const result = validateConfigObject(raw);
  if (!result.ok || !result.config) {
    throw new Error(`Invalid config ${resolvedPath}: ${result.errors.join("; ")}`);
  }

  return result.config;
}

function validateServers(rawServers: unknown, errors: string[], warnings: string[]): void {
  if (!isRecord(rawServers) || Object.keys(rawServers).length === 0) {
    errors.push("servers must be a non-empty object");
    return;
  }

  for (const [serverName, serverValue] of Object.entries(rawServers)) {
    if (!isRecord(serverValue)) {
      errors.push(`servers.${serverName} must be an object`);
      continue;
    }

    for (const key of Object.keys(serverValue)) {
      if (!SERVER_FIELDS.has(key)) {
        warnings.push(`unknown field on server "${serverName}": ${key}`);
      }
    }

    if (typeof serverValue.command !== "string" || serverValue.command.trim() === "") {
      errors.push(`servers.${serverName}.command must be a non-empty string`);
    }
    if ("args" in serverValue && !Array.isArray(serverValue.args)) {
      errors.push(`servers.${serverName}.args must be an array`);
    }
    if ("env" in serverValue && !isRecord(serverValue.env)) {
      errors.push(`servers.${serverName}.env must be an object`);
    }
  }
}

function formatZodErrors(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const field = issue.path.length > 0 ? issue.path.join(".") : "config";
    return `${field}: ${issue.message}`;
  });
}

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function unique(items: string[]): string[] {
  return [...new Set(items)];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
