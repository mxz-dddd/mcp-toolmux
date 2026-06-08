import { describe, expect, it } from "vitest";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { ToolCache } from "../src/cache.js";
import { handleBatch, handleCall, handleParallel, handlePipeline } from "../src/handlers.js";
import type { ToolTarget, UpstreamLike } from "../src/types.js";

type RecordedCall = {
  target: ToolTarget;
  args: Record<string, unknown>;
};

function makeUpstream(): UpstreamLike & { calls: RecordedCall[] } {
  const toolsByServer = new Map<string, Tool[]>([
    [
      "fake",
      [
        { name: "echo", description: "Echo" } as Tool,
        { name: "search_fake", description: "Search" } as Tool,
        { name: "broken_tool", description: "Broken" } as Tool,
        { name: "make_value", description: "Make value" } as Tool,
        { name: "double_value", description: "Double value" } as Tool,
        { name: "format_value", description: "Format value" } as Tool
      ]
    ]
  ]);
  const calls: RecordedCall[] = [];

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
      calls.push({ target, args });
      if (target.tool === "broken_tool") {
        throw new Error("broken_tool failed intentionally");
      }
      if (target.tool === "echo") {
        return { text: args.text };
      }
      if (target.tool === "search_fake") {
        return { items: [{ title: `Result for ${String(args.query)}` }] };
      }
      if (target.tool === "make_value") {
        return { value: args.value };
      }
      if (target.tool === "double_value") {
        return { doubled: Number(args.value) * 2 };
      }
      if (target.tool === "format_value") {
        return { text: `${String(args.prefix)}${String(args.value)}` };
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

  it("toolmux_batch succeeds for all items", async () => {
    const result = await handleBatch(
      {
        tool: "echo",
        items: [
          { arguments: { text: "a" } },
          { arguments: { text: "b" } }
        ]
      },
      makeUpstream(),
      makeCache(),
      2
    );

    expect(result).toMatchObject({
      status: "completed",
      succeeded: 2,
      failed: 0,
      failedIndexes: []
    });
    expect(result.results.map((item) => (item.ok ? item.result : item.error))).toEqual([
      { text: "a" },
      { text: "b" }
    ]);
    expect(result.totalDurationMs).toEqual(expect.any(Number));
  });

  it("toolmux_batch reports partial failure", async () => {
    const result = await handleBatch(
      {
        tool: "broken_tool",
        items: [
          { arguments: {} },
          { arguments: {} }
        ]
      },
      makeUpstream(),
      makeCache(),
      2
    );

    expect(result.status).toBe("partial");
    expect(result.succeeded).toBe(0);
    expect(result.failed).toBe(2);
    expect(result.failedIndexes).toEqual([0, 1]);
  });

  it("toolmux_batch keeps result order", async () => {
    const result = await handleBatch(
      {
        tool: "echo",
        items: [
          { arguments: { text: "first" } },
          { arguments: { text: "second" } },
          { arguments: { text: "third" } }
        ]
      },
      makeUpstream(),
      makeCache(),
      3
    );

    expect(result.results.map((item) => (item.ok ? item.result : item.error))).toEqual([
      { text: "first" },
      { text: "second" },
      { text: "third" }
    ]);
  });

  it("toolmux_batch can hit cache for read tools", async () => {
    const upstream = makeUpstream();
    const cache = makeCache();
    const result = await handleBatch(
      {
        tool: "search_fake",
        items: [
          { arguments: { query: "mcp" } },
          { arguments: { query: "mcp" } }
        ]
      },
      upstream,
      cache,
      1
    );

    expect(result.results[0]).toMatchObject({ ok: true, cached: false });
    expect(result.results[1]).toMatchObject({ ok: true, cached: true });
    expect(upstream.calls).toHaveLength(1);
  });

  it("toolmux_batch wraps invalid items as failures", async () => {
    const result = await handleBatch(
      {
        tool: "echo",
        items: [
          { arguments: { text: "ok" } },
          { timeoutMs: -1 }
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

  it("toolmux_pipeline succeeds through three dependent steps", async () => {
    const result = await handlePipeline(
      {
        steps: [
          { tool: "make_value", arguments: { value: 7 } },
          {
            tool: "double_value",
            inputMapping: { value: "$previous.result.value" }
          },
          {
            tool: "format_value",
            arguments: { prefix: "value=" },
            inputMapping: { value: "$previous.result.doubled" }
          }
        ]
      },
      makeUpstream(),
      makeCache()
    );

    expect(result.status).toBe("completed");
    expect(result.failedStep).toBeNull();
    expect(result.succeeded).toBe(3);
    expect(result.steps.map((step) => (step.ok ? step.result : step.error))).toEqual([
      { value: 7 },
      { doubled: 14 },
      { text: "value=14" }
    ]);
  });

  it("toolmux_pipeline supports $previous.result.xxx", async () => {
    const upstream = makeUpstream();
    const result = await handlePipeline(
      {
        steps: [
          { tool: "make_value", arguments: { value: 4 } },
          {
            tool: "double_value",
            inputMapping: { value: "$previous.result.value" }
          }
        ]
      },
      upstream,
      makeCache()
    );

    expect(result.status).toBe("completed");
    expect(upstream.calls[1].args).toEqual({ value: 4 });
  });

  it("toolmux_pipeline supports $steps.0.result.xxx", async () => {
    const upstream = makeUpstream();
    const result = await handlePipeline(
      {
        steps: [
          { tool: "make_value", arguments: { value: 5 } },
          {
            tool: "double_value",
            inputMapping: { value: "$steps.0.result.value" }
          },
          {
            tool: "format_value",
            arguments: { prefix: "first=" },
            inputMapping: { value: "$steps.0.result.value" }
          }
        ]
      },
      upstream,
      makeCache()
    );

    expect(result.status).toBe("completed");
    expect(upstream.calls[2].args).toEqual({ prefix: "first=", value: 5 });
  });

  it("toolmux_pipeline stops after a middle step fails", async () => {
    const upstream = makeUpstream();
    const result = await handlePipeline(
      {
        steps: [
          { tool: "make_value", arguments: { value: 3 } },
          { tool: "broken_tool", arguments: {} },
          { tool: "format_value", arguments: { prefix: "skip", value: 1 } }
        ]
      },
      upstream,
      makeCache()
    );

    expect(result.status).toBe("failed");
    expect(result.failedStep).toBe(1);
    expect(result.steps).toHaveLength(2);
    expect(upstream.calls.map((call) => call.target.tool)).toEqual(["make_value", "broken_tool"]);
  });

  it("toolmux_pipeline fails when inputMapping misses a field", async () => {
    const upstream = makeUpstream();
    const result = await handlePipeline(
      {
        steps: [
          { tool: "make_value", arguments: { value: 3 } },
          {
            tool: "double_value",
            inputMapping: { value: "$previous.result.missing" }
          },
          { tool: "format_value", arguments: { prefix: "skip", value: 1 } }
        ]
      },
      upstream,
      makeCache()
    );

    expect(result.status).toBe("failed");
    expect(result.failedStep).toBe(1);
    if (!result.error) {
      throw new Error("Expected pipeline failure to include an error");
    }
    expect(result.error.message).toContain("could not resolve field");
    expect(upstream.calls.map((call) => call.target.tool)).toEqual(["make_value"]);
  });

  it("toolmux_pipeline does not execute steps after a failed step", async () => {
    const upstream = makeUpstream();
    await handlePipeline(
      {
        steps: [
          { tool: "broken_tool", arguments: {} },
          { tool: "echo", arguments: { text: "should-not-run" } }
        ]
      },
      upstream,
      makeCache()
    );

    expect(upstream.calls.map((call) => call.target.tool)).toEqual(["broken_tool"]);
  });
});
