// Merges the YAML watchlist with the cached one and fills in boards that are not known yet.
import type { WatchEntry } from "../config/schema.ts";
import type { RunContext, WatchCompany } from "../types.ts";
import { cleanDomain, companyNameKey, discoverWithTrace } from "./discover.ts";

/** Keys a company can be matched on: its domain and its name, kept apart so they cannot collide. */
export function companyKeys(c: { name: string; domain?: string }): string[] {
  const d = cleanDomain(c.domain);
  const n = companyNameKey(c.name);
  return [...(d ? [`d:${d}`] : []), ...(n ? [`n:${n}`] : [])];
}

function hasBoard(c: WatchCompany): boolean {
  return c.ats === "careers-page" ? Boolean(c.careersUrl) : Boolean(c.ats && c.boardId);
}

/** Drops undefined fields so cached JSON stays tidy and equality checks in tests are simple. */
function compact(c: WatchCompany): WatchCompany {
  return Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined)) as unknown as WatchCompany;
}

/**
 * Merges config entries with cached companies, discovering boards that are not cached yet.
 * Config entries win on identity and origin; cached boards are reused without any request.
 * Signal-origin cache entries keep their status; an approved one with no board gets discovery
 * like a config entry would, because nothing else will ever give it a board.
 */
export async function syncWatchlist(
  entries: WatchEntry[],
  cached: WatchCompany[],
  ctx: RunContext,
): Promise<{ companies: WatchCompany[]; warnings: string[] }> {
  const byKey = new Map<string, WatchCompany>();
  for (const c of cached) for (const k of companyKeys(c)) if (!byKey.has(k)) byKey.set(k, c);

  const companies: WatchCompany[] = [];
  const warnings: string[] = [];
  const used = new Set<WatchCompany>();
  const seen = new Set<string>();

  /** Reuses a cached board or discovers one. A failed discovery leaves the company boardless and active. */
  async function withBoard(c: WatchCompany): Promise<WatchCompany> {
    if (hasBoard(c)) return c;
    const { found, tried } = await discoverWithTrace({ name: c.name, domain: c.domain, careersUrl: c.careersUrl }, ctx);
    if (!found) {
      warnings.push(`${c.name}: no board found; tried ${tried.length} URLs`);
      return c;
    }
    ctx.log(`watchlist: ${c.name} -> ${found.ats}${found.board ? `:${found.board}` : ""}`);
    return {
      ...c,
      ats: found.ats,
      boardId: found.board,
      careersUrl: found.careersUrl ?? c.careersUrl,
      discoveredAt: ctx.now().toISOString(),
    };
  }

  for (const e of entries) {
    const keys = companyKeys({ name: e.name, domain: e.domain });
    if (keys.some((k) => seen.has(k))) continue; // the same company listed twice in the YAML
    keys.forEach((k) => seen.add(k));
    const existing = keys.map((k) => byKey.get(k)).find((c) => c !== undefined);
    if (existing) used.add(existing);

    const configured: WatchCompany = {
      name: e.name,
      domain: e.domain ?? existing?.domain,
      careersUrl: e.careers_url ?? existing?.careersUrl,
      origin: "config",
      status: "active",
      discoveredAt: existing?.discoveredAt,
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
