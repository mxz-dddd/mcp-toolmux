import { access, readFile } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { validateConfigObject } from "./config.js";
import type { ToolMuxConfig } from "./types.js";

export type DoctorReport = {
  ok: boolean;
  errors: string[];
  warnings: string[];
  checks: string[];
};

export async function runDoctor(configPath = "mcp-toolmux.config.json"): Promise<DoctorReport> {
  const resolvedPath = path.resolve(configPath);
  const errors: string[] = [];
  const warnings: string[] = [];
  const checks: string[] = [];

  let rawText: string;
  try {
    await access(resolvedPath, constants.R_OK);
    checks.push(`config file exists: ${resolvedPath}`);
    rawText = await readFile(resolvedPath, "utf8");
  } catch (error) {
    return {
      ok: false,
      errors: [`config file is not readable: ${resolvedPath}: ${messageFrom(error)}`],
      warnings,
      checks
    };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
    checks.push("config JSON is valid");
  } catch (error) {
    return {
      ok: false,
      errors: [`config JSON is invalid: ${messageFrom(error)}`],
      warnings,
      checks
    };
  }

  const validation = validateConfigObject(raw);
  errors.push(...validation.errors);
  warnings.push(...validation.warnings);
  if (validation.ok && validation.config) {
    checks.push("config shape is valid");
    await checkServerCommands(validation.config, errors, checks);
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    checks
  };
}

async function checkServerCommands(
  config: ToolMuxConfig,
  errors: string[],
  checks: string[]
): Promise<void> {
  for (const [serverName, serverConfig] of Object.entries(config.servers)) {
    const command = serverConfig.command;
    if (path.isAbsolute(command)) {
      if (await isExecutableFile(command)) {
        checks.push(`server "${serverName}" command exists: ${command}`);
      } else {
        errors.push(`server "${serverName}" command not found or not executable: ${command}`);
      }
      continue;
    }

    const resolved = await findOnPath(command);
    if (resolved) {
      checks.push(`server "${serverName}" command found on PATH: ${resolved}`);
    } else {
      errors.push(`server "${serverName}" command not found on PATH: ${command}`);
    }
  }
}

async function findOnPath(command: string): Promise<string | undefined> {
  const pathEntries = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  for (const entry of pathEntries) {
    const candidate = path.join(entry, command);
    if (await isExecutableFile(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

async function isExecutableFile(filePath: string): Promise<boolean> {
  try {
    await access(filePath, constants.F_OK | constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
