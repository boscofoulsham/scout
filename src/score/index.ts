// STUB owned by builder "score". Rules-first scoring and classification.
import type { Condition, Criteria } from "../config/schema.ts";
import type { Lead, ModelClient, Score } from "../types.ts";

/** Evaluates one condition against a lead. reason quotes what matched or says what was missing. */
export function evalCondition(_cond: Condition, _lead: Lead): { matched: boolean; reason: string } {
  throw new Error("not implemented yet");
}

/** Deterministic score and classification. See docs/DESIGN.md "Scoring" for the exact semantics. */
export function scoreLead(_lead: Lead, _criteria: Criteria): Score {
  throw new Error("not implemented yet");
}

/** Optional: lets a model move the rules score by at most criteria.model.max_adjust. Never changes a reject caused by an exclusion. */
export async function scoreWithModel(_lead: Lead, _criteria: Criteria, _rules: Score, _model: ModelClient): Promise<Score> {
  throw new Error("not implemented yet");
}
