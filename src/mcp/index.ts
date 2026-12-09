// STUB owned by builder "mcp". scout as an MCP server over stdio and Streamable HTTP.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { LoadedPipeline } from "../config/load.ts";
import type { Store } from "../types.ts";

export function createScoutMcpServer(_opts: { store: Store; pipelines: LoadedPipeline[]; now: () => Date }): McpServer {
  throw new Error("not implemented yet");
}
