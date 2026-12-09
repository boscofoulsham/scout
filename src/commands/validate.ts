// scout validate: check a pipeline file and say in one paragraph what it will do.
import { resolve } from "node:path";
import type { Pipeline } from "../config/schema.ts";
import { COMMON_OPTIONS, EXIT_OK, UsageError, out, parseFlags, plural, type Command } from "./shared.ts";

export const VALIDATE_HELP = `Usage: scout validate <pipeline.yml>

Check the file against the pipeline schema and summarise it. Exit code 2 if it is invalid.

Options:
  --help   Show this help
`;

export function summarisePipeline(p: Pipeline): string {
  const kinds = new Map<string, number>();
  for (const s of p.sources) kinds.set(s.type, (kinds.get(s.type) ?? 0) + 1);
  const sources = [...kinds].map(([type, n]) => `${n} ${type}`).join(", ");
  const c = p.criteria;
  const hard = c.must.filter((m) => !m.soft).length;
  const model = c.model?.enabled ? `model scoring on (${c.model.model}, up to ${c.model.max_adjust} points)` : "model scoring off";
  const channels = p.notify.channels.map((ch) => ch.type).join(", ");
  return [
    `${p.name} tracks ${p.kind} leads from ${plural(p.sources.length, "source")} (${sources}) and a watchlist of ${plural(p.watchlist.length, "company", "companies")}.`,
    `Criteria: ${plural(c.must.length, "must-have")} (${hard} hard), ${plural(c.exclude.length, "exclusion")}, ${plural(c.prefer.length, "preference")};`,
    `fit from ${c.thresholds.fit}, stretch from ${c.thresholds.stretch}, near-miss from ${c.thresholds.near_miss}; ${model}.`,
    `The first run looks back ${plural(p.lookback.first_run_days, "day")}; follow-ups after ${plural(p.follow_up.after_days, "day")} (up to ${p.follow_up.max_nudges});`,
    `notifications go to ${channels || "nowhere"}, instantly at ${p.notify.instant_above} or above.`,
  ].join(" ");
}

export const validateCommand: Command = async (args, ctx) => {
  const { values, positionals } = parseFlags(args, { ...COMMON_OPTIONS });
  if (values.help) {
    ctx.io.stdout(VALIDATE_HELP);
    return EXIT_OK;
  }
  if (positionals.length !== 1) throw new UsageError("needs exactly one pipeline file");
  const loaded = ctx.deps.loadPipeline(resolve(ctx.io.cwd, positionals[0] as string));
  out(ctx.io, `${positionals[0]} is valid.`);
  out(ctx.io, summarisePipeline(loaded.pipeline));
  return EXIT_OK;
};
