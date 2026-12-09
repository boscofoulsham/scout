// The one ranked daily digest: selection and ordering live here, markdown rendering in render.ts.
import type { Pipeline } from "../config/schema.ts";
import type { Digest, FollowUp, Lead, ReviewItem, WatchCompany } from "../types.ts";

export { renderDigestMarkdown } from "./render.ts";

/** Latest draft that is not a follow-up: follow-ups are listed in their own section. */
function latestDraftText(lead: Lead): string | undefined {
  const drafts = lead.drafts.filter((d) => d.kind !== "follow-up");
  let best: (typeof drafts)[number] | undefined;
  for (const d of drafts) if (!best || d.createdAt >= best.createdAt) best = d;
  return best?.text;
}

function signalReason(signal: NonNullable<Lead["signal"]>): string {
  const day = /^\d{4}-\d{2}-\d{2}/.exec(signal.at)?.[0];
  return day ? `${signal.headline} (${day})` : signal.headline;
}

function toItem(lead: Lead): ReviewItem {
  const item: ReviewItem = {
    leadId: lead.id,
    title: lead.title,
    company: lead.company,
    url: lead.url,
    // An unscored warm lead is "worth a look", the definition of a stretch.
    classification: lead.score?.classification ?? "stretch",
    score: lead.score?.value ?? 0,
    // A company with no role yet is not scored against the role criteria: its reason is the signal itself.
    summary: lead.signal ? signalReason(lead.signal) : (lead.score?.summary ?? ""),
  };
  const draft = latestDraftText(lead);
  if (draft) item.draft = draft;
  return item;
}

/** Score high to low, then newest posting first, then title and id so the order never depends on input order. */
function rank(a: Lead, b: Lead): number {
  const byScore = (b.score?.value ?? 0) - (a.score?.value ?? 0);
  if (byScore) return byScore;
  const when = (l: Lead) => Date.parse(l.postedAt ?? l.signal?.at ?? "") || 0;
  return when(b) - when(a) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
}

export function buildDigest(input: {
  pipeline: Pipeline;
  runId: string;
  date: string;
  newLeads: Lead[];
  closedLeads: Lead[];
  followUps: FollowUp[];
  pendingWatchlist: WatchCompany[];
  counts: Record<string, number>;
  warnings?: string[];
}): Digest {
  const { pipeline } = input;
  const cap = pipeline.digest.max_items;
  const styleNotes = pipeline.drafts.enabled ? pipeline.drafts.style_notes.filter((n) => n.trim()) : [];
  const sorted = [...input.newLeads].sort(rank);
  // A lead with a signal is a company to approach, whatever its score says about roles.
  const warm = sorted.filter((l) => l.signal);
  const roles = sorted.filter((l) => !l.signal);
  const of = (c: string) => roles.filter((l) => l.score?.classification === c);
  const nearMisses = pipeline.digest.include_near_misses ? of("near-miss") : [];
  const closed = input.closedLeads
    .map((l) => ({ leadId: l.id, title: l.title, company: l.company, closedAt: l.closedAt ?? input.date }))
    .sort((a, b) => b.closedAt.localeCompare(a.closedAt) || a.title.localeCompare(b.title));

  // Counts are totals before the cap, so the summary stays honest when a list is cut.
  const counts: Record<string, number> = {
    ...input.counts,
    newFits: of("fit").length,
    newStretches: of("stretch").length,
    nearMisses: nearMisses.length,
    warmNoRole: warm.length,
    closed: closed.length,
    followUps: input.followUps.length,
    pendingWatchlist: input.pendingWatchlist.length,
  };

  return {
    pipeline: pipeline.name,
    date: input.date,
    runId: input.runId,
    newFits: of("fit").slice(0, cap).map(toItem),
    newStretches: of("stretch").slice(0, cap).map(toItem),
    nearMisses: nearMisses.slice(0, cap).map(toItem),
    warmNoRole: warm.slice(0, cap).map(toItem),
    closed: closed.slice(0, cap),
    followUps: input.followUps.slice(0, cap),
    pendingWatchlist: input.pendingWatchlist.slice(0, cap),
    counts,
    warnings: input.warnings ?? [],
    ...(styleNotes.length ? { styleNotes } : {}),
  };
}
