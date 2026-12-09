// Structured extraction with evidence. Pure and deterministic: no model, no I/O.
// Each field has its own small extractor (pay.ts, equity.ts, experience.ts, workplace.ts,
// company.ts) with its rules documented at the top of the file.

import type { Extraction } from "../types.ts";
import { extractHeadcount, extractStage } from "./company.ts";
import { found, none } from "./evidence.ts";
import { extractEquity } from "./equity.ts";
import { extractYears } from "./experience.ts";
import { extractPay } from "./pay.ts";
import { extractOfficeDays, extractWorkplace } from "./workplace.ts";

/** Upper bound on the text examined, so a pathological page cannot make extraction slow. */
const MAX_TEXT = 100_000;

/**
 * The text examined: the given text, plus the title and location on their own lines when the
 * text does not already contain them ("Remote (UK)" often lives only in the location field).
 * Evidence never spans lines, so every snippet is verbatim from one of the inputs.
 */
function corpus(text: string, opts: { title?: string; location?: string }): string {
  const parts = [text.slice(0, MAX_TEXT)];
  const title = opts.title?.trim();
  const location = opts.location?.trim();
  if (title && !text.includes(title)) parts.unshift(title);
  if (location && !text.includes(location)) parts.push(location);
  return parts.join("\n");
}

/** Pure and deterministic: pulls pay, equity, experience, workplace, office days, stage and headcount from text. */
export function extract(text: string, opts: { title?: string; location?: string } = {}): Extraction {
  const t = corpus(text, opts);
  const pay = extractPay(t);
  const equity = extractEquity(t);
  const years = extractYears(t);
  const officeDays = extractOfficeDays(t);
  const workplace = extractWorkplace(t, officeDays);
  const stage = extractStage(t);
  const headcount = extractHeadcount(t);
  return {
    payMin: pay?.min != null ? found(pay.min, pay.evidence) : none(),
    payMax: pay?.max != null ? found(pay.max, pay.evidence) : none(),
    payCurrency: pay?.currency ? found(pay.currency, pay.evidence) : none(),
    payPeriod: pay?.period ? found(pay.period, pay.evidence) : none(),
    equity: equity ? found(equity.value, equity.evidence) : none(),
    yearsExperience: years ? found(years.value, years.evidence) : none(),
    workplace: workplace ? found(workplace.value, workplace.evidence) : none(),
    officeDaysPerWeek: officeDays ? found(officeDays.value, officeDays.evidence) : none(),
    companyStage: stage ? found(stage.value, stage.evidence) : none(),
    headcount: headcount ? found(headcount.value, headcount.evidence) : none(),
  };
}
