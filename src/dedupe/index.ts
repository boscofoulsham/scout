// Normalisation, canonical ids and cross-source dedupe.
import type { Lead, LeadKind, RawItem, SourceRef } from "../types.ts";
import { clip, tidy } from "../util/text.ts";
import { atsBoardKeyOfId, canonicalId, leadAliases, normaliseUrl, sourceCanonicalId } from "./ids.ts";
import { companyKey, jaccard, locationsCompatible, seniorityOf, titleTokens } from "./keys.ts";

export { companyKey, locationBucket, titleCore, titleKey } from "./keys.ts";
export {
  atsBoardFromUrl,
  atsBoardKeyOfId,
  boardKey,
  canonicalId,
  isBoardAts,
  leadAliases,
  normaliseUrl,
  SIGNAL_SOURCE_TYPE,
  sourceCanonicalId,
} from "./ids.ts";

/** Token Jaccard at or above this, with the same company and compatible locations, is the same role. */
export const TITLE_SIMILARITY = 0.8;

// Caps on fetched text kept per lead: sources are untrusted and leads.json should stay readable.
const MAX_TITLE = 300;
const MAX_COMPANY = 200;
const MAX_DESCRIPTION = 50_000;

/** RawItem -> Lead (stage "found", status "open"). */
export function normalise(raw: RawItem, pipeline: string, kind: LeadKind): Lead {
  const url = raw.url.trim();
  const externalId = raw.externalId?.trim();
  const source: SourceRef = {
    sourceId: raw.sourceId,
    sourceType: raw.sourceType,
    url,
    ...(externalId ? { externalId } : {}),
    firstSeenAt: raw.fetchedAt,
    lastSeenAt: raw.fetchedAt,
  };
  const domain = raw.companyDomain?.trim().toLowerCase();
  const location = raw.location ? tidy(raw.location) : "";
  return {
    id: canonicalId({ ...raw, url }),
    pipeline,
    kind,
    title: clip(tidy(raw.title), MAX_TITLE),
    company: clip(tidy(raw.company), MAX_COMPANY),
    companyKey: companyKey(raw.company, domain),
    ...(domain ? { companyDomain: domain } : {}),
    ...(location ? { location } : {}),
    url,
    description: tidy(raw.description ?? "").slice(0, MAX_DESCRIPTION),
    ...(raw.postedAt ? { postedAt: raw.postedAt } : {}),
    firstSeenAt: raw.fetchedAt,
    lastSeenAt: raw.fetchedAt,
    status: "open",
    sources: [source],
    stage: "found",
    stageHistory: [{ stage: "found", at: raw.fetchedAt }],
    drafts: [],
  };
}

const earlier = (a: string, b: string): string => (Date.parse(b) < Date.parse(a) ? b : a);
const later = (a: string, b: string): string => (Date.parse(b) > Date.parse(a) ? b : a);

/** ATS posting ids per board for a lead: { "ashby:kestrel-health-demo" -> {"ashby:kestrel-health-demo:4411"} }. */
function atsIdsByBoard(lead: Lead): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const a of leadAliases(lead)) {
    const board = atsBoardKeyOfId(a);
    if (!board) continue;
    const ids = out.get(board) ?? new Set<string>();
    ids.add(a);
    out.set(board, ids);
  }
  return out;
}

/** Two different posting ids on the same board are two openings, however alike they look. */
function distinctPostingsOnSameBoard(a: Lead, b: Lead): boolean {
  const ib = atsIdsByBoard(b);
  for (const [board, idsA] of atsIdsByBoard(a)) {
    const idsB = ib.get(board);
    if (idsB && ![...idsA].some((id) => idsB.has(id))) return true;
  }
  return false;
}

