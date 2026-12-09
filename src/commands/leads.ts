// scout approve, reject and stage: move one lead through the pipeline by hand.
import { STAGES, type Lead, type SeenEntry, type Stage } from "../types.ts";
import { COMMON_OPTIONS, EXIT_FAIL, EXIT_OK, UsageError, err, openSession, out, parseFlags, type Command, type Ctx } from "./shared.ts";

const SHARED_OPTIONS = `Options:
  --pipeline <file>   The pipeline this lead belongs to (required)
  --state <dir>       State folder (default .scout)
  --help              Show this help
`;

export const APPROVE_HELP = `Usage: scout approve <lead-id> --pipeline <file>

Move a lead to the approved stage. Approving never sends or submits anything.

${SHARED_OPTIONS}`;

export const REJECT_HELP = `Usage: scout reject <lead-id> --pipeline <file> [--reason "..."]

Move a lead to the rejected stage and remember the reason so it is not shown again.

Options:
  --reason <text>     Why (kept in the seen list and read by "scout tune")
  --pipeline <file>   The pipeline this lead belongs to (required)
  --state <dir>       State folder (default .scout)
  --help              Show this help
`;

export const STAGE_HELP = `Usage: scout stage <lead-id> <stage> --pipeline <file> [--note "..."]

Record a stage change, such as applied, replied, interview or offer.
Stages: ${STAGES.join(", ")} (a pipeline may allow fewer).

Options:
  --note <text>       A note kept with the stage change
  --pipeline <file>   The pipeline this lead belongs to (required)
  --state <dir>       State folder (default .scout)
  --help              Show this help
`;

export type LeadMatch = { lead: Lead } | { error: string };

/** Finds a lead by full id, or by a prefix of it that only one lead has. Ids are long, so a prefix is a kindness. */
export function findLead(leads: Lead[], idOrPrefix: string): LeadMatch {
  const exact = leads.find((l) => l.id === idOrPrefix);
  if (exact) return { lead: exact };
  if (idOrPrefix.length < 4) return { error: `no lead has the id "${idOrPrefix}" (a prefix needs at least 4 characters)` };
  const matches = leads.filter((l) => l.id.startsWith(idOrPrefix));
  if (matches.length === 1) return { lead: matches[0] as Lead };
  if (matches.length === 0) return { error: `no lead has the id "${idOrPrefix}"` };
  return { error: `"${idOrPrefix}" matches ${matches.length} leads (${matches.slice(0, 3).map((l) => l.id).join(", ")}${matches.length > 3 ? ", ..." : ""}); give more of the id` };
}

interface Move {
  id: string;
  stage: Stage;
  note?: string;
  seen?: { outcome: SeenEntry["outcome"]; reason?: string };
}

function applyMove(ctx: Ctx, pipelineFile: string | undefined, state: string | undefined, move: Move): number {
  const { io, deps } = ctx;
  const { loaded, store } = openSession(ctx, pipelineFile, state);
  const name = loaded.pipeline.name;
  const leads = store.loadLeads(name);
  const found = findLead(leads, move.id);
  if ("error" in found) {
    err(io, `scout: ${found.error}`);
    return EXIT_FAIL;
  }
  const at = deps.now().toISOString();
  let updated: Lead;
  try {
    updated = deps.setStage(found.lead, move.stage, at, loaded.pipeline.stages, move.note);
  } catch (e) {
    throw new UsageError((e as Error).message);
  }
  store.saveLeads(name, leads.map((l) => (l.id === updated.id ? updated : l)));
  if (move.seen) {
    store.addSeen(name, [{ leadId: updated.id, aliases: [], outcome: move.seen.outcome, at, ...(move.seen.reason ? { reason: move.seen.reason } : {}) }]);
  }
  out(io, `${updated.company}: ${updated.title} is now ${move.stage}`);
  return EXIT_OK;
}

function oneId(positionals: string[], command: string, extra = 0): string {
  if (positionals.length !== 1 + extra) throw new UsageError(`needs a lead id${extra ? " and a stage" : ""}`);
  return positionals[0] as string;
}

export const approveCommand: Command = async (args, ctx) => {
  const { values, positionals } = parseFlags(args, { ...COMMON_OPTIONS, pipeline: { type: "string" }, state: { type: "string" } });
  if (values.help) return help(ctx, APPROVE_HELP);
  const id = oneId(positionals, "approve");
  return applyMove(ctx, values.pipeline, values.state, { id, stage: "approved", seen: { outcome: "approved" } });
};

export const rejectCommand: Command = async (args, ctx) => {
  const { values, positionals } = parseFlags(args, {
    ...COMMON_OPTIONS, pipeline: { type: "string" }, state: { type: "string" }, reason: { type: "string" },
  });
  if (values.help) return help(ctx, REJECT_HELP);
  const id = oneId(positionals, "reject");
  return applyMove(ctx, values.pipeline, values.state, {
    id,
    stage: "rejected",
    note: values.reason,
    seen: { outcome: "rejected", reason: values.reason },
  });
};

export const stageCommand: Command = async (args, ctx) => {
  const { values, positionals } = parseFlags(args, {
    ...COMMON_OPTIONS, pipeline: { type: "string" }, state: { type: "string" }, note: { type: "string" },
  });
  if (values.help) return help(ctx, STAGE_HELP);
  const id = oneId(positionals, "stage", 1);
  const stage = positionals[1] as string;
  if (!(STAGES as readonly string[]).includes(stage)) {
    throw new UsageError(`"${stage}" is not a stage; use one of ${STAGES.join(", ")}`);
  }
  return applyMove(ctx, values.pipeline, values.state, {
    id,
    stage: stage as Stage,
    note: values.note,
    // The seen list has an "applied" outcome, so an application is never surfaced again.
    ...(stage === "applied" ? { seen: { outcome: "applied" as const } } : {}),
  });
};

function help(ctx: Ctx, text: string): number {
  ctx.io.stdout(text);
  return EXIT_OK;
}
