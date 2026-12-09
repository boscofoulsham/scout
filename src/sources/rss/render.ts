// Renders entries as RSS 2.0 or Atom 1.0, for tests and replay fixtures. Output parses back with parseFeed.
import type { FeedEntry } from "./index.ts";

// XML 1.0 forbids most control characters even when escaped, so they are dropped.
// eslint-disable-next-line no-control-regex
const ILLEGAL_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;

function esc(s: string): string {
  return s
    .replace(ILLEGAL_XML, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function rssItem(e: FeedEntry): string {
  const lines = [
    `    <title>${esc(e.title)}</title>`,
    `    <link>${esc(e.link)}</link>`,
    `    <guid isPermaLink="false">${esc(e.id)}</guid>`,
    `    <description>${esc(e.summary)}</description>`,
  ];
  if (e.published) lines.push(`    <pubDate>${new Date(e.published).toUTCString()}</pubDate>`);
  if (e.author) lines.push(`    <dc:creator>${esc(e.author)}</dc:creator>`);
  return `  <item>\n${lines.join("\n")}\n  </item>`;
}

function atomEntry(e: FeedEntry): string {
  const lines = [
    `    <id>${esc(e.id)}</id>`,
    `    <title>${esc(e.title)}</title>`,
    `    <link rel="alternate" href="${esc(e.link)}"/>`,
    `    <summary type="text">${esc(e.summary)}</summary>`,
  ];
  if (e.published) lines.push(`    <published>${esc(e.published)}</published>`);
  if (e.author) lines.push(`    <author><name>${esc(e.author)}</name></author>`);
  return `  <entry>\n${lines.join("\n")}\n  </entry>`;
}

export function renderFeed(
  entries: FeedEntry[],
  opts: { title: string; link: string; format?: "rss" | "atom" },
): string {
  const head = '<?xml version="1.0" encoding="UTF-8"?>\n';
  if (opts.format === "atom") {
    // Atom requires <updated>; the newest entry date keeps the output deterministic.
    const updated = entries.map((e) => e.published).filter((d): d is string => Boolean(d)).sort().pop() ?? "1970-01-01T00:00:00.000Z";
    return (
      `${head}<feed xmlns="http://www.w3.org/2005/Atom">\n` +
      `  <title>${esc(opts.title)}</title>\n` +
      `  <link rel="alternate" href="${esc(opts.link)}"/>\n` +
      `  <id>${esc(opts.link)}</id>\n` +
      `  <updated>${esc(updated)}</updated>\n` +
      entries.map(atomEntry).join("\n") +
      `${entries.length > 0 ? "\n" : ""}</feed>\n`
    );
  }
  return (
    `${head}<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/">\n<channel>\n` +
    `  <title>${esc(opts.title)}</title>\n` +
    `  <link>${esc(opts.link)}</link>\n` +
    `  <description>${esc(opts.title)}</description>\n` +
    entries.map(rssItem).join("\n") +
    `${entries.length > 0 ? "\n" : ""}</channel>\n</rss>\n`
  );
}
