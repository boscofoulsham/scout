#!/usr/bin/env node
// A minimal MCP client for trying scout's server by hand: starts `scout mcp` over stdio,
// lists the tools, then calls one.
//
//   node scripts/mcp-client.ts <tool> '<json arguments>' -- <scout mcp arguments...>
//   node scripts/mcp-client.ts scout_lead '{"id":"9466ad3"}' -- --pipeline examples/jobs/pipeline.yml --state /tmp/s

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { join } from "node:path";

const cut = process.argv.indexOf("--");
const [tool, rawArgs = "{}"] = process.argv.slice(2, cut === -1 ? undefined : cut);
const serverArgs = cut === -1 ? [] : process.argv.slice(cut + 1);
if (!tool) {
  console.error("usage: node scripts/mcp-client.ts <tool> '<json arguments>' -- <scout mcp arguments...>");
  process.exit(2);
}

const cli = join(import.meta.dirname, "..", "src", "cli.ts");
const client = new Client({ name: "scout-try", version: "1.0.0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli, "mcp", ...serverArgs], stderr: "inherit" }));
const { tools } = await client.listTools();
console.log(`tools: ${tools.map((t) => t.name).join(", ")}\n`);
const result = await client.callTool({ name: tool, arguments: JSON.parse(rawArgs) as Record<string, unknown> });
for (const part of result.content as { type: string; text?: string }[]) if (part.type === "text") console.log(part.text);
await client.close();
