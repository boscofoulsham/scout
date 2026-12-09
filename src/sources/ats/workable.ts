// Workable: GET www.workable.com/api/accounts/{subdomain}?details=true -> { name, jobs: [...] }.
import type { RawItem } from "../../types.ts";
import { capPostings, compact, html, isoDate, isRecord, joinLocations, line, str, textToHtml, toIso } from "./shared.ts";
import type { BoardMeta, ParsedBoard } from "./shared.ts";

export function parseWorkable(body: string, meta: BoardMeta): ParsedBoard {
  const data: unknown = JSON.parse(body);
  if (!isRecord(data) || !Array.isArray(data.jobs)) throw new Error("expected an object with a jobs array");
  const items: RawItem[] = [];
  const { entries, listed } = capPostings(data.jobs);
  for (const j of entries) {
    if (!isRecord(j)) continue;
    const title = line(j.title);
    const url = str(j.url) ?? str(j.shortlink) ?? str(j.application_url);
    if (title === undefined || url === undefined) continue;
    const place = [line(j.city), line(j.state), line(j.country)].filter((p) => p !== undefined);
    const extra = compact({
      department: line(j.department),
      employmentType: line(j.employment_type),
      workplaceType: str(j.workplace_type),
      remote: typeof j.telecommuting === "boolean" ? j.telecommuting : undefined,
    });
    items.push({
      sourceId: meta.sourceId,
      sourceType: "workable",
      externalId: str(j.shortcode) ?? str(j.code),
      url,
      title,
      company: meta.company,
      location: joinLocations([place.length > 0 ? place.join(", ") : undefined]),
      description: html(j.description),
      // published_on is a calendar date; created_at is when the draft was made, so it is only a fallback.
      postedAt: toIso(j.published_on) ?? toIso(j.created_at),
      fetchedAt: meta.fetchedAt,
      ...(extra ? { extra } : {}),
    });
  }
  return { items, listed };
}

/** Splits "City, Region, Country" back into the three fields Workable uses. */
function splitPlace(location: string | undefined): { city?: string; state?: string; country?: string } {
  if (location === undefined) return {};
  const parts = location.split(", ");
  if (parts.length === 1) return { city: location };
  return {
    city: parts[0],
    ...(parts.length > 2 ? { state: parts.slice(1, -1).join(", ") } : {}),
    country: parts[parts.length - 1],
  };
}

export function renderWorkable(board: string, items: RawItem[]): string {
  const jobs = items.map((it) => {
    const x = it.extra ?? {};
    return {
      title: it.title,
      shortcode: it.externalId,
      code: "",
      employment_type: x.employmentType,
      telecommuting: x.remote ?? false,
      department: x.department,
      url: it.url,
      shortlink: it.url,
      application_url: `${it.url.replace(/\/$/, "")}/apply`,
      published_on: it.postedAt === undefined ? undefined : isoDate(it.postedAt),
      created_at: it.postedAt === undefined ? undefined : isoDate(it.postedAt),
      ...splitPlace(it.location),
      workplace_type: x.workplaceType,
      description: it.description === undefined ? undefined : textToHtml(it.description),
    };
  });
  return JSON.stringify({ name: board, description: null, jobs }, null, 2);
}
