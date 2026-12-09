// scout mcp: serve pipelines to an AI agent over MCP (stdio by default, Streamable HTTP with --http).
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import type { LoadedPipeline } from "../config/load.ts";
import {
  COMMON_OPTIONS, EXIT_FAIL, EXIT_OK, UsageError, allowBareFlags, err, parseFlags, stateRoot, type Command, type ServeModule,
} from "./shared.ts";

export const MCP_HELP = `Usage: scout mcp [--pipeline <file> ...] [options]

Start an MCP server so an agent can read leads, approve, reject and move stages.
It never sends anything. Without --http it speaks MCP on stdin and stdout.

Options:
  --pipeline <file>   A pipeline to serve; repeat for several (default: every pipelines/*.yml here)
  --state <dir>       State folder (default .scout)
  --http[=port]       Serve Streamable HTTP instead of stdio (default port 8787)
  --host <address>    Address for --http (default 127.0.0.1; only change it behind your own auth)
  --help              Show this help
`;

const DEFAULT_PORT = 8787;

function pipelineFiles(cwd: string, given: string[] | undefined): string[] {
  if (given?.length) return given.map((f) => resolve(cwd, f));
  const folder = join(cwd, "pipelines");
  const found = existsSync(folder) ? readdirSync(folder).filter((f) => /\.ya?ml$/i.test(f)).sort() : [];
  if (found.length === 0) throw new UsageError("no pipelines to serve: give --pipeline <file> or put YAML files in ./pipelines");
  return found.map((f) => join(folder, f));
}

export const mcpCommand: Command = async (rawArgs, ctx) => {
  const { io, deps } = ctx;
  const args = allowBareFlags(rawArgs, { http: (word) => /^\d+$/.test(word) });
  const { values, positionals } = parseFlags(args, {
    ...COMMON_OPTIONS,
    pipeline: { type: "string", multiple: true },
    state: { type: "string" },
    http: { type: "string" },
    host: { type: "string" },
  });
  if (values.help) {
    io.stdout(MCP_HELP);
    return EXIT_OK;
  }
  if (positionals.length) throw new UsageError(`takes no positional arguments (got "${positionals[0]}"); use --pipeline <file>`);
  if (values.host !== undefined && values.http === undefined) throw new UsageError("--host only applies with --http");
  let port = DEFAULT_PORT;
  if (values.http) {
    port = Number(values.http);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new UsageError(`--http needs a port from 1 to 65535, got "${values.http}"`);
  }

  const pipelines: LoadedPipeline[] = pipelineFiles(io.cwd, values.pipeline).map((f) => deps.loadPipeline(f));
  // One store serves every pipeline here, and the server only reads digests (it resolves each
  // pipeline's own digest.dir itself), so no digestDir is set: nothing in this process writes one.
  const store = deps.fileStore(stateRoot(io, values.state), deps.now);
  const makeServer = () => deps.createScoutMcpServer({ store, pipelines, now: deps.now });

  let serve: ServeModule;
  try {
    serve = await deps.loadServe();
  } catch (e) {
    err(io, `scout: the MCP transports are not available in this build (${(e as Error).message})`);
    return EXIT_FAIL;
  }
  if (values.http === undefined) {
    // stdout carries the protocol here, so status goes to stderr only.
    err(io, `scout mcp: serving ${pipelines.map((p) => p.pipeline.name).join(", ")} on stdio`);
    await serve.serveStdio(makeServer());
    return EXIT_OK;
  }
  const host = values.host ?? "127.0.0.1";
  await serve.serveHttp(makeServer, { port, host });
  // Only after the server is listening: serveHttp refuses non-loopback hosts without a token.
  err(io, `scout mcp: serving ${pipelines.map((p) => p.pipeline.name).join(", ")} on http://${host}:${port}`);
  return EXIT_OK;
};
