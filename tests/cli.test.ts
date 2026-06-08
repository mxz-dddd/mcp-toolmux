import { existsSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const cliPath = path.resolve("dist/cli.js");

function runCli(args: string[]) {
  return spawnSync(process.execPath, [cliPath, ...args], {
    cwd: path.resolve("."),
    encoding: "utf8",
    env: process.env
  });
}

async function tempDir(): Promise<string> {
  return mkdtemp(path.join(os.tmpdir(), "mcp-toolmux-cli-"));
}

async function tempConfig(contents: unknown): Promise<string> {
  const dir = await tempDir();
  const filePath = path.join(dir, "config.json");
  await writeFile(filePath, JSON.stringify(contents));
  return filePath;
}

describe("cli", () => {
  it("--help exits 0", () => {
    const result = runCli(["--help"]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Usage:");
  });

  it("--version exits 0", () => {
    const result = runCli(["--version"]);

    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe("0.4.0");
  });

  it("init creates a config", async () => {
    const dir = await tempDir();
    const output = path.join(dir, "mcp-toolmux.config.json");
    const result = runCli(["init", "--output", output]);

    expect(result.status).toBe(0);
    expect(existsSync(output)).toBe(true);
  });

  it("init refuses to overwrite", async () => {
    const dir = await tempDir();
    const output = path.join(dir, "mcp-toolmux.config.json");
    await writeFile(output, "{}");

    const result = runCli(["init", "--output", output]);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Refusing to overwrite");
  });

  it("doctor exits 0 for valid config", async () => {
    const config = await tempConfig({ servers: { fake: { command: "node" } } });
    const result = runCli(["doctor", "--config", config]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("ok: true");
  });

  it("doctor exits 1 for invalid config", async () => {
    const config = await tempConfig({ servers: { fake: { command: "" } } });
    const result = runCli(["doctor", "--config", config]);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain("ok: false");
  });

  it("tools prints JSON with fake tools", () => {
    const result = runCli(["tools", "--config", "examples/mcp-toolmux.config.json"]);

    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout) as {
      mode: string;
      tools: Array<{ name: string; qualifiedName: string }>;
    };
    expect(parsed.mode).toBe("standard");
    expect(parsed.tools.some((tool) => tool.qualifiedName === "fake__echo")).toBe(true);
  });
});
