import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { compressTool, type CompressedToolSummary, type CompressionOptions } from "./schemaCompression.js";
import type { ToolTarget } from "./types.js";

export type ToolRegistry = {
  toolsByServer: Map<string, Tool[]>;
  toolMap: Map<string, ToolTarget>;
  unqualifiedToolMap: Map<string, ToolTarget | null>;
};

export function buildToolRegistry(toolsByServer: Map<string, Tool[]>): ToolRegistry {
  const toolMap = new Map<string, ToolTarget>();
  const unqualifiedToolMap = new Map<string, ToolTarget | null>();

  for (const [server, tools] of toolsByServer) {
    for (const tool of tools) {
      const target = { server, tool: tool.name };
      toolMap.set(`${server}__${tool.name}`, target);

      if (!unqualifiedToolMap.has(tool.name)) {
        unqualifiedToolMap.set(tool.name, target);
      } else {
        unqualifiedToolMap.set(tool.name, null);
      }
    }
  }

  return {
    toolsByServer,
    toolMap,
    unqualifiedToolMap
  };
}

export function findTool(toolsByServer: Map<string, Tool[]>, server: string, tool: string): Tool | undefined {
  return toolsByServer.get(server)?.find((candidate) => candidate.name === tool);
}

export type ToolSearchParams = Partial<CompressionOptions> & {
  query?: string;
  server?: string;
  limit?: number;
};

export function listToolSummaries(
  toolsByServer: Map<string, Tool[]>,
  options: CompressionOptions
): CompressedToolSummary[] {
  return [...toolsByServer.entries()].flatMap(([server, tools]) => {
    return tools.map((tool) => compressTool(server, tool, options));
  });
}

export function searchToolSummaries(
  toolsByServer: Map<string, Tool[]>,
  params: ToolSearchParams,
  defaults: CompressionOptions
): CompressedToolSummary[] {
  if (params.server && !toolsByServer.has(params.server)) {
    throw new Error(`Unknown server: ${params.server}`);
  }

  const limit = Math.min(Math.max(params.limit ?? 20, 1), 100);
  const query = params.query?.trim().toLowerCase();
  const options: CompressionOptions = {
    descriptionMaxLength: params.descriptionMaxLength ?? defaults.descriptionMaxLength,
    includeInputSchema: params.includeInputSchema ?? defaults.includeInputSchema,
    includeRequired: params.includeRequired ?? defaults.includeRequired
  };

  const entries = [...toolsByServer.entries()]
    .filter(([server]) => !params.server || server === params.server)
    .flatMap(([server, tools]) => tools.map((tool) => ({ server, tool })));

  const matched = query
    ? entries.filter(({ server, tool }) => {
      const qualifiedName = `${server}__${tool.name}`;
      const description = tool.description ?? "";
      return [
        tool.name,
        qualifiedName,
        description,
        server
      ].some((value) => value.toLowerCase().includes(query));
    })
    : entries;

  return matched
    .slice(0, limit)
    .map(({ server, tool }) => compressTool(server, tool, options));
}
