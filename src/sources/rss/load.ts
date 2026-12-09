// Fetch and parse one feed, shared by the role/company feed and the funding-news feed.
// Never throws: every failure becomes a warning.
import type { RunContext } from "../../types.ts";
import { parseFeed, type FeedEntry } from "./parse.ts";

export interface LoadedFeed {
  entries: FeedEntry[];
  warnings: string[];
}

/** Entries at or after `since`. Entries with no date are kept: later dedupe handles repeats. */
export async function loadFeed(
  url: string,
  opts: { ctx: RunContext; sourceId: string; since: Date },
): Promise<LoadedFeed> {
  const fail = (why: string): LoadedFeed => ({ entries: [], warnings: [`${opts.sourceId}: ${why}`] });
  let body: string;
  try {
    const res = await opts.ctx.http.request({
      url,
      headers: { accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8" },
    });
    if (res.status !== 200) return fail(`${url} answered HTTP ${res.status}`);
    body = res.body;
  } catch (err) {
    return fail(`could not fetch ${url}: ${(err as Error).message}`);
  }
  let all: FeedEntry[];
  try {
    all = parseFeed(body);
  } catch (err) {
    return fail(`could not parse ${url}: ${(err as Error).message}`);
  }
  const since = opts.since.getTime();
  const entries = all.filter((e) => !e.published || Date.parse(e.published) >= since);
  return { entries, warnings: [] };
}
