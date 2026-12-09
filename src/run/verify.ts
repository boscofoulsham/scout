// Re-verification of open leads: is the role still live?
// Absence from a board that answered is proof; a failed fetch or a network error is not.

import { atsBoardKeyOfId, leadAliases, normaliseUrl, titleCore } from "../dedupe/index.ts";
import type { Lead, RunContext, VerifyResult } from "../types.ts";
import { foldForMatch, htmlToText } from "../util/text.ts";

/** Phrases that mean a posting page is still up but the role is closed. */
export const CLOSED_PHRASES = [
  "no longer accepting applications",
  "this job is no longer available",
  "position has been filled",
  "job not found",
] as const;

export const DEFAULT_MAX_HTTP_CHECKS = 50;

export interface VerifyOptions {
  /** "<family>:<board>" keys of boards fetched without warnings this run. */
  fetchedBoards: Set<string>;
  /** Canonical ids (and aliases) of every item a source returned this run. */
  seenExternalKeys: Set<string>;
  ctx: RunContext;
  /** Boards whose fetch failed this run: their leads are left as they are. */
  failedBoards?: Set<string>;
  /** Most URL checks per run; the leads verified longest ago go first. */
  maxHttpChecks?: number;
}

/** A path or query value that looks like a posting id: 3+ digits, a UUID, or a mixed letter-digit code. */
function isIdLike(segment: string): boolean {
  return (
    /\d{3,}/.test(segment) ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(segment) ||
    (/^[a-z0-9]{6,}$/i.test(segment) && /\d/.test(segment) && /[a-z]/i.test(segment))
  );
}

/** True when the final URL is a different page whose path and query carry no posting id: a careers listing. */
function redirectedToListing(original: string, final: string): boolean {
  if (!final || normaliseUrl(final) === normaliseUrl(original)) return false;
  let u: URL;
  try {
    u = new URL(final);
  } catch {
    return false;
  }
  const parts = [...u.pathname.split("/").filter(Boolean), ...u.searchParams.values()];
  return !parts.some(isIdLike);
}

function pageMentionsTitle(foldedPage: string, lead: Lead): boolean {
  const core = foldForMatch(titleCore(lead.title, lead.location));
  // With nothing to look for, never conclude the role is gone.
  return !core || foldedPage.includes(` ${core} `);
}

function result(lead: Lead, status: VerifyResult["status"], checkedAt: string, detail: string): VerifyResult {
  return { leadId: lead.id, status, checkedAt, detail };
}

async function checkUrl(lead: Lead, ctx: RunContext, checkedAt: string): Promise<VerifyResult> {
  let res;
  try {
    res = await ctx.http.request({ url: lead.url, method: "GET" });
  } catch (err) {
    return result(lead, lead.status, checkedAt, `check failed (${(err as Error).message}); status unchanged`);
  }
  if (res.status === 404 || res.status === 410) return result(lead, "closed", checkedAt, `posting page returned HTTP ${res.status}`);
  if (res.status < 200 || res.status >= 300) {
    return result(lead, lead.status, checkedAt, `posting page returned HTTP ${res.status}; status unchanged`);
  }
  const page = ` ${foldForMatch(htmlToText(res.body))} `;
  const phrase = CLOSED_PHRASES.find((p) => page.includes(` ${foldForMatch(p)} `));
  if (phrase) return result(lead, "closed", checkedAt, `posting page says "${phrase}"`);
  if (redirectedToListing(lead.url, res.url) && !pageMentionsTitle(page, lead)) {
    return result(lead, "closed", checkedAt, `posting URL now redirects to ${res.url}, which does not list the role`);
  }
  return result(lead, "open", checkedAt, "posting page is live");
}

const verifiedAt = (l: Lead): number => (l.lastVerifiedAt ? Date.parse(l.lastVerifiedAt) : -Infinity);

/**
 * Checks open leads. One result per lead decided this run; leads past the HTTP cap get no result,
 * keep their lastVerifiedAt and so go first next run. Never returns "unknown": a lead whose check
 * was inconclusive keeps its status.
 */
export async function verifyLeads(leads: Lead[], opts: VerifyOptions): Promise<VerifyResult[]> {
  const { ctx, fetchedBoards, seenExternalKeys } = opts;
  const failedBoards = opts.failedBoards ?? new Set<string>();
  const checkedAt = ctx.now().toISOString();
  const results: VerifyResult[] = [];
  const toFetch: Lead[] = [];

  for (const lead of leads) {
    if (lead.status !== "open") continue;
    const aliases = leadAliases(lead);
    const atsIds = aliases.filter((a) => atsBoardKeyOfId(a) !== null);
    const boards = [...new Set(atsIds.map(atsBoardKeyOfId).filter((b): b is string => b !== null))];
    // A board that answered is the authority on its postings, ahead of feeds that may lag behind it.
    if (atsIds.some((a) => seenExternalKeys.has(a))) {
      results.push(result(lead, "open", checkedAt, "listed on its board this run"));
      continue;
    }
    const answered = boards.find((b) => fetchedBoards.has(b));
    if (answered) {
      results.push(result(lead, "closed", checkedAt, `no longer listed on ${answered}`));
      continue;
    }
    if (aliases.some((a) => seenExternalKeys.has(a))) {
      results.push(result(lead, "open", checkedAt, "listed by a source this run"));
      continue;
    }
    const failed = boards.find((b) => failedBoards.has(b));
    if (failed) {
      results.push(result(lead, lead.status, checkedAt, `${failed} could not be fetched this run; status unchanged`));
      continue;
    }
    toFetch.push(lead);
  }

  const max = opts.maxHttpChecks ?? DEFAULT_MAX_HTTP_CHECKS;
  toFetch.sort((a, b) => verifiedAt(a) - verifiedAt(b) || a.firstSeenAt.localeCompare(b.firstSeenAt) || a.id.localeCompare(b.id));
  for (const lead of toFetch.slice(0, max)) results.push(await checkUrl(lead, ctx, checkedAt));
  if (toFetch.length > max) ctx.log(`verify: checked ${max} of ${toFetch.length} posting URLs; the rest wait for the next run`);
  return results;
}
