// Merges the YAML watchlist with the cached one and fills in boards that are not known yet.
import type { WatchEntry } from "../config/schema.ts";
import type { RunContext, WatchCompany } from "../types.ts";
import { clip, singleLine } from "../util/text.ts";
import { cleanDomain, companyNameKey, discoverWithTrace } from "./discover.ts";
import type { DiscoveryTrace } from "./discover.ts";

/** A company whose board could not be found is looked for again after this many days, not every run. */
export const DISCOVERY_RETRY_DAYS = 7;
const DAY_MS = 86_400_000;

/** Keys a company can be matched on: its domain and its name, kept apart so they cannot collide. */
export function companyKeys(c: { name: string; domain?: string }): string[] {
  const d = cleanDomain(c.domain);
  const n = companyNameKey(c.name);
  return [...(d ? [`d:${d}`] : []), ...(n ? [`n:${n}`] : [])];
}

function hasBoard(c: WatchCompany): boolean {
  return c.ats === "careers-page" ? Boolean(c.careersUrl) : Boolean(c.ats && c.boardId);
}

const day = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

/** "could not reach a.example (reason)", naming how many other hosts also failed. */
function unreachable(failures: DiscoveryTrace["failures"]): string {
  const hosts = [...new Set(failures.map((f) => hostOf(f.url)))];
  const others = hosts.length - 1;
  const reason = clip(singleLine(failures[0]?.reason ?? "no answer"), 160);
  return `could not reach ${hosts[0] ?? "any URL"}${others > 0 ? ` or ${others} other host${others === 1 ? "" : "s"}` : ""} (${reason})`;
}

/** Drops undefined fields so cached JSON stays tidy and equality checks in tests are simple. */
function compact(c: WatchCompany): WatchCompany {
  return Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined)) as unknown as WatchCompany;
}

/**
 * Merges config entries with cached companies, discovering boards that are not cached yet.
 * Config entries win on identity and origin; cached boards are reused without any request.
 * Signal-origin cache entries keep their status; an approved one with no board gets discovery
 * like a config entry would, because nothing else will ever give it a board. retryNow searches
 * again for companies still inside their DISCOVERY_RETRY_DAYS wait (for an explicit request).
 */
export async function syncWatchlist(
  entries: WatchEntry[],
  cached: WatchCompany[],
  ctx: RunContext,
  opts: { retryNow?: boolean } = {},
): Promise<{ companies: WatchCompany[]; warnings: string[] }> {
  const byKey = new Map<string, WatchCompany>();
  for (const c of cached) for (const k of companyKeys(c)) if (!byKey.has(k)) byKey.set(k, c);

  const companies: WatchCompany[] = [];
  const warnings: string[] = [];
  const used = new Set<WatchCompany>();
  const seen = new Set<string>();

  /**
   * Reuses a cached board or discovers one. A failed discovery leaves the company boardless and
   * active. When discovery ran and found nothing, the company is not searched again for
   * DISCOVERY_RETRY_DAYS (each search costs up to 20 requests); when nothing answered at all, the
   * search says nothing about the company, so it runs again next time.
   */
  async function withBoard(c: WatchCompany): Promise<WatchCompany> {
    if (hasBoard(c)) return c;
    const now = ctx.now();
    const last = c.lastDiscoveryAt ? Date.parse(c.lastDiscoveryAt) : NaN;
    const waiting = Number.isFinite(last) && last <= now.getTime() && now.getTime() < last + DISCOVERY_RETRY_DAYS * DAY_MS;
    if (waiting && !opts.retryNow) {
      warnings.push(`${c.name}: no board found on ${day(last)}; will retry after ${day(last + DISCOVERY_RETRY_DAYS * DAY_MS)}`);
      return c;
    }
    const { found, tried, failures } = await discoverWithTrace({ name: c.name, domain: c.domain, careersUrl: c.careersUrl }, ctx);
    if (!found) {
      if (tried.length > 0 && failures.length === tried.length) {
        warnings.push(`${c.name}: ${unreachable(failures)}; will try to find its board again next run`);
        return c;
      }
      const failed = failures.length > 0 ? `, ${failures.length} with no answer: ${unreachable(failures)}` : "";
      warnings.push(`${c.name}: no board found; tried ${tried.length} URLs${failed}; will retry after ${day(now.getTime() + DISCOVERY_RETRY_DAYS * DAY_MS)}`);
      return { ...c, lastDiscoveryAt: now.toISOString() };
    }
    ctx.log(`watchlist: ${c.name} -> ${found.ats}${found.board ? `:${found.board}` : ""}`);
    return {
      ...c,
      ats: found.ats,
      boardId: found.board,
      careersUrl: found.careersUrl ?? c.careersUrl,
      discoveredAt: now.toISOString(),
      lastDiscoveryAt: undefined,
    };
  }

  for (const e of entries) {
    const keys = companyKeys({ name: e.name, domain: e.domain });
    if (keys.some((k) => seen.has(k))) continue; // the same company listed twice in the YAML
    keys.forEach((k) => seen.add(k));
    const existing = keys.map((k) => byKey.get(k)).find((c) => c !== undefined);
    if (existing) used.add(existing);

    const domain = e.domain ?? existing?.domain;
    const careersUrl = e.careers_url ?? existing?.careersUrl;
    // A new domain or careers URL is new evidence, so a company still waiting to be retried is searched again now.
    const sameLeads = existing !== undefined && domain === existing.domain && careersUrl === existing.careersUrl;
    const configured: WatchCompany = {
      name: e.name,
      domain,
      careersUrl,
      origin: "config",
      status: "active",
      discoveredAt: existing?.discoveredAt,
      lastDiscoveryAt: sameLeads ? existing.lastDiscoveryAt : undefined,
      lastPolledAt: existing?.lastPolledAt,
    };
    if (e.ats && (e.board || (e.ats === "careers-page" && configured.careersUrl))) {
      // The user named the board: trust it and skip discovery.
      companies.push(compact({ ...configured, ats: e.ats, boardId: e.board }));
    } else if (existing && hasBoard(existing)) {
      companies.push(compact({ ...configured, ats: existing.ats, boardId: existing.boardId }));
    } else {
      companies.push(compact(await withBoard(configured)));
    }
  }

  for (const c of cached) {
    if (c.origin !== "signal" || used.has(c)) continue;
    const keys = companyKeys(c);
    if (keys.some((k) => seen.has(k))) continue; // already covered by a config entry or an earlier cached one
    keys.forEach((k) => seen.add(k));
    companies.push(compact(c.status === "active" ? await withBoard(c) : c));
  }

  return { companies, warnings };
}
