// Pipeline stages and follow-ups. Pure functions over leads; nothing here touches the disk.
import { shortId } from "../util/id.ts";
import type { Pipeline } from "../config/schema.ts";
import { fuzzyKeyForLead } from "../memory/markdown.ts";
import type { Lead, SeenEntry, Stage } from "../types.ts";

const DAY_MS = 86_400_000;

/**
 * Returns a copy of the lead with the new stage appended to its history. Throws on a stage not in the
 * pipeline. Moving to the stage the lead is already in changes nothing, so a repeated command cannot
 * reset the follow-up clock.
 */
export function setStage(lead: Lead, stage: Stage, at: string, allowed: readonly Stage[], note?: string): Lead {
  if (!allowed.includes(stage)) {
    throw new Error(`Stage "${stage}" is not used by pipeline "${lead.pipeline}". Allowed: ${allowed.join(", ")}.`);
  }
  const copy = structuredClone(lead);
  if (lead.stage === stage) return copy;
  if (Number.isNaN(Date.parse(at))) throw new Error(`"${at}" is not a valid timestamp for a stage change.`);
  copy.stage = stage;
  copy.stageHistory.push(note === undefined ? { stage, at } : { stage, at, note });
  return copy;
}

export interface DueFollowUp {
  lead: Lead;
  quietDays: number;
  /** 1 for the first nudge, 2 for the second. */
  nudge: number;
}

/**
 * Leads in a follow-up stage whose last stage change or nudge is at least after_days old, up to
 * max_nudges. Quiet days are whole days since the later of the last change into the current stage and
 * the newest follow-up draft. Closed postings are skipped: there is nobody left to nudge.
 */
export function dueFollowUps(leads: Lead[], rules: Pipeline["follow_up"], now: Date): DueFollowUp[] {
  const due: DueFollowUp[] = [];
  for (const lead of leads) {
    if (lead.status === "closed" || !rules.stages.includes(lead.stage)) continue;
    const changedAt = lastChangeTime(lead);
    if (changedAt === null) continue;
    const nudgeTimes = lead.drafts
      .filter((d) => d.kind === "follow-up")
      .map((d) => Date.parse(d.createdAt))
      .filter((t) => !Number.isNaN(t));
    const sinceChange = nudgeTimes.filter((t) => t >= changedAt);
    const lastActivity = Math.max(changedAt, ...nudgeTimes);
    const quietDays = Math.max(0, Math.floor((now.getTime() - lastActivity) / DAY_MS));
    if (quietDays >= rules.after_days && sinceChange.length < rules.max_nudges) {
      due.push({ lead, quietDays, nudge: sinceChange.length + 1 });
    }
  }
  return due.sort((a, b) => b.quietDays - a.quietDays || (a.lead.id < b.lead.id ? -1 : 1));
}

/** When the lead entered its current stage, as epoch ms; falls back to when it was first seen. */
function lastChangeTime(lead: Lead): number | null {
  const times = lead.stageHistory
    .filter((e) => e.stage === lead.stage)
    .map((e) => Date.parse(e.at))
    .filter((t) => !Number.isNaN(t));
  if (times.length > 0) return Math.max(...times);
  const first = Date.parse(lead.firstSeenAt);
  return Number.isNaN(first) ? null : first;
}

const MIN_PREFIX = 6;
const MAX_CANDIDATES = 5;

/**
 * Finds one lead from what a person types: the exact id, else a unique id prefix of at least 6
 * characters, else a unique case-insensitive substring of "title company". Throws when nothing or
 * more than one lead matches, listing up to 5 candidates.
 */
export function findLead(leads: Lead[], idOrPrefix: string): Lead {
  const query = idOrPrefix.trim();
  if (query === "") throw new Error("Give a lead id, an id prefix of at least 6 characters, or part of the title and company.");
  const exact = leads.find((l) => l.id === query);
  if (exact) return exact;
  const byShort = leads.filter((l) => shortId(l.id) === query.toLowerCase());
  if (byShort.length > 0) return only(byShort, query);
  if (query.length >= MIN_PREFIX) {
    const byPrefix = leads.filter((l) => l.id.startsWith(query));
    if (byPrefix.length > 0) return only(byPrefix, query);
  }
  const needle = query.toLowerCase();
  const bySubstring = leads.filter((l) => `${l.title} ${l.company}`.toLowerCase().includes(needle));
  if (bySubstring.length === 0) throw new Error(`No lead matches "${query}".`);
  return only(bySubstring, query);
}

function only(matches: Lead[], query: string): Lead {
  const [first] = matches;
  if (matches.length === 1 && first) return first;
  const shown = matches.slice(0, MAX_CANDIDATES).map((l) => `${l.id} (${l.title} at ${l.company})`);
  const more = matches.length > MAX_CANDIDATES ? `, and ${matches.length - MAX_CANDIDATES} more` : "";
  throw new Error(`"${query}" matches ${matches.length} leads: ${shown.join("; ")}${more}. Use more of the id.`);
}

/** A seen-list entry for a decision on a lead; the fuzzy alias lets hand-written lines match it later. */
export function seenFromDecision(lead: Lead, outcome: SeenEntry["outcome"], reason: string | undefined, at: string): SeenEntry {
  const entry: SeenEntry = { leadId: lead.id, aliases: [fuzzyKeyForLead(lead)], outcome, at, title: lead.title, company: lead.company };
  if (reason) entry.reason = reason;
  return entry;
}
