// Proposes criteria changes from what the human actually decided. It reads, counts and edits a copy
// of the YAML text; it never writes a file. Every change carries the evidence behind it.

import type { Condition, Pipeline } from "../config/schema.ts";
import type { Lead, SeenEntry, Stage } from "../types.ts";
import { unifiedDiff } from "./diff.ts";
import { addExcludeRule, assertParses, setFitThreshold, softenMustRule } from "./yaml-edit.ts";

export type ChangeKind = "add-exclude" | "add-prefer" | "raise-threshold" | "lower-threshold" | "drop-rule" | "soften-rule";

export interface TuneChange {
  kind: ChangeKind;
  detail: string;
  evidence: string;
}

export interface TuneProposal {
  changes: TuneChange[];
  /** Unified diff against the pipeline YAML file. Empty when there is nothing to propose. */
  diff: string;
  /** The edited YAML text (comments and layout kept). Equal to the input when there are no changes. */
  proposedYaml: string;
}

/** Fewest rejected leads that must share a title phrase before it is proposed as an exclusion. */
const MIN_REJECTED_WITH_PHRASE = 3;
/** Fewest approved near-misses failing the same must rule before it is called too strict. */
const MIN_APPROVED_NEAR_MISSES = 2;
/** Fewest approved leads before the stretch share means anything. */
const MIN_APPROVED_FOR_THRESHOLD = 5;
const MIN_FITS_DECIDED = 6;
const STRETCH_SHARE_LIMIT = 0.3;
const FIT_REJECT_SHARE_LIMIT = 0.5;
const THRESHOLD_STEP = 5;
const MAX_EXCLUDES = 5;

const APPLIED_OR_LATER: readonly Stage[] = ["applied", "replied", "interview", "offer"];
const STOP_WORDS = new Set(["a", "an", "and", "at", "for", "in", "of", "on", "or", "the", "to", "with", "m", "f", "d"]);

type Decision = "positive" | "negative" | undefined;

/** The latest human decision recorded in the seen list for a lead (matched by id or alias). */
function seenDecision(lead: Lead, seen: SeenEntry[]): SeenEntry["outcome"] | undefined {
  const mine = seen
    .filter((e) => (e.leadId === lead.id || e.aliases.includes(lead.id)) && ["approved", "applied", "rejected"].includes(e.outcome))
    .sort((a, b) => a.at.localeCompare(b.at));
  return mine[mine.length - 1]?.outcome;
}

/**
 * Positive: the human applied, or approved and did not later back out. Negative: the human rejected or
 * withdrew before applying. An employer rejecting after an application is not a human decision about fit.
 */
export function humanDecision(lead: Lead, seen: SeenEntry[]): Decision {
  const stages = new Set<Stage>([...lead.stageHistory.map((e) => e.stage), lead.stage]);
  const fromSeen = seenDecision(lead, seen);
  if (APPLIED_OR_LATER.some((s) => stages.has(s)) || fromSeen === "applied") return "positive";
  if (stages.has("rejected") || stages.has("withdrawn") || fromSeen === "rejected") return "negative";
  if (stages.has("approved") || fromSeen === "approved") return "positive";
  return undefined;
}

function titleTokens(title: string): string[] {
  return (title.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => t.length > 1 && !STOP_WORDS.has(t) && !/^\d+$/.test(t));
}

/** One and two word phrases, so "junior" and "account executive" can both be found. */
function phrases(title: string): Set<string> {
  const tokens = titleTokens(title);
  const out = new Set(tokens);
  for (let i = 0; i + 1 < tokens.length; i++) out.add(`${tokens[i]} ${tokens[i + 1]}`);
  return out;
}

function collectTitlePhrases(cond: Condition, into: Set<string>): void {
  if ("any_of" in cond) cond.any_of.forEach((c) => collectTitlePhrases(c, into));
  else if ("all_of" in cond) cond.all_of.forEach((c) => collectTitlePhrases(c, into));
  else if ("not" in cond) return;
  else if (cond.field === "title" || cond.field === "text") for (const p of cond.any ?? []) into.add(p.toLowerCase());
}

