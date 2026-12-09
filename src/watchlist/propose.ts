// Turns funding signals into watchlist proposals that wait for a human.
import type { Condition } from "../config/schema.ts";
import { evalCondition } from "../score/index.ts";
import type { Lead, Signal, WatchCompany } from "../types.ts";
import { clip } from "../util/text.ts";
import { cleanDomain } from "./discover.ts";
import { companyKeys } from "./sync.ts";

export type Matcher = (cond: Condition, lead: Lead) => { matched: boolean; reason: string };

/** The signal dressed as a lead so the pipeline's own condition language can judge it. */
function pseudoLead(s: Signal, nowIso: string): Lead {
  return {
    id: `signal:${s.id}`,
    pipeline: "signals",
    kind: "company",
    title: s.headline,
    company: s.company,
    companyKey: s.company.toLowerCase(),
    companyDomain: cleanDomain(s.companyDomain),
    url: s.url,
    description: s.headline,
    firstSeenAt: nowIso,
    lastSeenAt: nowIso,
    status: "unknown",
    sources: [],
    stage: "found",
    stageHistory: [],
    drafts: [],
    signal: s,
  };
}

function reasonFor(s: Signal, now: Date): string {
  const day = /^\d{4}-\d{2}-\d{2}/.exec(s.at)?.[0] ?? now.toISOString().slice(0, 10);
  return `${clip(s.headline.replace(/\s+/g, " ").trim(), 200)} (${day}, ${s.sourceId})`;
}

/**
 * Proposes funding-signal companies that are not watched yet as pending-review entries.
 * A company counts as watched when its domain or folded name matches any watched entry, whatever
 * its status, so a rejected company is not proposed again. `matcher` is injectable for tests.
 */
export function proposeFromSignals(
  signals: Signal[],
  watched: WatchCompany[],
  match: Condition | undefined,
  now: Date,
  matcher: Matcher = evalCondition,
): WatchCompany[] {
  const known = new Set(watched.flatMap((w) => companyKeys(w)));
  const out: WatchCompany[] = [];
  for (const s of signals) {
    if (s.kind !== "funding" || !s.company.trim()) continue;
    const domain = cleanDomain(s.companyDomain);
    const keys = companyKeys({ name: s.company, domain });
    if (keys.length === 0 || keys.some((k) => known.has(k))) continue;
    if (match && !matcher(match, pseudoLead(s, now.toISOString())).matched) continue;
    keys.forEach((k) => known.add(k)); // dedupes the rest of the batch
    out.push({
      name: s.company.trim(),
      ...(domain ? { domain } : {}),
      origin: "signal",
      status: "pending-review",
      reason: reasonFor(s, now),
      discoveredAt: now.toISOString(),
    });
  }
  return out;
}
