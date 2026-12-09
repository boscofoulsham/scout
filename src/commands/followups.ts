// scout followups: list nudges that are due, with a drafted message for each. Nothing is sent.
// Titles, companies and drafts carry fetched text, so control characters are stripped before printing.
import { singleLine, stripControls } from "../util/text.ts";
import { COMMON_OPTIONS, EXIT_OK, err, openSession, out, parseFlags, plural, type Command } from "./shared.ts";

export const FOLLOWUPS_HELP = `Usage: scout followups --pipeline <file> [options]

List leads that have been quiet long enough to nudge, each with a draft. The draft is
saved on the lead so the next nudge counts; you send the message yourself.

Options:
  --pipeline <file>   The pipeline (required)
  --state <dir>       State folder (default .scout)
  --dry-run           List and draft, but do not save anything
  --help              Show this help
`;

export const followupsCommand: Command = async (args, ctx) => {
  const { io, deps } = ctx;
  const { values, positionals } = parseFlags(args, {
    ...COMMON_OPTIONS, pipeline: { type: "string" }, state: { type: "string" }, "dry-run": { type: "boolean" },
  });
  if (values.help) {
    io.stdout(FOLLOWUPS_HELP);
    return EXIT_OK;
  }
  if (positionals.length) err(io, `scout: ignoring extra argument "${positionals[0]}"`);
  const { loaded, store } = openSession(ctx, values.pipeline, values.state);
  const { pipeline } = loaded;
  const now = deps.now();
  const leads = store.loadLeads(pipeline.name);
  const due = deps.dueFollowUps(leads, pipeline.follow_up, now);
  if (due.length === 0) {
    out(io, "No follow-ups are due.");
    return EXIT_OK;
  }
  const updated = new Map<string, (typeof leads)[number]>();
  out(io, `${plural(due.length, "follow-up")} due:`);
  for (const item of due) {
    const draft = deps.followUpDraft(item.lead, item.quietDays, item.nudge, pipeline, now);
    out(io);
    out(io, `${singleLine(item.lead.company)}: ${singleLine(item.lead.title)} (${singleLine(item.lead.id)})`);
    out(io, `  stage ${item.lead.stage}, quiet ${plural(item.quietDays, "day")}, nudge ${item.nudge} of ${pipeline.follow_up.max_nudges}`);
    for (const line of stripControls(draft.text).split("\n")) out(io, `  | ${line}`);
    const failed = draft.checks.filter((c) => !c.passed);
    if (failed.length) out(io, `  copy checks failed: ${failed.map((c) => c.id).join(", ")}`);
    updated.set(item.lead.id, { ...item.lead, drafts: [...item.lead.drafts, draft] });
  }
  if (!values["dry-run"]) {
    store.saveLeads(pipeline.name, leads.map((l) => updated.get(l.id) ?? l));
    out(io);
    out(io, "Drafts saved on the leads. Nothing was sent.");
  }
  return EXIT_OK;
};
