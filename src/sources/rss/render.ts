// STUB owned by builder "feeds". Renders entries as RSS 2.0 (or Atom) XML, for tests and replay fixtures.
import type { FeedEntry } from "./index.ts";

export function renderFeed(_entries: FeedEntry[], _opts: { title: string; link: string; format?: "rss" | "atom" }): string {
  throw new Error("not implemented yet");
}
