# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build & Run

```bash
npm run build    # esbuild bundle → dist/index.js
npm start        # run the MCP server (stdio transport)
```

No test runner or linter is configured.

## Architecture

This is a single-tool MCP server for Dagster. It exposes one tool (`dagster`) that dispatches to five actions: `runs`, `run`, `logs`, `graphql`, `help`.

**Two source files:**
- `src/index.ts` — MCP server setup (McpServer + StdioServerTransport), registers the single tool
- `src/dagster-core.ts` — All business logic: Zod schema (`DagsterParams`), GraphQL client with optional Cloudflare Access auth, action handlers, formatting helpers

**Single-tool, action-dispatch pattern:** Instead of multiple MCP tools, everything routes through `dispatchAction()` which switches on `params.action`. This minimizes token overhead for the LLM.

**GraphQL client:** The `graphql()` function in dagster-core.ts handles all Dagster API communication. It injects CF-Access headers when `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` env vars are set.

**Bundle:** esbuild produces a single ESM bundle at `dist/index.js` with a node shebang, used as the `bin` entry for npx execution.
