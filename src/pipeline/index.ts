// Pipeline stages and follow-ups. Pure functions over leads; nothing here touches the disk.
import { shortId } from "../util/id.ts";
import type { Pipeline } from "../config/schema.ts";
import { fuzzyKeyForLead } from "../memory/index.ts";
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

/** How closely a query matched: lower is closer. */
export type MatchTier = "id" | "handle" | "prefix" | "text";
const TIERS: readonly MatchTier[] = ["id", "handle", "prefix", "text"];

/**
 * The leads a typed query points at, from the closest tier that matches anything: the exact id, the
 * 7-character handle the digest prints, an id prefix of at least 6 characters, then a case-insensitive
 * substring of "title company". Never throws; callers decide what none or several mean.
 */
export function matchLeads(leads: Lead[], idOrPrefix: string): { tier: MatchTier; leads: Lead[] } | null {
  const query = idOrPrefix.trim();
  if (query === "") return null;
  const needle = query.toLowerCase();
  const tests: Record<MatchTier, (l: Lead) => boolean> = {
    id: (l) => l.id === query,
    handle: (l) => shortId(l.id) === needle,
    prefix: (l) => query.length >= MIN_PREFIX && l.id.startsWith(query),
    text: (l) => `${l.title} ${l.company}`.toLowerCase().includes(needle),
  };
  for (const tier of TIERS) {
    const found = leads.filter(tests[tier]);
    if (found.length > 0) return { tier, leads: found };
  }
  return null;
}

/** Position of a tier, for comparing matches across pipelines. */
export const tierRank = (tier: MatchTier): number => TIERS.indexOf(tier);

/**
 * Finds one lead from what a person types (see matchLeads). Throws when nothing or more than one lead
 * matches, listing up to 5 candidates.
 */
export function findLead(leads: Lead[], idOrPrefix: string): Lead {
  const query = idOrPrefix.trim();
  if (query === "") throw new Error("Give a lead id, an id prefix of at least 6 characters, or part of the title and company.");
  const match = matchLeads(leads, query);
  if (!match) throw new Error(`No lead matches "${query}".`);
  // An exact id is unique within a pipeline, so the first is the one.
  if (match.tier === "id" && match.leads[0]) return match.leads[0];
  return only(match.leads, query);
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

/**
 * The seen-list entry a move to this stage records, or undefined when the stage is not a decision.
 * Shared by the CLI and the MCP server so both write the same line. Only a rejection keeps the note
 * as its reason, as "scout reject --reason" does; other notes stay in the stage history.
 */
export function seenForStage(lead: Lead, stage: Stage, note: string | undefined, at: string): SeenEntry | undefined {
  switch (stage) {
    case "approved":
    case "applied":
      return seenFromDecision(lead, stage, undefined, at);
    case "rejected":
      return seenFromDecision(lead, stage, note, at);
    default:
      return undefined;
  }
}
