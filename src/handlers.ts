import { z } from "zod";
import { ToolCache } from "./cache.js";
import { toToolMuxError } from "./results.js";
import type {
  ParallelInput,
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

export async function handleParallel(
  input: unknown,
  upstream: UpstreamLike,
  cache: ToolCache,
  maxConcurrency: number
) {
  try {
    const parsed = parallelSchema.parse(input ?? {});
    const results = await mapWithConcurrency(parsed.calls, maxConcurrency, async (call) => {
      return handleCall(call, upstream, cache);
    });
    const failedIndexes = results
      .map((result, index) => (result.ok ? -1 : index))
      .filter((index) => index >= 0);

    return {
      status: failedIndexes.length === 0 ? "completed" : "partial",
      results,
      succeeded: results.length - failedIndexes.length,
      failed: failedIndexes.length,
      failedIndexes
    };
  } catch (error) {
    return {
      status: "partial",
      results: [],
      succeeded: 0,
      failed: 1,
      failedIndexes: [0],
      error: toToolMuxError(error, "PARALLEL_ERROR")
    };
  }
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
