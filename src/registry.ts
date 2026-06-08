import type { Tool } from "@modelcontextprotocol/sdk/types.js";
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
