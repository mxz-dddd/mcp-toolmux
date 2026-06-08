import { describe, expect, it, vi } from "vitest";
import { isCacheableTool, stableStringify, ToolCache } from "../src/cache.js";

describe("ToolCache", () => {
  it("creates the same key for arguments with different field order", () => {
    expect(stableStringify({ b: 2, a: 1 })).toBe(stableStringify({ a: 1, b: 2 }));

    const cache = new ToolCache({ enabled: true, ttlSeconds: 60, maxEntries: 10 });
    expect(cache.key("fake", "search_fake", { b: 2, a: 1 })).toBe(
      cache.key("fake", "search_fake", { a: 1, b: 2 })
    );
  });

  it("allows read-style tools to be cached", () => {
    expect(isCacheableTool("get_user")).toBe(true);
    expect(isCacheableTool("list_items")).toBe(true);
    expect(isCacheableTool("read_file")).toBe(true);
    expect(isCacheableTool("search_fake")).toBe(true);
    expect(isCacheableTool("status")).toBe(true);
  });

  it("does not cache write-style tools", () => {
    const cache = new ToolCache({ enabled: true, ttlSeconds: 60, maxEntries: 10 });
    cache.set("fake", "create_fake", { name: "Ada" }, { created: true });

    expect(isCacheableTool("create_fake")).toBe(false);
    expect(cache.get("fake", "create_fake", { name: "Ada" })).toBeUndefined();
    expect(cache.stats().size).toBe(0);
  });

  it("expires entries after TTL", () => {
    vi.useFakeTimers();
    try {
      const cache = new ToolCache({ enabled: true, ttlSeconds: 1, maxEntries: 10 });
      cache.set("fake", "search_fake", { query: "mcp" }, { items: [] });

      expect(cache.get("fake", "search_fake", { query: "mcp" })).toEqual({ items: [] });
      vi.advanceTimersByTime(1001);
      expect(cache.get("fake", "search_fake", { query: "mcp" })).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("tracks hit and miss stats", () => {
    const cache = new ToolCache({ enabled: true, ttlSeconds: 60, maxEntries: 10 });
    expect(cache.get("fake", "search_fake", { query: "mcp" })).toBeUndefined();

    cache.set("fake", "search_fake", { query: "mcp" }, { items: [] });
    expect(cache.get("fake", "search_fake", { query: "mcp" })).toEqual({ items: [] });

    expect(cache.stats()).toMatchObject({
      hits: 1,
      misses: 1,
      hitRate: 0.5
    });
  });
});
