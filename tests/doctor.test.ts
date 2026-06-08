import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runDoctor } from "../src/doctor.js";

async function tempConfig(contents: unknown): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mcp-toolmux-doctor-"));
  const filePath = path.join(dir, "config.json");
  await writeFile(filePath, typeof contents === "string" ? contents : JSON.stringify(contents));
  return filePath;
}

function validConfig(command = "node") {
  return {
    servers: {
      fake: {
        command,
        args: ["dist/examples/fake-mcp-server.js"]
      }
    }
  };
}

describe("doctor", () => {
  it("passes valid example config", async () => {
    const report = await runDoctor("examples/mcp-toolmux.config.json");

    expect(report.ok).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.checks.length).toBeGreaterThan(0);
  });

  it("reports missing command", async () => {
    const filePath = await tempConfig({ servers: { fake: { args: [] } } });
    const report = await runDoctor(filePath);

    expect(report.ok).toBe(false);
    expect(report.errors.join("\n")).toContain("command");
  });

  it("reports command not found", async () => {
    const filePath = await tempConfig(validConfig("definitely-not-a-real-mcp-toolmux-command"));
    const report = await runDoctor(filePath);

    expect(report.ok).toBe(false);
    expect(report.errors.join("\n")).toContain("not found on PATH");
  });

  it("does not fail on warnings only", async () => {
    const filePath = await tempConfig({ ...validConfig(), extra: true });
    const report = await runDoctor(filePath);

    expect(report.ok).toBe(true);
    expect(report.warnings).toContain("unknown top-level field: extra");
  });

  it("reports invalid JSON", async () => {
    const filePath = await tempConfig("{ nope");
    const report = await runDoctor(filePath);

    expect(report.ok).toBe(false);
    expect(report.errors.join("\n")).toContain("JSON is invalid");
  });
});
