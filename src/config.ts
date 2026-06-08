import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { ToolMuxConfig } from "./types.js";

const serverConfigSchema = z.object({
  command: z.string().min(1),
  args: z.array(z.string()).optional(),
  env: z.record(z.string()).optional()
});

const configSchema = z.object({
  mode: z.enum(["standard", "meta-only"]).default("standard"),
  servers: z.record(serverConfigSchema).refine((servers) => Object.keys(servers).length > 0, {
    message: "At least one downstream MCP server must be configured"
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

export async function loadConfig(argv = process.argv.slice(2)): Promise<ToolMuxConfig> {
  const configPath = getConfigPath(argv);
  const raw = await readFile(configPath, "utf8");
  const parsed = JSON.parse(raw) as unknown;
  return configSchema.parse(parsed);
}
