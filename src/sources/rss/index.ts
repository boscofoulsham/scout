// STUB owned by builder "feeds". RSS 2.0 and Atom.
import type { RunContext, SourceResult } from "../../types.ts";

export interface FeedEntry {
  id: string;
  title: string;
  link: string;
  summary: string;
  published?: string;
  author?: string;
}

/** Pure: parses RSS 2.0 or Atom XML into entries. Throws only on input that is not XML at all. */
export function parseFeed(_xml: string): FeedEntry[] {
  throw new Error("not implemented yet");
}

/** Fetches a feed and returns entries published at or after since as RawItems. */
export async function fetchFeed(
  _url: string,
  _opts: { ctx: RunContext; sourceId: string; since: Date; itemKind: "role" | "company"; company?: string },
): Promise<SourceResult> {
  throw new Error("not implemented yet");
}
