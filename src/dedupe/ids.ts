// Canonical ids: one stable id per opportunity, whichever source reported it.

import { createHash } from "node:crypto";
import { ATS_ENDPOINTS, BOARD_ATS, type BoardAts } from "../sources/ats/endpoints.ts";
import type { Lead, RawItem, SourceRef } from "../types.ts";
import { foldForMatch } from "../util/text.ts";
import { companyKey } from "./keys.ts";

/** sourceType of leads built from signals (funding news and similar): their identity is the company. */
export const SIGNAL_SOURCE_TYPE = "signal";

/** Query parameters that only say where a click came from. */
const TRACKING_PARAMS = new Set(["gh_src", "lever-source", "ref", "source", "gclid", "fbclid"]);

const sha16 = (s: string): string => createHash("sha256").update(s).digest("hex").slice(0, 16);

export function isBoardAts(type: string): type is BoardAts {
  return (BOARD_ATS as readonly string[]).includes(type);
}

/**
 * Normalised URL used for hashing: scheme dropped, host lowercased without "www.", default port,
 * fragment, trailing slash and tracking parameters removed, remaining parameters sorted.
 * Strings that are not http(s) URLs are only trimmed and lowercased.
 */
export function normaliseUrl(raw: string): string {
  const s = raw.trim();
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return s.toLowerCase();
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return s.toLowerCase();
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  // URL already drops the scheme's default port; any port left is meaningful.
  const port = u.port ? `:${u.port}` : "";
  const path = u.pathname.replace(/\/+$/, "");
  const params = [...u.searchParams]
    .filter(([k]) => {
      const key = k.toLowerCase();
      return !key.startsWith("utm_") && !TRACKING_PARAMS.has(key);
    })
    .sort(([ak, av], [bk, bv]) => (ak === bk ? cmp(av, bv) : cmp(ak, bk)));
  const query = params.length ? `?${new URLSearchParams(params).toString()}` : "";
  return `${host}${port}${path}${query}`;
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** "<family>:<board>" as used for board fetch bookkeeping and in ATS canonical ids. */
export function boardKey(family: string, board: string): string {
  return `${family}:${board.toLowerCase()}`;
}

/**
 * The ATS and board a hosted posting URL belongs to (jobs.ashbyhq.com/kestrel-health-demo/...).
 * Only the host and path are matched, and the match must start inside the host, so a path or
 * query that merely mentions an ATS domain is not taken as one.
 */
export function atsBoardFromUrl(url: string): { family: BoardAts; board: string } | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  const target = `${host}${u.pathname}`;
  for (const family of BOARD_ATS) {
    for (const pattern of ATS_ENDPOINTS[family].patterns) {
      const m = pattern.exec(target);
      if (m?.[1] && m.index < host.length) return { family, board: safeDecode(m[1]).toLowerCase() };
    }
  }
  return null;
}

/** The fields an id depends on. A SourceRef plus its lead's company has all of them. */
export interface IdFields {
  sourceType: string;
  url: string;
  externalId?: string;
  company: string;
  companyDomain?: string;
  sourceId?: string;
  title?: string;
}

function idFor(f: IdFields): string {
  if (f.sourceType === SIGNAL_SOURCE_TYPE) return `company:${companyKey(f.company, f.companyDomain)}`;
  const ext = f.externalId?.trim().slice(0, 200);
  // Watchlist items come from an ATS board too; their family is read from the posting URL so the
  // same posting fetched through the watchlist and through a direct ATS source gets one id.
  if (ext && (isBoardAts(f.sourceType) || f.sourceType === "watchlist")) {
    const fromUrl = atsBoardFromUrl(f.url);
    const family = fromUrl?.family ?? (isBoardAts(f.sourceType) ? f.sourceType : undefined);
    const board = fromUrl?.board ?? hostOf(f.url);
    if (family && board) return `${boardKey(family, board)}:${ext}`;
  }
  if (!f.url.trim()) {
    // No URL to hash: fall back to what the source said, so two such items never share an id by accident.
    // Folded and cut so the id is the same before and after normalise tidies the text.
    const parts = [f.sourceId ?? "", f.sourceType, f.company, f.title ?? ""].map((p) => foldForMatch(p.slice(0, 200)));
    return `item:${sha16(parts.join("\n"))}`;
  }
  return `url:${sha16(normaliseUrl(f.url))}`;
}

/**
 * Canonical id: "<ats>:<board>:<postingId>" for ATS postings with an id, "company:<key>" for
 * signal-derived company leads, otherwise "url:" + the first 16 hex of sha256(normalised URL).
 */
export function canonicalId(raw: RawItem): string {
  return idFor(raw);
}

/** "ashby:kestrel-health-demo" for an ATS id, else null. */
export function atsBoardKeyOfId(id: string): string | null {
  const [family, board, ...rest] = id.split(":");
  if (!family || !board || rest.length === 0 || !isBoardAts(family)) return null;
  return `${family}:${board}`;
}

/** Canonical id of one source of a lead, as if that source had reported the lead alone. */
export function sourceCanonicalId(s: SourceRef, lead: Pick<Lead, "company" | "companyDomain" | "title">): string {
  return idFor({ ...s, company: lead.company, companyDomain: lead.companyDomain, title: lead.title });
}

/**
 * Every key this lead answers to: its id, the canonical id of each source, and for ATS sources
 * also the URL hash of the posting page, so a feed entry linking straight to the posting matches.
 */
export function leadAliases(lead: Lead): string[] {
  const out = new Set<string>([lead.id]);
  for (const s of lead.sources) {
    const id = sourceCanonicalId(s, lead);
    out.add(id);
    if (atsBoardKeyOfId(id) && s.url.trim()) out.add(`url:${sha16(normaliseUrl(s.url))}`);
  }
  return [...out];
}
