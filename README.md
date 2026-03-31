# dagster-mono-mcp

A lightweight, single-tool MCP server for [Dagster](https://dagster.io). One tool, five actions, minimal token overhead.

Supports optional [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/) authentication for Dagster instances behind CF Zero Trust.

## Install

Add to `.mcp.json`:

```json
{
  "mcpServers": {
    "dagster": {
      "command": "npx",
      "args": ["-y", "github:your-org/dagster-mono-mcp"],
      "env": {
        "DAGSTER_GRAPHQL_URL": "https://dagster.example.com/graphql",
        "CF_ACCESS_CLIENT_ID": "your-client-id",
        "CF_ACCESS_CLIENT_SECRET": "your-client-secret"
      }
    }
  }
}
```

## Environment Variables

| Variable | Default | Required |
|----------|---------|----------|
| `DAGSTER_GRAPHQL_URL` | `http://localhost:3000/graphql` | No |
| `CF_ACCESS_CLIENT_ID` | — | No (required if behind CF Access) |
| `CF_ACCESS_CLIENT_SECRET` | — | No (required if behind CF Access) |

## Usage

Single tool `dagster` with action dispatch:

```json
{"action": "runs"}                              // Last 10 runs
{"action": "runs", "status": "FAILURE"}         // Failed runs
{"action": "runs", "job": "my_job", "limit": 5} // Filter by job
{"action": "run", "id": "<run-id>"}             // Run details + tags
{"action": "logs", "id": "<run-id>"}            // Event logs (non-DEBUG)
{"action": "graphql", "query": "{ version }"}   // Raw GraphQL
{"action": "help"}                              // Full documentation
```

## Development

```bash
npm install
npm run build
npm start
```

## License

MIT
