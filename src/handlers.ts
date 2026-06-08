import { z } from "zod";
import { ToolCache } from "./cache.js";
import { toToolMuxError } from "./results.js";
import type {
  SchemaCompressionConfig,
  ToolCallInput,
  ToolMuxCallResult,
  ToolMuxStatus,
  UpstreamLike
} from "./types.js";

const callSchema = z.object({
  server: z.string().optional(),
  tool: z.string().min(1),
  arguments: z.record(z.unknown()).default({}),
  timeoutMs: z.number().int().positive().max(300_000).default(30_000)
});

const statusSchema = z.object({
  server: z.string().optional()
});

const parallelSchema = z.object({
  calls: z.array(z.unknown())
});

const batchSchema = z.object({
  server: z.string().optional(),
  tool: z.string().min(1),
  items: z.array(z.unknown())
});

const batchItemSchema = z.object({
  arguments: z.record(z.unknown()).default({}),
  timeoutMs: z.number().int().positive().max(300_000).default(30_000)
});

const pipelineSchema = z.object({
  steps: z.array(z.unknown())
});

const pipelineStepSchema = z.object({
  server: z.string().optional(),
  tool: z.string().min(1),
  arguments: z.record(z.unknown()).default({}),
  inputMapping: z.record(z.string()).optional(),
  timeoutMs: z.number().int().positive().max(300_000).default(30_000)
});

const searchToolsSchema = z.object({
  query: z.string().optional(),
  server: z.string().optional(),
  limit: z.number().int().positive().max(100).default(20),
  descriptionMaxLength: z.number().int().positive().optional(),
  includeInputSchema: z.boolean().optional()
});

export async function handleStatus(
  input: unknown,
  upstream: Pick<UpstreamLike, "toolsByServer">,
  cache: ToolCache
): Promise<ToolMuxStatus | { error: ReturnType<typeof toToolMuxError> }> {
  try {
    const parsed = statusSchema.parse(input ?? {});
    const servers = [...upstream.toolsByServer.entries()]
      .filter(([name]) => !parsed.server || name === parsed.server)
      .map(([name, tools]) => ({
        name,
        toolCount: tools.length,
        tools: tools.map((tool) => tool.name)
      }));

    if (parsed.server && servers.length === 0) {
      throw new Error(`Unknown server: ${parsed.server}`);
    }

    return {
      servers,
      cache: cache.stats()
    };
  } catch (error) {
    return { error: toToolMuxError(error, "STATUS_ERROR") };
  }
}

export async function handleCall(
  input: unknown,
  upstream: UpstreamLike,
  cache: ToolCache
): Promise<ToolMuxCallResult> {
  return executeCall(input, upstream, cache);
}

export async function handleParallel(
  input: unknown,
  upstream: UpstreamLike,
  cache: ToolCache,
  maxConcurrency: number
) {
  const startedAt = Date.now();
  try {
    const parsed = parallelSchema.parse(input ?? {});
    const results = await mapWithConcurrency(parsed.calls, maxConcurrency, async (call) => {
      return executeCall(call, upstream, cache);
    });
    const failedIndexes = getFailedIndexes(results);

    return {
      status: failedIndexes.length === 0 ? "completed" : "partial",
      results,
      succeeded: results.length - failedIndexes.length,
      failed: failedIndexes.length,
      failedIndexes,
      totalDurationMs: Date.now() - startedAt
    };
  } catch (error) {
    return {
      status: "partial",
      results: [],
      succeeded: 0,
      failed: 1,
      failedIndexes: [0],
      totalDurationMs: Date.now() - startedAt,
      error: toToolMuxError(error, "PARALLEL_ERROR")
    };
  }
}

export async function handleBatch(
  input: unknown,
  upstream: UpstreamLike,
  cache: ToolCache,
  maxConcurrency: number
) {
  const startedAt = Date.now();
  try {
    const parsed = batchSchema.parse(input ?? {});
    const results = await mapWithConcurrency(parsed.items, maxConcurrency, async (item) => {
      try {
        const parsedItem = batchItemSchema.parse(item ?? {});
        return executeCall(
          {
            server: parsed.server,
            tool: parsed.tool,
            arguments: parsedItem.arguments,
            timeoutMs: parsedItem.timeoutMs
          },
          upstream,
          cache
        );
      } catch (error) {
        return {
          ok: false as const,
          cached: false as const,
          tool: parsed.tool,
          error: toToolMuxError(error, "BATCH_ITEM_ERROR")
        };
      }
    });
    const failedIndexes = getFailedIndexes(results);

    return {
      status: failedIndexes.length === 0 ? "completed" : "partial",
      results,
      succeeded: results.length - failedIndexes.length,
      failed: failedIndexes.length,
      failedIndexes,
      totalDurationMs: Date.now() - startedAt
    };
  } catch (error) {
    return {
      status: "partial",
      results: [],
      succeeded: 0,
      failed: 1,
      failedIndexes: [0],
      totalDurationMs: Date.now() - startedAt,
      error: toToolMuxError(error, "BATCH_ERROR")
    };
  }
}

