// Classification and summary lines, shared by rules-only and model-adjusted scoring.
// Order and thresholds follow docs/DESIGN.md "Scoring" exactly.

import type { Criteria } from "../config/schema.ts";
import type { Classification, RuleResult } from "../types.ts";
import { clip } from "../util/text.ts";

const MAX_SUMMARY = 240;

/** The rule outcomes that decide a classification. */
export interface Facts {
  excluded: RuleResult[];
  hardFails: RuleResult[];
  softFails: RuleResult[];
  matchedPrefers: RuleResult[];
  hasPrefers: boolean;
}

export function factsFrom(results: RuleResult[], criteria: Criteria): Facts {
  const soft = new Set(criteria.must.filter((m) => m.soft).map((m) => m.id));
  const failedMusts = results.filter((r) => r.kind === "must" && !r.matched);
  return {
    excluded: results.filter((r) => r.kind === "exclude" && r.matched),
    hardFails: failedMusts.filter((r) => !soft.has(r.ruleId)),
    softFails: failedMusts.filter((r) => soft.has(r.ruleId)),
    matchedPrefers: results.filter((r) => r.kind === "prefer" && r.matched),
    hasPrefers: results.some((r) => r.kind === "prefer"),
  };
}

/** Exclusions and two or more failed hard musts decide alone: no score or model can move them. */
export function isLockedReject(f: Facts): boolean {
  return f.excluded.length > 0 || f.hardFails.length >= 2;
}

const named = (r: RuleResult): string => `"${r.ruleId}" (${r.reason})`;

function preferText(f: Facts): string {
  if (!f.hasPrefers) return "meets every must";
  if (f.matchedPrefers.length === 0) return "matched no prefer rules";
  return `matched prefer ${f.matchedPrefers.map((r) => `"${r.ruleId}"`).join(", ")}`;
}

export function classify(
  value: number,
  f: Facts,
  t: Criteria["thresholds"],
): { classification: Classification; summary: string } {
  const out = (classification: Classification, summary: string) => ({ classification, summary: clip(summary, MAX_SUMMARY) });
  const first = f.excluded[0];
  if (first) return out("reject", `reject: excluded by ${named(first)}`);
  if (f.hardFails.length >= 2) {
    return out("reject", `reject: fails ${f.hardFails.length} musts: ${f.hardFails.map(named).join(", ")}`);
  }
  const fail = f.hardFails[0];
  if (fail) {
    return value >= t.near_miss
      ? out("near-miss", `near-miss: fails must ${named(fail)}`)
      : out("reject", `reject: fails must ${named(fail)} and scores ${value}/100, below near-miss ${t.near_miss}`);
  }
  const soft = f.softFails[0];
  if (value >= t.fit && soft) return out("stretch", `stretch: ${value}/100, capped by soft must ${named(soft)}`);
  if (value >= t.fit) return out("fit", `fit: ${value}/100, ${preferText(f)}`);
  if (value >= t.stretch) return out("stretch", `stretch: ${value}/100, ${preferText(f)}`);
  return out("reject", `reject: weak match, ${value}/100 is below stretch ${t.stretch}`);
}
