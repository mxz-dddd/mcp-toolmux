# mcp-toolmux

`mcp-toolmux` is a small, learning-oriented MCP proxy that exposes one stdio MCP server and multiplexes calls to trusted downstream stdio MCP servers.

It is inspired by callmux, but it is not a full clone. The first version focuses on a minimal MCP proxy shape: downstream registry, meta-tools, single calls, parallel calls, status, and lightweight caching.

中文说明：这是一个独立的 MCP proxy MVP 项目，用来学习如何把多个下游 stdio MCP server 汇聚成一个上游可调用的 MCP server。

## Architecture

```mermaid
flowchart LR
  Client["Codex / Claude MCP client"] --> Proxy["mcp-toolmux stdio MCP server"]
  Proxy --> Meta["Meta-tools\nstatus / call / parallel"]
  Meta --> Registry["Downstream registry\nqualified + unqualified names"]
  Meta --> Cache["Read-tool cache\nTTL + max entries"]
  Registry --> Fake["fake stdio MCP server"]
  Registry --> Other["other trusted stdio MCP servers"]
```

## Features in v0.1

- stdio MCP proxy server
- downstream MCP server registry from config
- meta-tools: `toolmux_status`, `toolmux_call`, `toolmux_parallel`
- qualified tool names: `server__tool`
- unqualified tool calls when the tool name is not ambiguous
- global concurrency limit for parallel calls
- partial failure handling with `failedIndexes`
- lightweight TTL cache for read-style tool names

## Not Implemented Yet

- batch
- pipeline
- schema compression
- HTTP/SSE listener
- auth, dashboard, and metrics

## Install

```bash
npm install
```

## Build

```bash
npm run build
```

## Run the Fake Server

The fake server is meant to be launched by the proxy after build:

```bash
npm run build
node dist/examples/fake-mcp-server.js
```

## Run the Proxy

Use the example config:

```bash
npm run build
node dist/src/index.js --config examples/mcp-toolmux.config.json
```

The proxy exposes three MCP tools:

- `toolmux_status`
- `toolmux_call`
- `toolmux_parallel`

## Example Config

```json
{
  "servers": {
    "fake": {
      "command": "node",
      "args": ["dist/examples/fake-mcp-server.js"]
    }
  },
  "maxConcurrency": 5,
  "cache": {
    "enabled": true,
    "ttlSeconds": 300,
    "maxEntries": 256
  }
}
```

By default, `mcp-toolmux` reads `mcp-toolmux.config.json` from the current directory. Pass `--config path` to use another file.

## Tests

```bash
npm test
```

The handler tests use a mock upstream manager to keep the test suite fast. The fake MCP server remains available for manual stdio testing.

## Security Note

Only configure trusted MCP server commands. `mcp-toolmux` never accepts arbitrary commands from tool input, and downstream server commands must come from the config file. Treat downstream MCP servers as executable code with your local privileges.
