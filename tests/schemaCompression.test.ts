import { describe, expect, it } from "vitest";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { compressTool } from "../src/schemaCompression.js";

const inputSchema = {
  type: "object",
  properties: {
    text: { type: "string" },
    count: { type: "number" }
  },
  required: ["text"]
};

describe("compressTool", () => {
  it("truncates long descriptions", () => {
    const summary = compressTool(
      "fake",
      { name: "echo", description: "abcdefghijklmnopqrstuvwxyz", inputSchema } as Tool,
      { descriptionMaxLength: 5, includeInputSchema: false, includeRequired: true }
    );

    expect(summary.description).toBe("abcde...");
  });

  it("extracts required fields", () => {
    const summary = compressTool(
      "fake",
      { name: "echo", description: "Echo", inputSchema } as Tool,
      { descriptionMaxLength: 180, includeInputSchema: false, includeRequired: true }
    );

    expect(summary.required).toEqual(["text"]);
  });

  it("extracts input property names", () => {
    const summary = compressTool(
      "fake",
      { name: "echo", description: "Echo", inputSchema } as Tool,
      { descriptionMaxLength: 180, includeInputSchema: false, includeRequired: true }
    );

    expect(summary.inputProperties).toEqual(["text", "count"]);
  });

  it("omits inputSchema when includeInputSchema is false", () => {
    const summary = compressTool(
      "fake",
      { name: "echo", description: "Echo", inputSchema } as Tool,
      { descriptionMaxLength: 180, includeInputSchema: false, includeRequired: true }
    );

    expect(summary).not.toHaveProperty("inputSchema");
  });

  it("includes inputSchema when includeInputSchema is true", () => {
    const summary = compressTool(
      "fake",
      { name: "echo", description: "Echo", inputSchema } as Tool,
      { descriptionMaxLength: 180, includeInputSchema: true, includeRequired: true }
    );

    expect(summary.inputSchema).toEqual(inputSchema);
  });

  it("handles missing schema without throwing", () => {
    expect(() => {
      compressTool(
        "fake",
        { name: "echo" } as Tool,
        { descriptionMaxLength: 180, includeInputSchema: false, includeRequired: true }
      );
    }).not.toThrow();
  });
});
