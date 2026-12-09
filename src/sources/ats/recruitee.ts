// Recruitee: GET {company}.recruitee.com/api/offers/ -> { offers: [...] }.
import type { RawItem } from "../../types.ts";
import { capPostings, compact, html, isRecord, joinLocations, line, salarySummary, str, textToHtml, toIso } from "./shared.ts";
import type { BoardMeta, ParsedBoard } from "./shared.ts";

function offerLocations(o: Record<string, unknown>): Array<string | undefined> {
  if (Array.isArray(o.locations) && o.locations.length > 0) {
    return o.locations.map((l) => {
      if (!isRecord(l)) return undefined;
      return line(l.name) ?? ([line(l.city), line(l.country)].filter((p) => p !== undefined).join(", ") || undefined);
    });
  }
  return [line(o.location)];
}

export function parseRecruitee(body: string, meta: BoardMeta): ParsedBoard {
  const data: unknown = JSON.parse(body);
  if (!isRecord(data) || !Array.isArray(data.offers)) throw new Error("expected an object with an offers array");
  const items: RawItem[] = [];
  const { entries, listed } = capPostings(data.offers);
  for (const o of entries) {
    if (!isRecord(o)) continue;
    const title = line(o.title);
    const url = str(o.careers_url);
    if (title === undefined || url === undefined) continue;
    const salary = isRecord(o.salary) ? o.salary : {};
    const extra = compact({
      department: line(o.department),
      employmentType: str(o.employment_type_code),
      remote: typeof o.remote === "boolean" ? o.remote : undefined,
      compensation: salarySummary(salary.min, salary.max, salary.currency, salary.period),
    });
    // The careers site splits the posting in two; both halves are part of what a candidate reads.
    const description = [html(o.description), html(o.requirements)].filter((s) => s !== undefined).join("\n\n");
    items.push({
      sourceId: meta.sourceId,
      sourceType: "recruitee",
      externalId: str(o.id),
      url,
      title,
      company: meta.company,
      location: joinLocations(offerLocations(o)),
      description: description === "" ? undefined : description,
      postedAt: toIso(o.published_at),
      fetchedAt: meta.fetchedAt,
      ...(extra ? { extra } : {}),
    });
  }
  return { items, listed };
}

/** Recruitee writes "YYYY-MM-DD HH:MM:SS UTC". */
function recruiteeDate(iso: string): string {
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}

/** Inverse of salarySummary, for "GBP 55,000-70,000 per year". Text that does not fit gives no salary block. */
function parseSummary(text: string): Record<string, unknown> | undefined {
  const m = /^([A-Z]{3}) ([\d,.]+)(?:-([\d,.]+))? per (\w+)$/.exec(text);
  if (!m) return undefined;
  const num = (s: string | undefined) => (s === undefined ? undefined : Number(s.replace(/,/g, "")));
  return { min: num(m[2]), max: num(m[3] ?? m[2]), currency: m[1], period: m[4] };
}

export function renderRecruitee(items: RawItem[]): string {
  const offers = items.map((it) => {
    const x = it.extra ?? {};
    const id = it.externalId !== undefined && /^\d+$/.test(it.externalId) ? Number(it.externalId) : it.externalId;
    return {
      id,
      slug: it.url.split("/").filter(Boolean).pop(),
      title: it.title,
      department: x.department,
      employment_type_code: x.employmentType,
      remote: x.remote ?? false,
      description: it.description === undefined ? undefined : textToHtml(it.description),
      requirements: "",
      careers_url: it.url,
      published_at: it.postedAt === undefined ? undefined : recruiteeDate(it.postedAt),
      locations: it.location === undefined ? [] : [{ name: it.location }],
      salary: typeof x.compensation === "string" ? parseSummary(x.compensation) : undefined,
    };
  });
  return JSON.stringify({ offers }, null, 2);
}
