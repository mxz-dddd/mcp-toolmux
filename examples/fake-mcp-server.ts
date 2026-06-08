#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const server = new McpServer({
  name: "fake-mcp-server",
  version: "0.1.0"
});

server.registerTool(
  "echo",
  {
    title: "Echo",
    description: "Return the provided text.",
    inputSchema: {
      text: z.string()
    }
  },
  async ({ text }) => ({
    content: [{ type: "text", text }],
    structuredContent: { text }
  })
);

server.registerTool(
  "search_fake",
  {
    title: "Search Fake",
    description: "Return fake search results. This read-style tool is cacheable by ToolMux.",
    inputSchema: {
      query: z.string()
    }
  },
  async ({ query }) => {
    const output = {
      items: [
        {
          id: "fake-1",
          title: `Result for ${query}`,
          score: 1
        }
      ]
    };
    return {
      content: [{ type: "text", text: JSON.stringify(output) }],
      structuredContent: output
    };
  }
);

server.registerTool(
  "create_fake",
  {
    title: "Create Fake",
    description: "Pretend to create a record. This write-style tool should not be cached.",
    inputSchema: {
      name: z.string()
    }
  },
  async ({ name }) => {
    const output = { created: true, name };
    return {
      content: [{ type: "text", text: JSON.stringify(output) }],
      structuredContent: output
    };
  }
);

server.registerTool(
  "broken_tool",
  {
    title: "Broken Tool",
    description: "Always throws, for partial failure testing.",
    inputSchema: {}
  },
  async () => {
    throw new Error("broken_tool failed intentionally");
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
