// Rules-first scoring and classification. See docs/DESIGN.md "Scoring" for the semantics.
//
// scoreLead is pure and deterministic. scoreWithModel may move the value by at most
// criteria.model.max_adjust and reclassify by the same thresholds; it never touches a reject that
// an exclusion or two failed hard musts decided, and never consults the model for one.

import type { Condition, Criteria } from "../config/schema.ts";
import type { Lead, ModelClient, RuleResult, Score } from "../types.ts";
import { classify, factsFrom, isLockedReject } from "./classify.ts";
import { evalCondition as evaluate, leadExtraction } from "./condition.ts";
import { buildPrompt, DEFAULT_MAX_ADJUST, parseAdjustment } from "./model.ts";

export { buildPrompt, firstJsonObject, parseAdjustment } from "./model.ts";
export { compileRegex, phrasePattern } from "./match.ts";

/** Evaluates one condition against a lead. reason quotes what matched or says what was missing. */
export function evalCondition(cond: Condition, lead: Lead): { matched: boolean; reason: string } {
  return evaluate(cond, lead);
}

/** Deterministic score and classification. See docs/DESIGN.md "Scoring" for the exact semantics. */
export function scoreLead(lead: Lead, criteria: Criteria): Score {
  const subject: Lead = lead.extraction ? lead : { ...lead, extraction: leadExtraction(lead) };
  const totalWeight = criteria.prefer.reduce((sum, r) => sum + r.weight, 0);
  const share = (w: number) => (totalWeight > 0 ? Math.round((w / totalWeight) * 1000) / 10 : 0);

  const results: RuleResult[] = [];
  for (const rule of criteria.must) {
    const r = evaluate(rule.when, subject);
    results.push({ ruleId: rule.id, kind: "must", matched: r.matched, points: 0, reason: r.reason });
  }
  for (const rule of criteria.exclude) {
    const r = evaluate(rule.when, subject);
    results.push({ ruleId: rule.id, kind: "exclude", matched: r.matched, points: 0, reason: r.reason });
  }
  let matchedWeight = 0;
  for (const rule of criteria.prefer) {
    const r = evaluate(rule.when, subject);
    if (r.matched) matchedWeight += rule.weight;
    // points: this rule's share of the 0-100 value, to one decimal place.
    results.push({ ruleId: rule.id, kind: "prefer", matched: r.matched, points: r.matched ? share(rule.weight) : 0, reason: r.reason });
  }

  const value = totalWeight > 0 ? Math.round((matchedWeight / totalWeight) * 100) : 100;
  const { classification, summary } = classify(value, factsFrom(results, criteria), criteria.thresholds);
  return { value, classification, summary, rules: results, method: "rules" };
}

/** Optional: lets a model move the rules score by at most criteria.model.max_adjust. Never changes a reject caused by an exclusion. */
export async function scoreWithModel(lead: Lead, criteria: Criteria, rules: Score, model: ModelClient): Promise<Score> {
  const facts = factsFrom(rules.rules, criteria);
  if (isLockedReject(facts)) return rules;
  const maxAdjust = criteria.model?.max_adjust ?? DEFAULT_MAX_ADJUST;
  const { system, prompt } = buildPrompt(lead, criteria, rules, maxAdjust);

  let output: string;
  try {
    output = await model.complete(prompt, { system, maxTokens: 1024 });
  } catch {
    return { ...rules, summary: `${rules.summary} (model call failed, rules score kept)` };
  }
  const adj = parseAdjustment(output, maxAdjust);
  if (!adj) return { ...rules, summary: `${rules.summary} (model output ignored: no valid {"adjust", "reason"} JSON)` };

  const value = Math.max(0, Math.min(100, rules.value + adj.adjust));
  const { classification, summary } = classify(value, facts, criteria.thresholds);
  const signed = adj.adjust > 0 ? `+${adj.adjust}` : String(adj.adjust);
  return {
    value,
    classification,
    summary: `${summary}; model ${signed} from ${rules.value}: ${adj.reason}`,
    rules: rules.rules,
    method: "rules+model",
  };
}