function slug(phrase: string): string {
  return phrase.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

const examples = (leads: Lead[], max = 3): string => leads.slice(0, max).map((l) => `"${l.title}"`).join(", ");

interface ExcludeProposal {
  phrase: string;
  rejected: Lead[];
}

function proposeExcludes(rejected: Lead[], positive: Lead[], pipeline: Pipeline): ExcludeProposal[] {
  const already = new Set<string>();
  for (const rule of pipeline.criteria.exclude) collectTitlePhrases(rule.when, already);
  const positivePhrases = new Set(positive.flatMap((l) => [...phrases(l.title)]));
  const byPhrase = new Map<string, Lead[]>();
  for (const lead of rejected) {
    for (const p of phrases(lead.title)) byPhrase.set(p, [...(byPhrase.get(p) ?? []), lead]);
  }
  const qualifying = [...byPhrase]
    .filter(([p, leads]) => leads.length >= MIN_REJECTED_WITH_PHRASE && !positivePhrases.has(p) && !already.has(p))
    .map(([phrase, leads]) => ({ phrase, rejected: leads }));
  // A two word phrase is redundant when one of its words already qualifies on its own.
  const single = new Set(qualifying.filter((q) => !q.phrase.includes(" ")).map((q) => q.phrase));
  return qualifying
    .filter((q) => !q.phrase.includes(" ") || !q.phrase.split(" ").some((w) => single.has(w)))
    .sort((a, b) => b.rejected.length - a.rejected.length || a.phrase.localeCompare(b.phrase))
    .slice(0, MAX_EXCLUDES);
}

function failedMustIds(lead: Lead): string[] {
  return (lead.score?.rules ?? []).filter((r) => r.kind === "must" && !r.matched).map((r) => r.ruleId);
}

export function tune(leads: Lead[], seen: SeenEntry[], pipeline: Pipeline, yamlText: string, file: string): TuneProposal {
  const own = leads.filter((l) => l.pipeline === pipeline.name);
  const decided = own.map((lead) => ({ lead, decision: humanDecision(lead, seen) }));
  const positive = decided.filter((d) => d.decision === "positive").map((d) => d.lead);
  const negative = decided.filter((d) => d.decision === "negative").map((d) => d.lead);

  assertParses(yamlText, file);
  let proposedYaml = yamlText;

  const changes: TuneChange[] = [];
  const takenIds = new Set([...pipeline.criteria.must, ...pipeline.criteria.exclude, ...pipeline.criteria.prefer].map((r) => r.id));

  // (a) title phrases the human keeps rejecting and never approves.
  for (const { phrase, rejected } of proposeExcludes(negative, positive, pipeline)) {
    let id = `exclude-${slug(phrase)}`;
    for (let i = 2; takenIds.has(id); i++) id = `exclude-${slug(phrase)}-${i}`;
    takenIds.add(id);
    proposedYaml = addExcludeRule(proposedYaml, {
      id,
      description: `Proposed by scout tune: you rejected ${rejected.length} leads with "${phrase}" in the title.`,
      field: "title",
      any: [phrase],
    });
    changes.push({
      kind: "add-exclude",
      detail: `Add exclude rule "${id}" matching "${phrase}" in the title`,
      evidence: `${rejected.length} rejected leads have "${phrase}" in the title (${examples(rejected)}); none of the ${positive.length} approved or applied leads do`,
    });
  }

  // (b) must rules that keep blocking leads the human approved anyway.
  const nearMisses = own.filter((l) => l.score?.classification === "near-miss");
  const byRule = new Map<string, { approved: Lead[]; total: number }>();
  for (const lead of nearMisses) {
    const approved = positive.includes(lead);
    for (const ruleId of failedMustIds(lead)) {
      const entry = byRule.get(ruleId) ?? { approved: [], total: 0 };
      entry.total++;
      if (approved) entry.approved.push(lead);
      byRule.set(ruleId, entry);
    }
  }
  for (const [ruleId, { approved, total }] of [...byRule].sort(([a], [b]) => a.localeCompare(b))) {
    if (approved.length < MIN_APPROVED_NEAR_MISSES) continue;
    const rule = pipeline.criteria.must.find((r) => r.id === ruleId);
    if (!rule || rule.soft) continue;
    proposedYaml = softenMustRule(proposedYaml, ruleId);
    changes.push({
      kind: "soften-rule",
      detail: `Make must rule "${ruleId}" soft, so failing it caps a lead at stretch instead of making it a near-miss`,
      evidence: `you approved ${approved.length} of ${total} near-misses that only failed "${ruleId}" (${examples(approved)})`,
    });
  }

  // (c) the fit threshold, from how the human treated fits and stretches.
  const fit = pipeline.criteria.thresholds.fit;
  const stretchApproved = positive.filter((l) => l.score?.classification === "stretch");
  const scoredApproved = positive.filter((l) => l.score !== undefined);
  const stretchShare = scoredApproved.length === 0 ? 0 : stretchApproved.length / scoredApproved.length;
  const lowerWanted = scoredApproved.length >= MIN_APPROVED_FOR_THRESHOLD && stretchShare > STRETCH_SHARE_LIMIT;
  const fitsDecided = decided.filter((d) => d.decision && d.lead.score?.classification === "fit");
  const fitsRejected = fitsDecided.filter((d) => d.decision === "negative");
  const fitRejectShare = fitsDecided.length === 0 ? 0 : fitsRejected.length / fitsDecided.length;
  const raiseWanted = fitsDecided.length >= MIN_FITS_DECIDED && fitRejectShare > FIT_REJECT_SHARE_LIMIT;
  // Both signals at once contradict each other, so neither is acted on.
  if (lowerWanted && !raiseWanted) {
    const next = Math.max(pipeline.criteria.thresholds.stretch, fit - THRESHOLD_STEP);
    if (next < fit) {
      proposedYaml = setFitThreshold(proposedYaml, next);
      changes.push({
        kind: "lower-threshold",
        detail: `Lower criteria.thresholds.fit from ${fit} to ${next}`,
        evidence: `${stretchApproved.length} of ${scoredApproved.length} approved leads (${Math.round(stretchShare * 100)}%) scored as stretches (${examples(stretchApproved)})`,
      });
    }
  } else if (raiseWanted && !lowerWanted && fit < 100) {
    const next = Math.min(100, fit + THRESHOLD_STEP);
    proposedYaml = setFitThreshold(proposedYaml, next);
    changes.push({
      kind: "raise-threshold",
      detail: `Raise criteria.thresholds.fit from ${fit} to ${next}`,
      evidence: `you rejected ${fitsRejected.length} of ${fitsDecided.length} leads classed as fits (${Math.round(fitRejectShare * 100)}%) (${examples(fitsRejected.map((d) => d.lead))})`,
    });
  }

  if (changes.length === 0) return { changes, diff: "", proposedYaml: yamlText };
  assertParses(proposedYaml, file);
  return { changes, diff: unifiedDiff(yamlText, proposedYaml, file), proposedYaml };
}
