// Teamtailor: GET {slug}.teamtailor.com/jobs.rss -> RSS 2.0, one <item> per published job.
import type { RawItem } from "../../types.ts";
import { asList, capPostings, compact, escapeHtml, html, isRecord, joinLocations, line, str, textToHtml, toIso } from "./shared.ts";
import type { BoardMeta, ParsedBoard } from "./shared.ts";
import { parseXml } from "./xml.ts";

/** Teamtailor puts job extras in a `tt:` namespace; prefixes are stripped, so these are plain names. */
function locations(item: Record<string, unknown>): Array<string | undefined> {
  const block = item.locations;
  if (isRecord(block)) {
    return asList(block.location).map((l) => {
      if (!isRecord(l)) return line(l);
      return line(l.name) ?? ([line(l.city), line(l.country)].filter((p) => p !== undefined).join(", ") || undefined);
    });
  }
  return [line(item.location)];
}

export function parseTeamtailor(body: string, meta: BoardMeta): ParsedBoard {
  const doc = parseXml(body, "Teamtailor RSS");
  const channel = isRecord(doc.rss) ? doc.rss.channel : undefined;
  if (!isRecord(channel)) throw new Error("expected an rss document with a channel");
  const items: RawItem[] = [];
  const { entries, listed } = capPostings(asList(channel.item));
  for (const it of entries) {
    if (!isRecord(it)) continue;
    const title = line(it.title);
    const url = str(it.link);
    if (title === undefined || url === undefined) continue;
    const status = line(it.remoteStatus);
    const extra = compact({
      department: line(it.department),
      role: line(it.role),
      workplaceType: status,
      remote: status === undefined ? undefined : /^(full|remote)/i.test(status),
    });
    items.push({
      sourceId: meta.sourceId,
      sourceType: "teamtailor",
      externalId: str(it.guid),
      url,
      title,
      company: meta.company,
      location: joinLocations(locations(it)),
      description: html(it.description),
      postedAt: toIso(it.pubDate),
      fetchedAt: meta.fetchedAt,
      ...(extra ? { extra } : {}),
    });
  }
  return { items, listed };
}

export function renderTeamtailor(board: string, items: RawItem[]): string {
  const rows = items.map((it) => {
    const x = it.extra ?? {};
    const tag = (name: string, v: unknown) => (typeof v === "string" ? `      <${name}>${escapeHtml(v)}</${name}>\n` : "");
    return (
      "    <item>\n" +
      `      <title>${escapeHtml(it.title)}</title>\n` +
      `      <description>${it.description === undefined ? "" : escapeHtml(textToHtml(it.description))}</description>\n` +
      (it.postedAt === undefined ? "" : `      <pubDate>${new Date(it.postedAt).toUTCString()}</pubDate>\n`) +
      `      <link>${escapeHtml(it.url)}</link>\n` +
      (it.externalId === undefined ? "" : `      <guid isPermaLink="false">${escapeHtml(it.externalId)}</guid>\n`) +
      tag("tt:department", x.department) +
      tag("tt:role", x.role) +
      tag("remoteStatus", x.workplaceType) +
      (it.location === undefined
        ? ""
        : `      <tt:locations>\n        <tt:location>\n          <tt:name>${escapeHtml(it.location)}</tt:name>\n        </tt:location>\n      </tt:locations>\n`) +
      "    </item>\n"
    );
  });
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<rss version="2.0" xmlns:tt="https://teamtailor.com/locations">\n  <channel>\n' +
    `    <title>${escapeHtml(board)}</title>\n` +
    `    <link>https://${escapeHtml(board)}.teamtailor.com/jobs</link>\n` +
    rows.join("") +
    "  </channel>\n</rss>\n"
  );
}
