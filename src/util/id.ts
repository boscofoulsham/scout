// Short handles for leads and watchlist entries, so commands like `scout approve 3f9a2c1` are easy to
// type. Canonical ids start with their source ("ashby:kestrel-health-demo:..."), so their first
// characters are shared by many leads; a hash prefix is not. A handle is plain hex, so it is safe to
// print inside a shell command even when the thing it names came from a fetched page.

import { createHash } from "node:crypto";
import { foldForMatch } from "./text.ts";

export const SHORT_ID_LENGTH = 7;

const HANDLE = new RegExp(`^[0-9a-f]{${SHORT_ID_LENGTH}}$`);

export function shortId(id: string): string {
  return createHash("sha256").update(id).digest("hex").slice(0, SHORT_ID_LENGTH);
}

/**
 * Handle for a watchlist entry, from its folded name: the name is what identifies an entry, while a
 * domain can be filled in later by discovery. A name with no Latin letters or digits folds to
 * nothing, so it falls back to the lowercased name to keep such names apart.
 */
export function watchHandle(name: string): string {
  return shortId(`watch:${foldForMatch(name) || name.trim().toLowerCase()}`);
}

/**
 * Watchlist entries that `query` names: an exact name (ignoring case) first, else entries whose
 * handle it is. More than one result means the query is ambiguous; callers decide what to say.
 */
export function findWatchEntries<T extends { name: string }>(entries: T[], query: string): T[] {
  const wanted = query.trim().toLowerCase();
  const byName = entries.filter((e) => e.name.trim().toLowerCase() === wanted);
  if (byName.length > 0 || !HANDLE.test(wanted)) return byName;
  return entries.filter((e) => watchHandle(e.name) === wanted);
}
