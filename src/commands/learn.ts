// scout insights and scout tune: what has worked so far, and a proposed change to the criteria.
import { readFileSync, writeFileSync } from "node:fs";
import { parsePipeline } from "../config/load.ts";
import { applyUnifiedDiff } from "./patch.ts";
import { COMMON_OPTIONS, EXIT_FAIL, EXIT_OK, err, openSession, out, parseFlags, type Command } from "./shared.ts";

export const INSIGHTS_HELP = `Usage: scout insights --pipeline <file> [options]

Show which sources, role types and outreach styles led to replies, with the sample size
beside every rate.

Options:
  --pipeline <file>   The pipeline (required)
  --state <dir>       State folder (default .scout)
  --help              Show this help
`;

export const TUNE_HELP = `Usage: scout tune --pipeline <file> [--write]

Propose changes to the pipeline's criteria from what you approved and rejected. Prints the
reasons and a diff; the file is only changed if you add --write.

Options:
  --write             Apply the diff to the pipeline file (after printing it)
  --pipeline <file>   The pipeline (required)
  --state <dir>       State folder (default .scout)
  --help              Show this help
`;

export const insightsCommand: Command = async (args, ctx) => {
  const { io, deps } = ctx;
  const { values } = parseFlags(args, { ...COMMON_OPTIONS, pipeline: { type: "string" }, state: { type: "string" } });
  if (values.help) {
    io.stdout(INSIGHTS_HELP);
    return EXIT_OK;
  }
  const { loaded, store } = openSession(ctx, values.pipeline, values.state);
  const name = loaded.pipeline.name;
  out(io, deps.renderInsights(deps.insights(store.loadLeads(name), name)).trimEnd());
  return EXIT_OK;
};

export const tuneCommand: Command = async (args, ctx) => {
  const { io, deps } = ctx;
  const { values } = parseFlags(args, {
    ...COMMON_OPTIONS, pipeline: { type: "string" }, state: { type: "string" }, write: { type: "boolean" },
  });
  if (values.help) {
    io.stdout(TUNE_HELP);
    return EXIT_OK;
  }
  const { loaded, store } = openSession(ctx, values.pipeline, values.state);
  const name = loaded.pipeline.name;
  const yamlText = readFileSync(loaded.file, "utf8");
  const proposal = deps.tune(store.loadLeads(name), store.loadSeen(name), loaded.pipeline, yamlText, loaded.file);
  if (proposal.changes.length === 0 || proposal.diff.trim() === "") {
    out(io, "Nothing to propose yet. Approve, reject and record outcomes, then try again.");
    return EXIT_OK;
  }
  out(io, "Proposed changes:");
  for (const c of proposal.changes) {
    out(io, `  ${c.kind}: ${c.detail}`);
    out(io, `    evidence: ${c.evidence}`);
  }
  out(io);
  out(io, proposal.diff.trimEnd());
  if (!values.write) {
    out(io);
    out(io, "Nothing was changed. Add --write to apply this diff.");
    return EXIT_OK;
  }
  try {
    const next = applyUnifiedDiff(yamlText, proposal.diff);
    parsePipeline(next, loaded.file); // never write a file scout itself would refuse to load
    writeFileSync(loaded.file, next);
  } catch (e) {
    err(io, `scout: not written: ${(e as Error).message}`);
    return EXIT_FAIL;
  }
  out(io);
  out(io, `Written to ${loaded.file}.`);
  return EXIT_OK;
};
