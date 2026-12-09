// RSS 2.0 and Atom feeds as a source of roles or organisations.
import type { RawItem, RunContext, SourceResult } from "../../types.ts";
import { htmlToText, tidy } from "../../util/text.ts";
import { organisationFromHeadline } from "./funding.ts";
import { loadFeed } from "./load.ts";

export { parseFeed, type FeedEntry } from "./parse.ts";

const MAX_COMPANY_CHARS = 80;

/**
 * Company named in a job-feed title. Three common shapes:
 * "Company is hiring a Title", "Company: Title" and "Title at Company".
 */
export function companyFromRoleTitle(title: string): string | undefined {
  const t = title.trim();
  const patterns = [
    /^(.{1,80}?)\s+is\s+hiring\s+(?:an?\s+|the\s+)?.+$/i,
    /^([^:]{1,80}):\s+.+$/,
    /^.+\s+at\s+(.{1,80})$/i,
  ];
  for (const re of patterns) {
    const name = re.exec(t)?.[1]?.trim();
    if (name && name.length <= MAX_COMPANY_CHARS) return name;
  }
  return undefined;
}

/** Removes the company from a role headline when the feed wrote it into the title. */
export function roleTitleWithoutCompany(headline: string, company: string): string {
  const c = company.trim();
  if (!c || c === "unknown") return headline;
  const lower = headline.toLowerCase();
  const name = c.toLowerCase();
  const forms = [` at ${name}`, `${name}: `, `${name} is hiring `];
  for (const f of forms) {
    if (f.startsWith(" at ") && lower.endsWith(f)) return headline.slice(0, headline.length - f.length).trim();
    if (!f.startsWith(" at ") && lower.startsWith(f)) {
      return headline.slice(f.length).replace(/^(?:an?|the)\s+/i, "").trim() || headline;
    }
  }
  return headline;
}

/** Fetches a feed and returns entries published at or after since as RawItems. */
export async function fetchFeed(
  url: string,
  opts: { ctx: RunContext; sourceId: string; since: Date; itemKind: "role" | "company"; company?: string },
): Promise<SourceResult> {
  const { entries, warnings } = await loadFeed(url, opts);
  const fetchedAt = opts.ctx.now().toISOString();
  const items: RawItem[] = [];
  for (const entry of entries) {
    const headline = tidy(htmlToText(entry.title));
    if (!headline || !entry.link) {
      warnings.push(`${opts.sourceId}: skipped an entry with no ${headline ? "link" : "title"} (${entry.id})`);
      continue;
    }
    const description = htmlToText(entry.summary);
    const org =
      opts.itemKind === "company"
        ? organisationFromHeadline(headline)
        : (opts.company ?? companyFromRoleTitle(headline) ?? "unknown");
    // "Product Analyst at Kestrel Health" -> title "Product Analyst", so dedupe can match the ATS posting.
    const roleTitle = opts.itemKind === "role" ? roleTitleWithoutCompany(headline, org) : headline;
    items.push({
      sourceId: opts.sourceId,
      sourceType: "rss",
      externalId: entry.id,
      url: entry.link,
      // Company feeds keep the headline as the title: it is what criteria and the digest need to read.
      title: roleTitle,
      company: org,
      ...(description ? { description } : {}),
      ...(entry.published ? { postedAt: entry.published } : {}),
      fetchedAt,
      extra: {
        ...(opts.itemKind === "company" ? { headline } : {}),
        ...(entry.author ? { author: entry.author } : {}),
      },
    });
  }
  return { items, signals: [], warnings };
}
