// Pieces every command shares: dependency wiring, flag parsing, errors and small output helpers.
import { resolve } from "node:path";
import { parseArgs, type ParseArgsOptionsConfig } from "node:util";
import { loadPipeline, type LoadedPipeline } from "../config/load.ts";
import { renderDigestMarkdown } from "../digest/index.ts";
import { followUpDraft } from "../draft/index.ts";
import { liveHttp, recordingHttp, replayHttp } from "../http/index.ts";
import { insights, renderInsights, tune } from "../learn/index.ts";
import { createScoutMcpServer } from "../mcp/index.ts";
import { fileStore } from "../memory/index.ts";
import { modelFromEnv } from "../model/index.ts";
import { notify } from "../notify/index.ts";
import { dueFollowUps, setStage } from "../pipeline/index.ts";
import { runPipeline } from "../run/index.ts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Store } from "../types.ts";
import { syncWatchlist } from "../watchlist/index.ts";

export interface CliIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  env: Record<string, string | undefined>;
  cwd: string;
}

/** The transports another module provides. Loaded lazily so a missing file is a clear error, not a crash at start-up. */
export interface ServeModule {
  serveStdio(server: McpServer): Promise<void>;
  serveHttp(makeServer: () => McpServer, opts: { port: number; host: string }): Promise<unknown>;
}

/** Everything a command touches outside its own arguments. Tests replace any of it. */
export interface CliDeps {
  now: () => Date;
  loadPipeline: typeof loadPipeline;
  fileStore: typeof fileStore;
  liveHttp: typeof liveHttp;
  replayHttp: typeof replayHttp;
  recordingHttp: typeof recordingHttp;
  modelFromEnv: typeof modelFromEnv;
  runPipeline: typeof runPipeline;
  renderDigestMarkdown: typeof renderDigestMarkdown;
  notify: typeof notify;
  setStage: typeof setStage;
  dueFollowUps: typeof dueFollowUps;
  followUpDraft: typeof followUpDraft;
  syncWatchlist: typeof syncWatchlist;
  insights: typeof insights;
  renderInsights: typeof renderInsights;
  tune: typeof tune;
  createScoutMcpServer: typeof createScoutMcpServer;
  loadServe: () => Promise<ServeModule>;
}

/** Loaded lazily so commands that do not serve MCP never load the HTTP and stdio transports. */
async function importServe(): Promise<ServeModule> {
  return import("../mcp/serve.ts");
}

export function defaultDeps(): CliDeps {
  return {
    now: () => new Date(),
    loadPipeline,
    fileStore,
    // Intranet careers pages or a feed on your own network need SCOUT_ALLOW_PRIVATE_NETWORK=1;
    // by default scout refuses private, loopback and link-local addresses, redirects included.
    liveHttp: (opts = {}) => liveHttp({ allowPrivate: process.env.SCOUT_ALLOW_PRIVATE_NETWORK === "1", ...opts }),
    replayHttp,
    recordingHttp,
    modelFromEnv,
    runPipeline,
    renderDigestMarkdown,
    notify,
    setStage,
    dueFollowUps,
    followUpDraft,
    syncWatchlist,
    insights,
    renderInsights,
    tune,
    createScoutMcpServer,
    loadServe: importServe,
  };
}

export interface Ctx {
  io: CliIo;
  deps: CliDeps;
}

export type Command = (args: string[], ctx: Ctx) => Promise<number>;

export const EXIT_OK = 0;
export const EXIT_FAIL = 1;
export const EXIT_USAGE = 2;

/** Bad arguments. main() prints the message and exits 2. */
export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

export function out(io: CliIo, line = ""): void {
  io.stdout(`${line}\n`);
}

export function err(io: CliIo, line = ""): void {
  io.stderr(`${line}\n`);
}

/** Options every command accepts. */
export const COMMON_OPTIONS = { help: { type: "boolean" } } as const satisfies ParseArgsOptionsConfig;

export function parseFlags<const O extends ParseArgsOptionsConfig>(args: string[], options: O) {
  try {
    return parseArgs({ args, options, allowPositionals: true, strict: true });
  } catch (e) {
    throw new UsageError((e as Error).message.replace(/\. To specify a positional.*$/, "."));
  }
}

/**
 * Lets a string flag be given bare (`--replay`) or with a value (`--replay dir`, `--replay=dir`).
 * A bare flag becomes `--flag=` (empty string). The next word counts as the value only if `takesValue` accepts it,
 * so `scout run --replay pipeline.yml` never swallows the pipeline path.
 */
export function allowBareFlags(args: string[], flags: Record<string, (next: string) => boolean>): string[] {
  const result: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    const accepts = flags[arg.replace(/^--/, "")];
    if (arg.startsWith("--") && accepts) {
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith("-") && accepts(next)) {
        result.push(`${arg}=${next}`);
        i++;
      } else {
        result.push(`${arg}=`);
      }
    } else {
      result.push(arg);
    }
  }
  return result;
}

export function notYamlFile(word: string): boolean {
  return !/\.ya?ml$/i.test(word);
}

export function stateRoot(io: CliIo, flag: string | undefined): string {
  return resolve(io.cwd, flag || ".scout");
}

export interface PipelineSession {
  loaded: LoadedPipeline;
  store: Store;
}

/** Loads the pipeline named by --pipeline (or a positional file) and opens its state store. */
export function openSession(ctx: Ctx, file: string | undefined, state: string | undefined, now = ctx.deps.now): PipelineSession {
  if (!file) throw new UsageError("needs --pipeline <file>");
  const loaded = ctx.deps.loadPipeline(resolve(ctx.io.cwd, file));
  // One store per pipeline, so the pipeline's own digest folder is the one written and read back.
  const store = ctx.deps.fileStore(stateRoot(ctx.io, state), now, { digestDir: loaded.pipeline.digest.dir });
  return { loaded, store };
}

export function parseInstant(text: string, flag: string): Date {
  const d = new Date(text);
  if (!/^\d{4}-\d{2}-\d{2}/.test(text) || Number.isNaN(d.getTime())) {
    throw new UsageError(`${flag} needs an ISO 8601 date or time such as 2026-12-09T08:00:00Z, got "${text}"`);
  }
  return d;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
