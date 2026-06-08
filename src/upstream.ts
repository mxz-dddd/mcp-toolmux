import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import {
  buildToolRegistry,
  findTool,
  listToolSummaries,
  searchToolSummaries,
  type ToolSearchParams
} from "./registry.js";
import type { CompressedToolSummary, CompressionOptions } from "./schemaCompression.js";
import type { ToolMuxConfig, ToolTarget } from "./types.js";

type UpstreamConnection = {
  client: Client;
  transport: StdioClientTransport;
};

export class UpstreamManager {
  readonly toolsByServer = new Map<string, Tool[]>();
  readonly toolMap = new Map<string, ToolTarget>();
  readonly unqualifiedToolMap = new Map<string, ToolTarget | null>();
  private readonly connections = new Map<string, UpstreamConnection>();

  constructor(private readonly config: ToolMuxConfig) {}

  async connectAll(): Promise<void> {
    for (const [name, serverConfig] of Object.entries(this.config.servers)) {
      const transport = new StdioClientTransport({
        command: serverConfig.command,
        args: serverConfig.args ?? [],
        env: serverConfig.env
      });
      const client = new Client({
        name: `mcp-toolmux-${name}`,
        version: "0.1.0"
      });

      await client.connect(transport);
      const toolsResponse = await client.listTools();
      this.connections.set(name, { client, transport });
      this.toolsByServer.set(name, toolsResponse.tools);
    }

    this.rebuildIndex();
  }

  resolveTool(server: string | undefined, tool: string): ToolTarget {
    if (!tool || typeof tool !== "string") {
      throw new Error("tool is required");
    }

    if (server) {
      if (!this.config.servers[server]) {
        throw new Error(`Unknown server: ${server}`);
      }
      if (!findTool(this.toolsByServer, server, tool)) {
        throw new Error(`Unknown tool on ${server}: ${tool}`);
      }
      return { server, tool };
    }

    const qualified = this.toolMap.get(tool);
    if (qualified) {
      return qualified;
    }

    const unqualified = this.unqualifiedToolMap.get(tool);
    if (unqualified === null) {
      throw new Error(`Ambiguous tool name "${tool}". Pass server or use server__tool.`);
    }
    if (!unqualified) {
      throw new Error(`Unknown tool: ${tool}`);
    }
    return unqualified;
  }

  async callTool(target: ToolTarget, args: Record<string, unknown>, timeoutMs: number): Promise<unknown> {
    const connection = this.connections.get(target.server);
    if (!connection) {
      throw new Error(`Server is not connected: ${target.server}`);
    }

    return withTimeout(
      connection.client.callTool({
        name: target.tool,
        arguments: args
      }),
      timeoutMs,
      `Tool call timed out after ${timeoutMs}ms: ${target.server}__${target.tool}`
    );
  }

  listToolSummaries(options: CompressionOptions = this.config.schemaCompression): CompressedToolSummary[] {
    return listToolSummaries(this.toolsByServer, options);
  }

  searchTools(params: ToolSearchParams): CompressedToolSummary[] {
    return searchToolSummaries(this.toolsByServer, params, this.config.schemaCompression);
  }

  async close(): Promise<void> {
    await Promise.allSettled(
      [...this.connections.values()].map((connection) => connection.client.close())
    );
  }

  private rebuildIndex(): void {
    const registry = buildToolRegistry(this.toolsByServer);
    this.toolMap.clear();
    this.unqualifiedToolMap.clear();

    for (const [name, target] of registry.toolMap) {
      this.toolMap.set(name, target);
    }
    for (const [name, target] of registry.unqualifiedToolMap) {
      this.unqualifiedToolMap.set(name, target);
    }
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timeout: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error(message)), timeoutMs);
      })
    ]);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
  }
}