export async function handlePipeline(
  input: unknown,
  upstream: UpstreamLike,
  cache: ToolCache
) {
  const startedAt = Date.now();
  const steps: ToolMuxCallResult[] = [];

  try {
    const parsed = pipelineSchema.parse(input ?? {});

    for (const [index, rawStep] of parsed.steps.entries()) {
      const step = pipelineStepSchema.parse(rawStep ?? {});
      const mappedArguments = applyInputMapping(step.arguments, step.inputMapping, steps);
      const result = await executeCall(
        {
          server: step.server,
          tool: step.tool,
          arguments: mappedArguments,
          timeoutMs: step.timeoutMs
        },
        upstream,
        cache
      );

      steps.push(result);
      if (!result.ok) {
        return {
          status: "failed",
          steps,
          succeeded: steps.filter((stepResult) => stepResult.ok).length,
          failed: 1,
          failedStep: index,
          totalDurationMs: Date.now() - startedAt,
          error: result.error
        };
      }
    }

    return {
      status: "completed",
      steps,
      succeeded: steps.length,
      failed: 0,
      failedStep: null,
      totalDurationMs: Date.now() - startedAt
    };
  } catch (error) {
    return {
      status: "failed",
      steps,
      succeeded: steps.filter((step) => step.ok).length,
      failed: 1,
      failedStep: steps.length,
      totalDurationMs: Date.now() - startedAt,
      error: toToolMuxError(error, "PIPELINE_ERROR")
    };
  }
}

export async function handleSearchTools(
  input: unknown,
  upstream: Pick<UpstreamLike, "searchTools">,
  schemaCompression: SchemaCompressionConfig
) {
  try {
    const parsed = searchToolsSchema.parse(input ?? {});
    const tools = upstream.searchTools({
      query: parsed.query,
      server: parsed.server,
      limit: parsed.limit,
      descriptionMaxLength: parsed.descriptionMaxLength ?? schemaCompression.descriptionMaxLength,
      includeInputSchema: parsed.includeInputSchema ?? schemaCompression.includeInputSchema,
      includeRequired: schemaCompression.includeRequired
    });

    return {
      query: parsed.query ?? "",
      server: parsed.server ?? null,
      count: tools.length,
      tools
    };
  } catch (error) {
    return {
      query: "",
      server: null,
      count: 0,
      tools: [],
      error: toToolMuxError(error, "SEARCH_TOOLS_ERROR")
    };
  }
}

async function executeCall(
  input: unknown,
  upstream: UpstreamLike,
  cache: ToolCache
): Promise<ToolMuxCallResult> {
  try {
    const parsed = callSchema.parse(input ?? {}) satisfies ToolCallInput;
    const target = upstream.resolveTool(parsed.server, parsed.tool);
    const args = parsed.arguments ?? {};
    const cached = cache.get(target.server, target.tool, args);

    if (cached !== undefined) {
      return {
        ok: true,
        server: target.server,
        tool: target.tool,
        cached: true,
        result: cached
      };
    }

    const result = await upstream.callTool(target, args, parsed.timeoutMs ?? 30_000);
    cache.set(target.server, target.tool, args, result);

    return {
      ok: true,
      server: target.server,
      tool: target.tool,
      cached: false,
      result
    };
  } catch (error) {
    return {
      ok: false,
      cached: false,
      error: toToolMuxError(error, "CALL_ERROR")
    };
  }
}

function applyInputMapping(
  baseArguments: Record<string, unknown>,
  inputMapping: Record<string, string> | undefined,
  steps: ToolMuxCallResult[]
): Record<string, unknown> {
  if (!inputMapping) {
    return { ...baseArguments };
  }

  const mappedArguments = { ...baseArguments };
  for (const [fieldName, expression] of Object.entries(inputMapping)) {
    mappedArguments[fieldName] = resolveMappingExpression(expression, steps);
  }
  return mappedArguments;
}

function resolveMappingExpression(expression: string, steps: ToolMuxCallResult[]): unknown {
  const parts = expression.split(".");
  let current: unknown;

  if (parts[0] === "$previous") {
    if (steps.length === 0) {
      throw new Error("inputMapping references $previous, but no previous step exists");
    }
    current = steps[steps.length - 1];
    parts.shift();
  } else if (parts[0] === "$steps") {
    parts.shift();
    const rawIndex = parts.shift();
    const stepIndex = Number(rawIndex);
    if (!Number.isInteger(stepIndex) || stepIndex < 0 || stepIndex >= steps.length) {
      throw new Error(`inputMapping references unavailable step: ${expression}`);
    }
    current = steps[stepIndex];
  } else {
    throw new Error(`Unsupported inputMapping expression: ${expression}`);
  }

  for (const part of parts) {
    if (current !== null && typeof current === "object" && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      throw new Error(`inputMapping could not resolve field: ${expression}`);
    }
  }

  return current;
}

function getFailedIndexes(results: ToolMuxCallResult[]): number[] {
  return results
    .map((result, index) => (result.ok ? -1 : index))
    .filter((index) => index >= 0);
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(Math.max(limit, 1), items.length);

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await worker(items[index], index);
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}
