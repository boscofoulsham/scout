// Normalisation, canonical ids and cross-source dedupe.
import type { Lead, LeadKind, RawItem, SourceRef } from "../types.ts";
import { clip, tidy } from "../util/text.ts";
import { atsBoardKeyOfId, canonicalId, leadAliases, normaliseUrl, sourceCanonicalId } from "./ids.ts";
import { eventFingerprint, sameEvent } from "./event.ts";
import { companyKey, jaccard, locationsCompatible, seniorityOf, titleTokens } from "./keys.ts";

export { eventFingerprint, firstSentence, fundingRounds, moneyAmounts, sameEvent } from "./event.ts";
export { companyKey, foldPossessives, locationBucket, titleCore, titleKey } from "./keys.ts";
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
    ...(raw.extra && Object.keys(raw.extra).length ? { extra: { ...raw.extra } } : {}),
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

/**
 * Keys a lead's company can be matched on: its stored key (from the domain when there is one) and
 * the key of its name alone, so an item that only names "Kestrel Health" can meet one that also
 * gave kestrelhealth.example.
 */
export function companyMatchKeys(lead: Pick<Lead, "company" | "companyKey">): string[] {
  return [...new Set([lead.companyKey, companyKey(lead.company)])].filter(Boolean);
}

/**
 * Same organisation: when both leads have a domain the domain keys decide, since two companies
 * can share a name but not a domain; otherwise any of their match keys agreeing is enough.
 */
export function sameCompany(a: Lead, b: Lead): boolean {
  if (!a.companyKey || !b.companyKey) return false;
  if (a.companyDomain && b.companyDomain) return a.companyKey === b.companyKey;
  const kb = companyMatchKeys(b);
  return companyMatchKeys(a).some((k) => kb.includes(k));
}

/**
 * Investor and partner leads are organisations found through news, so two items are one lead when
 * they report the same event; roles and prospected companies are found through job titles.
 */
const NEWS_KINDS: ReadonlySet<LeadKind> = new Set<LeadKind>(["investor", "partner"]);

/**
 * Fuzzy identity: same pipeline, kind and company, compatible places, and then
 * - for investor and partner leads, the same event (see sameEvent in event.ts);
 * - otherwise the same role title (or token Jaccard >= 0.8) with the same seniority words.
 */
export function sameOpportunity(a: Lead, b: Lead): boolean {
  if (a.pipeline !== b.pipeline || a.kind !== b.kind) return false;
  if (!sameCompany(a, b)) return false;
  if (!locationsCompatible(a.location, b.location)) return false;
  if (distinctPostingsOnSameBoard(a, b)) return false;
  if (NEWS_KINDS.has(a.kind)) return sameEvent(eventFingerprint(a), eventFingerprint(b));
  const ta = titleTokens(a.title, a.location, a.company);
  const tb = titleTokens(b.title, b.location, b.company);
  if (ta.length === 0 || tb.length === 0) return false;
  if (seniorityOf(ta) !== seniorityOf(tb)) return false;
  return ta.join(" ") === tb.join(" ") || jaccard(ta, tb) >= TITLE_SIMILARITY;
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
    for (const key of companyMatchKeys(l)) {
      const list = byCompany.get(key) ?? [];
      list.push(l);
      byCompany.set(key, list);
    }
  };
  const candidates = (l: Lead): Lead[] => [...new Set(companyMatchKeys(l).flatMap((k) => byCompany.get(k) ?? []))];
  leads.forEach(add);

  const newIds: string[] = [];
  let mergedCount = 0;
  for (const inc of incoming) {
    const exact = leadAliases(inc)
      .map((a) => byAlias.get(a))
      .find((l) => l !== undefined);
    const target = exact ?? candidates(inc).find((l) => sameOpportunity(l, inc));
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