/** Fuzzy identity: same company, same role title (or token Jaccard >= 0.8), same seniority, compatible places. */
export function sameOpportunity(a: Lead, b: Lead): boolean {
  if (a.pipeline !== b.pipeline || a.kind !== b.kind) return false;
  if (!a.companyKey || a.companyKey !== b.companyKey) return false;
  if (!locationsCompatible(a.location, b.location)) return false;
  const ta = titleTokens(a.title, a.location);
  const tb = titleTokens(b.title, b.location);
  if (ta.length === 0 || tb.length === 0) return false;
  if (seniorityOf(ta) !== seniorityOf(tb)) return false;
  const sameTitle = ta.join(" ") === tb.join(" ") || jaccard(ta, tb) >= TITLE_SIMILARITY;
  return sameTitle && !distinctPostingsOnSameBoard(a, b);
}

/**
 * Folds inc into target in place. Sources are unioned by (sourceId, normalised URL); target keeps
 * its id, title, stage, history, drafts, score and status. Returns true when a new source was added.
 */
function mergeInto(target: Lead, inc: Lead): boolean {
  let added = false;
  for (const s of inc.sources) {
    const key = normaliseUrl(s.url);
    const same = target.sources.find((t) => t.sourceId === s.sourceId && normaliseUrl(t.url) === key);
    if (same) {
      same.firstSeenAt = earlier(same.firstSeenAt, s.firstSeenAt);
      same.lastSeenAt = later(same.lastSeenAt, s.lastSeenAt);
      if (!same.externalId && s.externalId) same.externalId = s.externalId;
    } else {
      target.sources.push({ ...s });
      added = true;
    }
  }
  target.firstSeenAt = earlier(target.firstSeenAt, inc.firstSeenAt);
  target.lastSeenAt = later(target.lastSeenAt, inc.lastSeenAt);
  // The ATS page is the one a human applies through, so it wins over feed or aggregator links.
  const atsSources = target.sources.filter((s) => atsBoardKeyOfId(sourceCanonicalId(s, target)) !== null);
  const firstAts = atsSources[0];
  if (firstAts && !atsSources.some((s) => s.url === target.url)) target.url = firstAts.url;
  if (inc.description.length > target.description.length) target.description = inc.description;
  if (inc.postedAt) target.postedAt = target.postedAt ? earlier(target.postedAt, inc.postedAt) : inc.postedAt;
  if (!target.location && inc.location) target.location = inc.location;
  if (!target.companyDomain && inc.companyDomain) target.companyDomain = inc.companyDomain;
  return added;
}

/**
 * Merges incoming leads into existing ones: exact canonical id (or any alias) first, then the
 * fuzzy rule in sameOpportunity. Inputs are not mutated. newIds lists leads that did not exist
 * before; mergedCount counts incoming leads that added a new source to a lead already known
 * (stored, or earlier in this batch), so re-fetching the same posting from the same source is not counted.
 */
export function dedupe(incoming: Lead[], existing: Lead[]): { leads: Lead[]; newIds: string[]; mergedCount: number } {
  const leads = existing.map((l) => structuredClone(l));
  const existingIds = new Set(existing.map((l) => l.id));
  const byAlias = new Map<string, Lead>();
  const byCompany = new Map<string, Lead[]>();
  const indexAliases = (l: Lead): void => {
    for (const a of leadAliases(l)) if (!byAlias.has(a)) byAlias.set(a, l);
  };
  const add = (l: Lead): void => {
    indexAliases(l);
    if (!l.companyKey) return;
    const list = byCompany.get(l.companyKey) ?? [];
    list.push(l);
    byCompany.set(l.companyKey, list);
  };
  leads.forEach(add);

  const newIds: string[] = [];
  let mergedCount = 0;
  for (const inc of incoming) {
    const exact = leadAliases(inc)
      .map((a) => byAlias.get(a))
      .find((l) => l !== undefined);
    const target = exact ?? (byCompany.get(inc.companyKey) ?? []).find((l) => sameOpportunity(l, inc));
    if (!target) {
      const lead = structuredClone(inc);
      leads.push(lead);
      add(lead);
      if (!existingIds.has(lead.id)) newIds.push(lead.id);
      continue;
    }
    if (mergeInto(target, inc)) mergedCount++;
    indexAliases(target);
  }
  return { leads, newIds, mergedCount };
}
