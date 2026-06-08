import type { ToolMuxError } from "./types.js";

export function toToolMuxError(error: unknown, code = "TOOLMUX_ERROR"): ToolMuxError {
  if (error instanceof Error) {
    return {
      code,
      message: error.message
    };
  }

  return {
    code,
    message: String(error)
  };
}

export function asMcpResult(structuredContent: unknown) {
  const structuredObject = toStructuredObject(structuredContent);

  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(structuredContent, null, 2)
      }
    ],
    structuredContent: structuredObject
  };
}

function toStructuredObject(value: unknown): Record<string, unknown> {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return { result: value };
}
