import type { CacheConfig } from "./types.js";

const READ_PREFIXES = ["get", "list", "read", "search", "status"];
const WRITE_PREFIXES = ["create", "update", "delete", "write", "run", "send", "post"];

type CacheEntry = {
  value: unknown;
  expiresAt: number;
};

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }

  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entryValue]) => entryValue !== undefined)
    .sort(([left], [right]) => left.localeCompare(right));

  return `{${entries.map(([key, entryValue]) => `${JSON.stringify(key)}:${stableStringify(entryValue)}`).join(",")}}`;
}

export function isCacheableTool(tool: string): boolean {
  const normalized = tool.toLowerCase();
  if (WRITE_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return false;
  }
  return READ_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

export class ToolCache {
  private readonly entries = new Map<string, CacheEntry>();
  private hits = 0;
  private misses = 0;

  constructor(private readonly config: CacheConfig) {}

  get enabled(): boolean {
    return this.config.enabled;
  }

  key(server: string, tool: string, args: Record<string, unknown> = {}): string {
    return stableStringify({ server, tool, arguments: args });
  }

  get(server: string, tool: string, args: Record<string, unknown> = {}): unknown | undefined {
    if (!this.config.enabled || !isCacheableTool(tool)) {
      return undefined;
    }

    const key = this.key(server, tool, args);
    const entry = this.entries.get(key);
    if (!entry) {
      this.misses += 1;
      return undefined;
    }

    if (Date.now() >= entry.expiresAt) {
      this.entries.delete(key);
      this.misses += 1;
      return undefined;
    }

    this.hits += 1;
    return entry.value;
  }

  set(server: string, tool: string, args: Record<string, unknown>, value: unknown): void {
    if (!this.config.enabled || !isCacheableTool(tool)) {
      return;
    }

    const key = this.key(server, tool, args);
    this.entries.set(key, {
      value,
      expiresAt: Date.now() + this.config.ttlSeconds * 1000
    });
    this.trim();
  }

  stats() {
    const total = this.hits + this.misses;
    return {
      enabled: this.config.enabled,
      size: this.entries.size,
      maxEntries: this.config.maxEntries,
      ttlSeconds: this.config.ttlSeconds,
      hits: this.hits,
      misses: this.misses,
      hitRate: total === 0 ? 0 : this.hits / total
    };
  }

  private trim(): void {
    while (this.entries.size > this.config.maxEntries) {
      const oldestKey = this.entries.keys().next().value as string | undefined;
      if (!oldestKey) {
        return;
      }
      this.entries.delete(oldestKey);
    }
  }
}
