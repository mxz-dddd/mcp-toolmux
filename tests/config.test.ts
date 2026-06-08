import { describe, expect, it } from "vitest";
import { validateConfigObject } from "../src/config.js";

function validConfig() {
  return {
    mode: "standard",
    servers: {
      fake: {
        command: "node",
        args: ["dist/examples/fake-mcp-server.js"],
        env: { TEST_ENV: "1" }
      }
    },
    maxConcurrency: 5,
    cache: {
      enabled: true,
      ttlSeconds: 300,
      maxEntries: 256
    },
    schemaCompression: {
      enabled: true,
      descriptionMaxLength: 180,
      includeInputSchema: false,
      includeRequired: true
    }
  };
}

describe("config validation", () => {
  it("passes valid config", () => {
    const result = validateConfigObject(validConfig());

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("fails when servers are missing", () => {
    const result = validateConfigObject({ mode: "standard" });

    expect(result.ok).toBe(false);
    expect(result.errors.join("\n")).toContain("servers");
  });

  it("fails invalid mode", () => {
    const result = validateConfigObject({ ...validConfig(), mode: "debug" });

    expect(result.ok).toBe(false);
    expect(result.errors.join("\n")).toContain("mode");
  });

  it("fails when args is not an array", () => {
    const config = validConfig();
    (config.servers.fake as unknown as Record<string, unknown>).args = "bad";

    const result = validateConfigObject(config);

    expect(result.ok).toBe(false);
    expect(result.errors.join("\n")).toContain("args must be an array");
  });

  it("fails when env is not an object", () => {
    const config = validConfig();
    (config.servers.fake as unknown as Record<string, unknown>).env = "bad";

    const result = validateConfigObject(config);

    expect(result.ok).toBe(false);
    expect(result.errors.join("\n")).toContain("env must be an object");
  });

  it("warns on unknown top-level fields", () => {
    const result = validateConfigObject({ ...validConfig(), extra: true });

    expect(result.ok).toBe(true);
    expect(result.warnings).toContain("unknown top-level field: extra");
  });

  it("applies defaults", () => {
    const result = validateConfigObject({
      servers: {
        fake: {
          command: "node"
        }
      }
    });

    expect(result.ok).toBe(true);
    expect(result.config).toMatchObject({
      mode: "standard",
      maxConcurrency: 5,
      cache: {
        enabled: true,
        ttlSeconds: 300,
        maxEntries: 256
      },
      schemaCompression: {
        enabled: true,
        descriptionMaxLength: 180,
        includeInputSchema: false,
        includeRequired: true
      }
    });
  });
});
