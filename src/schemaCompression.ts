import type { Tool } from "@modelcontextprotocol/sdk/types.js";

export type CompressionOptions = {
  descriptionMaxLength: number;
  includeInputSchema: boolean;
  includeRequired: boolean;
};

export type CompressedToolSummary = {
  name: string;
  server: string;
  qualifiedName: string;
  description?: string;
  required?: string[];
  inputProperties?: string[];
  inputSchema?: unknown;
};

export function compressTool(
  server: string,
  tool: Tool,
  options: CompressionOptions
): CompressedToolSummary {
  const inputSchema = getInputSchema(tool);
  const summary: CompressedToolSummary = {
    name: tool.name,
    server,
    qualifiedName: `${server}__${tool.name}`
  };

  if (tool.description) {
    summary.description = truncateDescription(tool.description, options.descriptionMaxLength);
  }

  const objectSchema = isRecord(inputSchema) && inputSchema.type === "object" ? inputSchema : undefined;
  if (objectSchema && isRecord(objectSchema.properties)) {
    summary.inputProperties = Object.keys(objectSchema.properties);
  }

  if (options.includeRequired && objectSchema && Array.isArray(objectSchema.required)) {
    summary.required = objectSchema.required.filter((item): item is string => typeof item === "string");
  }

  if (options.includeInputSchema) {
    summary.inputSchema = inputSchema;
  }

  return summary;
}

function truncateDescription(description: string, maxLength: number): string {
  if (description.length <= maxLength) {
    return description;
  }
  return `${description.slice(0, Math.max(0, maxLength))}...`;
}

function getInputSchema(tool: Tool): unknown {
  return (tool as { inputSchema?: unknown }).inputSchema;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
