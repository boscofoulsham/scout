// scout run: one pipeline run, then notifications and a short summary.
import { dirname, join, resolve } from "node:path";
import type { HttpClient, RunSummary } from "../types.ts";
import {
  COMMON_OPTIONS, EXIT_FAIL, EXIT_OK, UsageError, allowBareFlags, err, notYamlFile, openSession, out, parseFlags,
  parseInstant, plural, type Command, type Ctx,
} from "./shared.ts";

export const RUN_HELP = `Usage: scout run <pipeline.yml> [options]

Fetch every source, score what is new and write today's digest. Nothing is sent anywhere
except the notification channels the pipeline lists.

Options:
  --state <dir>       State folder (default .scout, relative to the current folder)
  --replay[=dir]      Read recorded responses instead of the network (default <pipeline folder>/fixtures)
  --record[=dir]      Run live and save every source response as a fixture (same default folder)
  --now <ISO>         Pretend it is this moment (for demos and tests)
  --no-notify         Write the digest but skip notification channels
  --json              Print the run summary as JSON on stdout (progress goes to stderr)
  --help              Show this help
`;

/**
 * One client for sources and one for everything that talks back out (notification channels and the
 * model). With --record only the sources are recorded: webhook URLs, tokens and model prompts must
 * never be written to a fixture folder that people commit.
 */
function httpFor(
  ctx: Ctx,
  pipelineDir: string,
  replay: string | undefined,
  record: string | undefined,
  now: () => Date,
): { sources: HttpClient; outbound: HttpClient } {
  const fixtureDir = (value: string) => (value ? resolve(ctx.io.cwd, value) : join(pipelineDir, "fixtures"));
  if (replay !== undefined) {
    const replayed = ctx.deps.replayHttp(fixtureDir(replay));
    return { sources: replayed, outbound: replayed };
  }
  const live = ctx.deps.liveHttp();
  if (record !== undefined) return { sources: ctx.deps.recordingHttp(live, fixtureDir(record), now), outbound: live };
  return { sources: live, outbound: live };
}

/**
 * The counts a person cares about after a run, in reading order. Fetched items split into merged,
 * already known, on the seen list and skipped, plus the new leads in the line's opening count. The
 * last flag hides a count while it is zero, for counts that are usually zero and only matter when not.
 */
const SHOWN: [key: string, label: string, hideZero?: boolean][] = [
  ["fetched", "fetched"],
  ["merged", "merged as duplicates"],
  ["known", "already known"],
  ["duplicatesSkipped", "on the seen list"],
  ["skipped", "skipped (no URL or title)", true],
  ["resurfaced", "surfaced again (removed from the seen list)", true],
  ["fit", "fit"],
  ["stretch", "stretch"],
  ["nearMiss", "near-miss"],
  ["reject", "reject"],
  ["warmNoRole", "warm (no role yet)"],
  ["followUps", "follow-ups due"],
];

function countsLine(counts: Record<string, number>): string {
  const parts = SHOWN.filter(([k, , hideZero]) => counts[k] !== undefined && !(hideZero && counts[k] === 0)).map(([k, label]) => `${counts[k]} ${label}`);
  return parts.length ? parts.join(", ") : "no counts";
}

function printSummary(ctx: Ctx, name: string, summary: RunSummary): void {
  const { io } = ctx;
  out(io, `${name}: run ${summary.run.runId} ${summary.run.status}`);
  out(io, `  ${plural(summary.newLeadIds.length, "new lead")}, ${summary.closedLeadIds.length} closed (${countsLine(summary.digest.counts)})`);
  out(io, `  digest: ${summary.digestPath ?? "not written"}`);
  const n = summary.warnings.length;
  out(io, `  warnings: ${n}${n ? " (listed on stderr)" : ""}`);
}

export const runCommand: Command = async (rawArgs, ctx) => {
  const { io, deps } = ctx;
  const args = allowBareFlags(rawArgs, { replay: notYamlFile, record: notYamlFile });
  const { values, positionals } = parseFlags(args, {
    ...COMMON_OPTIONS,
    state: { type: "string" },
    replay: { type: "string" },
    record: { type: "string" },
    now: { type: "string" },
    "no-notify": { type: "boolean" },
    json: { type: "boolean" },
  });
  if (values.help) {
    io.stdout(RUN_HELP);
    return EXIT_OK;
  }
  if (positionals.length !== 1) throw new UsageError("needs exactly one pipeline file");
  if (values.replay !== undefined && values.record !== undefined) throw new UsageError("use --replay or --record, not both");

  const fixed = values.now === undefined ? undefined : parseInstant(values.now, "--now");
  const now = fixed ? () => new Date(fixed) : deps.now;
  const { loaded, store } = openSession(ctx, positionals[0], values.state, now);
  const { pipeline } = loaded;
  const http = httpFor(ctx, dirname(loaded.file), values.replay, values.record, now);

  let model = null;
  if (pipeline.criteria.model?.enabled) {
    model = deps.modelFromEnv(io.env, http.outbound, pipeline.criteria.model.model);
    if (!model) err(io, "model scoring skipped: ANTHROPIC_API_KEY not set");
  }

  const summary = await deps.runPipeline(loaded, { ctx: { now, http: http.sources, log: (line) => err(io, line) }, store, model });

  if (!values["no-notify"]) {
    const lines = await deps.notify(summary.digest, deps.renderDigestMarkdown(summary.digest), pipeline, {
      env: io.env,
      http: http.outbound,
      stateDir: store.dir(pipeline.name),
      // With --json, stdout belongs to the JSON document alone.
      stdout: values.json ? (text) => io.stderr(text) : io.stdout,
    });
    for (const line of lines) err(io, line);
  }

  for (const warning of summary.warnings.slice(0, 10)) err(io, `warning: ${warning}`);
  if (summary.warnings.length > 10) err(io, `...and ${summary.warnings.length - 10} more warnings`);

  if (values.json) out(io, JSON.stringify(summary, null, 2));
  else printSummary(ctx, pipeline.name, summary);
  return summary.run.status === "failed" ? EXIT_FAIL : EXIT_OK;
};
