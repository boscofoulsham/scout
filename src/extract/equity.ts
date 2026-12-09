// Equity: true when the role offers equity or share options, false only when the posting says it
// does not, null when it says nothing. "Diversity, equity and inclusion", "private equity" and
// "equity funding" are about something else and are skipped.

import { after, before, hits, snippet } from "./evidence.ts";

const NEGATIVE = new RegExp(
  [
    String.raw`\bno (?:equity|share options|stock options)\b`,
    String.raw`\bequity is not (?:offered|available|included|part of)`,
    String.raw`\b(?:does not|doesn't|do not|don't|cannot|can't|will not|won't) (?:offer|include|come with|provide|have) (?:any )?(?:equity|share options|stock options)\b`,
    String.raw`\bwithout (?:any )?(?:equity|share options|stock options)\b`,
    String.raw`\bnot (?:eligible for|offering) (?:equity|share options|stock options)\b`,
  ].join("|"),
  "gi",
);

const POSITIVE =
  /\b(?:equity|share options?|stock options?|EMI(?: share)?(?: options?| scheme)?|ESOP|RSUs?|options? (?:package|scheme|pool|plan|grant)s?|share scheme|ownership stake|employee ownership)\b/gi;

const OTHER_SENSE_BEFORE =
  /(?:(?:diversity|inclusion|DE&I|D&I)[\s,&]*(?:and\s*)?|\b(?:private|health|pay|brand|gender|racial|social|digital|home|educational|income|wealth|real|negative)\s+)$/i;
const OTHER_SENSE_AFTER =
  /^\s*,?\s*(?:(?:and|&)\s+(?:inclusion|diversity)|diversity|research|analysts?|markets?|funds?|firms?|investors?|investment|financing|funding|round|raise|crowdfunding|partners|capital|desk|trading|deals?|portfolio)\b/i;

export function extractEquity(text: string): { value: boolean; evidence: string } | null {
  const neg = hits(NEGATIVE, text)[0];
  if (neg) return { value: false, evidence: snippet(text, neg.start, neg.end) };
  for (const h of hits(POSITIVE, text)) {
    if (OTHER_SENSE_BEFORE.test(before(text, h.start, 30))) continue;
    if (OTHER_SENSE_AFTER.test(after(text, h.end, 30))) continue;
    return { value: true, evidence: snippet(text, h.start, h.end) };
  }
  return null;
}
