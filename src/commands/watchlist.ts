// scout watchlist: see the companies scout watches, approve or reject proposals, or re-run board discovery.
// Names and reasons of proposed companies come from fetched headlines, so they are printed on one line
// with control characters stripped, and each entry has a hex handle to type instead of its name.
import type { WatchCompany } from "../types.ts";
import { findWatchEntries, watchHandle } from "../util/id.ts";
import { singleLine } from "../util/text.ts";
import { COMMON_OPTIONS, EXIT_FAIL, EXIT_OK, UsageError, err, openSession, out, parseFlags, plural, type Command, type Ctx } from "./shared.ts";

export const WATCHLIST_HELP = `Usage: scout watchlist --pipeline <file> [list | approve <handle> | reject <handle> | discover]

  list              Show every company with its handle, status and job board (default)
  approve <handle>  Start watching a company that a signal proposed (the exact name works too)
  reject <handle>   Stop proposing a company (the exact name works too)
  discover          Look for job boards for every company that has none yet, and show what was tried

Options:
  --pipeline <file>   The pipeline (required)
  --state <dir>       State folder (default .scout)
  --help              Show this help
`;

function describe(c: WatchCompany): string {
  const searched = c.lastDiscoveryAt ? ` (last searched ${c.lastDiscoveryAt.slice(0, 10)})` : "";
  const board = c.ats ? `${c.ats}${c.boardId ? `:${c.boardId}` : ""}` : `no board yet${searched}`;
  const why = c.reason ? `  (${singleLine(c.reason)})` : "";
  return `  ${watchHandle(c.name)}  ${singleLine(c.name)}  [${c.status}, ${c.origin}]  ${singleLine(board)}${why}`;
}

function printList(ctx: Ctx, name: string, companies: WatchCompany[]): void {
  out(ctx.io, `Watchlist for ${name}: ${plural(companies.length, "company", "companies")}`);
  if (companies.length === 0) out(ctx.io, "The watchlist is empty. Add companies under watchlist: in the pipeline, or run a pipeline so signals can propose some.");
  for (const c of companies) out(ctx.io, describe(c));
}

function decide(ctx: Ctx, name: string | undefined, status: "active" | "rejected", pipelineFile: string | undefined, state: string | undefined): number {
  if (!name) throw new UsageError(`${status === "active" ? "approve" : "reject"} needs a company handle or name`);
  const { loaded, store } = openSession(ctx, pipelineFile, state);
  const pipelineName = loaded.pipeline.name;
  const companies = store.loadWatchlist(pipelineName);
  const matches = findWatchEntries(companies, name);
  const [match] = matches;
  if (!match) {
    err(ctx.io, `scout: no company with the handle or name "${singleLine(name)}" on the watchlist (run "scout watchlist list" to see them)`);
    return EXIT_FAIL;
  }
  if (matches.length > 1) {
    err(ctx.io, `scout: "${singleLine(name)}" matches ${matches.length} companies on the watchlist; edit the state file or the pipeline to tell them apart`);
    return EXIT_FAIL;
  }
  store.saveWatchlist(pipelineName, companies.map((c) => (c === match ? { ...c, status } : c)));
  out(ctx.io, `${singleLine(match.name)}: ${status === "active" ? "now watched" : "rejected"}`);
  return EXIT_OK;
}

async function discover(ctx: Ctx, pipelineFile: string | undefined, state: string | undefined): Promise<number> {
  const { io, deps } = ctx;
  const { loaded, store } = openSession(ctx, pipelineFile, state);
  const name = loaded.pipeline.name;
  const tried: string[] = [];
  const result = await deps.syncWatchlist(loaded.pipeline.watchlist, store.loadWatchlist(name), {
    now: deps.now,
    http: deps.liveHttp(),
    log: (line) => tried.push(line),
  }, { retryNow: true });
  store.saveWatchlist(name, result.companies);
  printList(ctx, name, result.companies);
  if (tried.length) {
    out(io);
    out(io, "What was tried:");
    for (const line of tried) out(io, `  ${singleLine(line)}`);
  }
  for (const warning of result.warnings) err(io, `warning: ${singleLine(warning)}`);
  return EXIT_OK;
}

export const watchlistCommand: Command = async (args, ctx) => {
  const { values, positionals } = parseFlags(args, { ...COMMON_OPTIONS, pipeline: { type: "string" }, state: { type: "string" } });
  if (values.help) {
    ctx.io.stdout(WATCHLIST_HELP);
    return EXIT_OK;
  }
  const [action = "list", name, ...rest] = positionals;
  if (rest.length) throw new UsageError("too many arguments; quote a company name that has spaces");
  switch (action) {
    case "list": {
      const { loaded, store } = openSession(ctx, values.pipeline, values.state);
      printList(ctx, loaded.pipeline.name, store.loadWatchlist(loaded.pipeline.name));
      return EXIT_OK;
    }
    case "approve":
      return decide(ctx, name, "active", values.pipeline, values.state);
    case "reject":
      return decide(ctx, name, "rejected", values.pipeline, values.state);
    case "discover":
      return discover(ctx, values.pipeline, values.state);
    default:
      throw new UsageError(`unknown watchlist action "${action}"; use list, approve, reject or discover`);
  }
};
