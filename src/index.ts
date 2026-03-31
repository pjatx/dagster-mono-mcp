import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  buildToolDescription,
  dispatchAction,
  DagsterParams,
} from "./dagster-core.js";

const server = new McpServer({
  name: "dagster",
  version: "1.0.0",
});

const toolDescription = buildToolDescription();

server.tool(
  "dagster",
  toolDescription,
  DagsterParams.shape,
  async (args) => {
    const params = DagsterParams.parse(args);
    try {
      const result = await dispatchAction(params);
      return { content: [{ type: "text", text: result }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { content: [{ type: "text", text: `Error: ${message}` }] };
    }
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
