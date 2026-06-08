import { describe, expect, it } from "vitest";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { ToolCache } from "../src/cache.js";
import { handleCall, handleParallel } from "../src/handlers.js";
import type { ToolTarget, UpstreamLike } from "../src/types.js";

function makeUpstream(): UpstreamLike & { calls: ToolTarget[] } {
  const toolsByServer = new Map<string, Tool[]>([
    [
      "fake",
      [
        { name: "echo", description: "Echo" } as Tool,
        { name: "search_fake", description: "Search" } as Tool,
        { name: "broken_tool", description: "Broken" } as Tool
      ]
    ]
  ]);
  const calls: ToolTarget[] = [];

  return {
    toolsByServer,
    calls,
    resolveTool(server, tool) {
      const selectedServer = server ?? "fake";
      const tools = toolsByServer.get(selectedServer);
      if (!tools) {
        throw new Error(`Unknown server: ${selectedServer}`);
      }
      const found = tools.find((candidate) => candidate.name === tool);
      if (!found) {
        throw new Error(`Unknown tool: ${tool}`);
      }
      return { server: selectedServer, tool };
    },
    async callTool(target, args) {
      calls.push(target);
      if (target.tool === "broken_tool") {
        throw new Error("broken_tool failed intentionally");
      }
      if (target.tool === "echo") {
        return { text: args.text };
      }
      if (target.tool === "search_fake") {
        return { items: [{ title: `Result for ${String(args.query)}` }] };
      }
      return {};
    }
  };
}

function makeCache(): ToolCache {
  return new ToolCache({ enabled: true, ttlSeconds: 300, maxEntries: 256 });
}

describe("handlers", () => {
  it("toolmux_call succeeds", async () => {
    const result = await handleCall(
      { tool: "echo", arguments: { text: "hello" } },
      makeUpstream(),
      makeCache()
    );

    expect(result).toMatchObject({
      ok: true,
      server: "fake",
      tool: "echo",
      cached: false,
      result: { text: "hello" }
    });
  });

  it("returns a structured error for unknown tools", async () => {
    const result = await handleCall(
      { tool: "missing_tool", arguments: {} },
      makeUpstream(),
      makeCache()
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("CALL_ERROR");
      expect(result.error.message).toContain("Unknown tool");
    }
  });

  it("toolmux_parallel reports partial failure", async () => {
    const result = await handleParallel(
      {
        calls: [
          { tool: "echo", arguments: { text: "a" } },
          { tool: "broken_tool", arguments: {} },
          { tool: "echo", arguments: { text: "c" } }
        ]
      },
      makeUpstream(),
      makeCache(),
      2
    );

    expect(result.status).toBe("partial");
    expect(result.succeeded).toBe(2);
    expect(result.failed).toBe(1);
    expect(result.failedIndexes).toEqual([1]);
  });

  it("toolmux_parallel keeps result order", async () => {
    const result = await handleParallel(
      {
        calls: [
          { tool: "echo", arguments: { text: "first" } },
          { tool: "echo", arguments: { text: "second" } }
        ]
      },
      makeUpstream(),
      makeCache(),
      2
    );

    expect(result.results.map((item) => (item.ok ? item.result : item.error))).toEqual([
      { text: "first" },
      { text: "second" }
    ]);
  });

  it("wraps invalid calls inside parallel results", async () => {
    const result = await handleParallel(
      {
        calls: [
          { tool: "echo", arguments: { text: "ok" } },
          { arguments: {} }
        ]
      },
      makeUpstream(),
      makeCache(),
      2
    );

    expect(result.status).toBe("partial");
    expect(result.failedIndexes).toEqual([1]);
    expect(result.results[1].ok).toBe(false);
  });

  it("returns cached results for cache hits", async () => {
    const upstream = makeUpstream();
    const cache = makeCache();

    const first = await handleCall(
      { tool: "search_fake", arguments: { query: "mcp" } },
      upstream,
      cache
    );
    const second = await handleCall(
      { tool: "search_fake", arguments: { query: "mcp" } },
      upstream,
      cache
    );

    expect(first.ok).toBe(true);
    expect(second).toMatchObject({
      ok: true,
      cached: true,
      result: { items: [{ title: "Result for mcp" }] }
    });
    expect(upstream.calls).toHaveLength(1);
  });
});
