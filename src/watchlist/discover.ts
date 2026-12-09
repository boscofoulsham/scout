// Board discovery: evidence first (links and embeds), guesses last, and nothing accepted unverified.
import { ATS_ENDPOINTS, BOARD_ATS } from "../sources/ats/endpoints.ts";
import type { BoardAts } from "../sources/ats/endpoints.ts";
import type { AtsType, HttpResponse, RunContext } from "../types.ts";
import { foldForMatch } from "../util/text.ts";
import { looksLikeJobList } from "./careers.ts";
import { detectAll } from "./detect.ts";
import type { Detected } from "./detect.ts";
import { isValidBoard } from "./shape.ts";

export interface Discovery {
  ats: AtsType;
  board?: string;
  careersUrl?: string;
  /** URLs tried, in order, for the log and for debugging. */
  tried: string[];
}

export interface DiscoverOptions {
  /** Most HTTP requests spent on one company. Default 20. */
  maxRequests?: number;
}

const DEFAULT_MAX_REQUESTS = 20;
const DOMAIN = /^[a-z0-9.-]+\.[a-z]{2,}$/i;
/** Words that end a company name without being part of the brand. */
const LEGAL_SUFFIXES = new Set(["ltd", "limited", "inc", "incorporated", "llc", "plc", "gmbh", "ag", "corp", "corporation", "co", "bv", "sa", "sas", "ab", "oy"]);

/** Lowercased bare domain without a leading "www.", or undefined when it is not a plausible domain. */
export function cleanDomain(domain: string | undefined): string | undefined {
  const d = domain?.trim().toLowerCase().replace(/^www\./, "");
  return d && DOMAIN.test(d) ? d : undefined;
}

/** Folded company name with legal suffixes removed: "Kestrel Health Ltd." -> "kestrel health". */
export function companyNameKey(name: string): string {
  const words = foldForMatch(name).split(" ").filter(Boolean);
  while (words.length > 1 && LEGAL_SUFFIXES.has(words[words.length - 1] ?? "")) words.pop();
  return words.join(" ");
}

/** Likely board ids for a company, most specific first. Guesses only: every one must be verified. */
export function slugGuesses(name: string, domain?: string): string[] {
  const words = companyNameKey(name).split(" ").filter(Boolean);
  const out: string[] = [];
  const d = cleanDomain(domain);
  if (d) out.push(d.split(".")[0] ?? "");
  if (words.length > 0) out.push(words.join(""));
  if (words.length > 1) out.push(words.join("-"));
  if (words.length > 1 && (words[0]?.length ?? 0) >= 4) out.push(words[0] ?? "");
  return [...new Set(out.filter((s) => s.length >= 3))];
}

/** Pages worth fetching for a bare domain, in the order a company is most likely to host jobs. */
export function domainCandidates(domain: string): string[] {
  return [
    `https://${domain}/careers`,
    `https://${domain}/jobs`,
    `https://careers.${domain}/`,
    `https://jobs.${domain}/`,
    `https://${domain}/`,
  ];
}

class Budget {
  readonly tried: string[] = [];
  private readonly max: number;
  private readonly ctx: RunContext;
  constructor(ctx: RunContext, max: number) {
    this.ctx = ctx;
    this.max = max;
  }
  get exhausted(): boolean {
    return this.tried.length >= this.max;
  }
  /** One GET. Null when the cap is reached or the request fails: a dead candidate is not an error. */
  async get(url: string): Promise<HttpResponse | null> {
    if (this.exhausted) return null;
    this.tried.push(url);
    try {
      return await this.ctx.http.request({ url });
    } catch {
      return null;
    }
  }
}

/**
 * Finds a company's board: detect from careers_url or the careers page HTML first; probe likely
 * slugs only as a last resort and accept a probe only when the endpoint answers 200 with a valid
 * board body (never trust a guessed slug). Falls back to "careers-page" when the page lists jobs.
 */
export async function discoverBoard(
  entry: { name: string; domain?: string; careersUrl?: string },
  ctx: RunContext,
  opts: DiscoverOptions = {},
): Promise<Discovery | null> {
  return (await discoverWithTrace(entry, ctx, opts)).found;
}

/** Same as discoverBoard, but also reports the URLs tried when nothing was found (for warnings). */
export async function discoverWithTrace(
  entry: { name: string; domain?: string; careersUrl?: string },
  ctx: RunContext,
  opts: DiscoverOptions = {},
): Promise<{ found: Discovery | null; tried: string[] }> {
  const budget = new Budget(ctx, opts.maxRequests ?? DEFAULT_MAX_REQUESTS);
  const checked = new Set<string>();
  const listPages: Array<{ url: string; html: string }> = [];

  const found = (d: Detected): { found: Discovery; tried: string[] } => ({
    found: { ats: d.ats, board: d.board, tried: budget.tried },
    tried: budget.tried,
  });

  /** Calls the vendor's list endpoint once per board and says whether it answers with a real board. */
  async function verify(d: Detected): Promise<boolean> {
    const key = `${d.ats}:${d.board.toLowerCase()}`;
    if (checked.has(key)) return false;
    checked.add(key);
    const res = await budget.get(ATS_ENDPOINTS[d.ats as BoardAts].listUrl(d.board));
    return res !== null && isValidBoard(d.ats as BoardAts, res);
  }

  async function firstVerified(text: string): Promise<Detected | null> {
    for (const d of detectAll(text)) if (await verify(d)) return d;
    return null;
  }

  /** Fetches a page, looks for a board in its final URL and body, and remembers it if it lists jobs. */
  async function scanPage(url: string): Promise<Detected | null> {
    const res = await budget.get(url);
    if (!res || res.status !== 200) return null;
    if (looksLikeJobList(res.body)) listPages.push({ url, html: res.body });
    return firstVerified(`${res.url}\n${res.body}`);
  }

  // (a) the careers URL: the URL itself first, then the page behind it.
  if (entry.careersUrl) {
    const fromUrl = await firstVerified(entry.careersUrl);
    if (fromUrl) return found(fromUrl);
    const fromPage = await scanPage(entry.careersUrl);
    if (fromPage) return found(fromPage);
  }

  // (b) the company's own site.
  const domain = cleanDomain(entry.domain);
  if (domain) {
    for (const url of domainCandidates(domain)) {
      if (budget.exhausted) break;
      if (url === entry.careersUrl) continue;
      const hit = await scanPage(url);
      if (hit) return found(hit);
    }
  }

  // (c) guesses, each one verified against the vendor's own endpoint.
  for (const slug of slugGuesses(entry.name, domain)) {
    for (const ats of BOARD_ATS) {
      if (budget.exhausted) break;
      if (await verify({ ats, board: slug })) return found({ ats, board: slug });
    }
  }

  // (d) no ATS, but the company's own page lists jobs.
  const page = listPages[0];
  if (page) {
    return { found: { ats: "careers-page", careersUrl: page.url, tried: budget.tried }, tried: budget.tried };
  }
  return { found: null, tried: budget.tried };
}
