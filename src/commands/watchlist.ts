// scout watchlist: see the companies scout watches, approve or reject proposals, or re-run board discovery.
import type { WatchCompany } from "../types.ts";
import { COMMON_OPTIONS, EXIT_FAIL, EXIT_OK, UsageError, err, openSession, out, parseFlags, plural, type Command, type Ctx } from "./shared.ts";

export const WATCHLIST_HELP = `Usage: scout watchlist --pipeline <file> [list | approve <name> | reject <name> | discover]

  list              Show every company, its status and its job board (default)
  approve <name>    Start watching a company that a signal proposed
  reject <name>     Stop proposing a company
  discover          Look for job boards for every company that has none yet, and show what was tried

Options:
  --pipeline <file>   The pipeline (required)
  --state <dir>       State folder (default .scout)
  --help              Show this help
`;

function describe(c: WatchCompany): string {
  const board = c.ats ? `${c.ats}${c.boardId ? `:${c.boardId}` : ""}` : "no board yet";
  const why = c.reason ? `  (${c.reason})` : "";
  return `  ${c.name}  [${c.status}, ${c.origin}]  ${board}${why}`;
}

function printList(ctx: Ctx, companies: WatchCompany[]): void {
  if (companies.length === 0) out(ctx.io, "The watchlist is empty. Add companies under watchlist: in the pipeline, or run a pipeline so signals can propose some.");
  for (const c of companies) out(ctx.io, describe(c));
}

function decide(ctx: Ctx, name: string | undefined, status: "active" | "rejected", pipelineFile: string | undefined, state: string | undefined): number {
  if (!name) throw new UsageError(`${status === "active" ? "approve" : "reject"} needs a company name`);
  const { loaded, store } = openSession(ctx, pipelineFile, state);
  const pipelineName = loaded.pipeline.name;
  const companies = store.loadWatchlist(pipelineName);
  const wanted = name.trim().toLowerCase();
  const match = companies.find((c) => c.name.toLowerCase() === wanted);
  if (!match) {
    err(ctx.io, `scout: no company called "${name}" on the watchlist (run "scout watchlist list" to see them)`);
    return EXIT_FAIL;
  }
  store.saveWatchlist(pipelineName, companies.map((c) => (c === match ? { ...c, status } : c)));
  out(ctx.io, `${match.name}: ${status === "active" ? "now watched" : "rejected"}`);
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
  });
  store.saveWatchlist(name, result.companies);
  out(io, `Watchlist for ${name}: ${plural(result.companies.length, "company", "companies")}`);
  printList(ctx, result.companies);
  if (tried.length) {
    out(io);
    out(io, "What was tried:");
    for (const line of tried) out(io, `  ${line}`);
  }
  for (const warning of result.warnings) err(io, `warning: ${warning}`);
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
      printList(ctx, store.loadWatchlist(loaded.pipeline.name));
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
