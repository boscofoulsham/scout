// STUB owned by builder "watchlist". ATS auto-discovery and signal-driven watchlist proposals.
import type { Condition, WatchEntry } from "../config/schema.ts";
import type { AtsType, RunContext, Signal, WatchCompany } from "../types.ts";

export interface Detected {
  ats: AtsType;
  board: string;
}

/** Pure: finds an ATS and board id in a URL or a careers page's HTML. */
export function detectAts(_urlOrHtml: string): Detected | null {
  throw new Error("not implemented yet");
}

export interface Discovery {
  ats: AtsType;
  board?: string;
  careersUrl?: string;
  /** URLs tried, in order, for the log and for debugging. */
  tried: string[];
}

/**
 * Finds a company's board: detect from careers_url or the careers page HTML first; probe likely
 * slugs only as a last resort and accept a probe only when the endpoint answers 200 with a valid
 * board body (never trust a guessed slug). Falls back to "careers-page" when the page lists jobs.
 */
export async function discoverBoard(
  _entry: { name: string; domain?: string; careersUrl?: string },
  _ctx: RunContext,
): Promise<Discovery | null> {
  throw new Error("not implemented yet");
}

/** Merges config entries with cached companies, discovering boards that are not cached yet. */
export async function syncWatchlist(
  _entries: WatchEntry[],
  _cached: WatchCompany[],
  _ctx: RunContext,
): Promise<{ companies: WatchCompany[]; warnings: string[] }> {
  throw new Error("not implemented yet");
}

/** Proposes signal companies not already watched as pending-review entries with reason and source. */
export function proposeFromSignals(
  _signals: Signal[],
  _watched: WatchCompany[],
  _match: Condition | undefined,
  _now: Date,
): WatchCompany[] {
  throw new Error("not implemented yet");
}
