// Lever: GET api.lever.co/v0/postings/{site}?mode=json -> a top-level array of postings.
import type { RawItem } from "../../types.ts";
import { capPostings, compact, html, isRecord, joinLocations, line, plain, salarySummary, str, textToHtml, toIso } from "./shared.ts";
import type { BoardMeta, ParsedBoard } from "./shared.ts";

/** Lever's description is split in three: the opening, named lists (responsibilities and so on) and a closing part. */
function describe(p: Record<string, unknown>): string | undefined {
  const parts: Array<string | undefined> = [plain(p.descriptionPlain) ?? html(p.description)];
  if (Array.isArray(p.lists)) {
    for (const l of p.lists) {
      if (!isRecord(l)) continue;
      const heading = line(l.text);
      const body = html(l.content);
      parts.push([heading, body].filter((s) => s !== undefined).join("\n") || undefined);
    }
  }
  parts.push(plain(p.additionalPlain) ?? html(p.additional));
  const text = parts.filter((s) => s !== undefined).join("\n\n");
  return text === "" ? undefined : text;
}

function compensation(p: Record<string, unknown>): string | undefined {
  const r = p.salaryRange;
  if (isRecord(r)) {
    const s = salarySummary(r.min, r.max, r.currency, str(r.interval)?.replace(/^per-|-(salary|wage)$/g, ""));
    if (s !== undefined) return s;
  }
  return line(p.salaryDescriptionPlain);
}

export function parseLever(body: string, meta: BoardMeta): ParsedBoard {
  const data: unknown = JSON.parse(body);
  if (!Array.isArray(data)) throw new Error("expected a top-level array of postings");
  const items: RawItem[] = [];
  const { entries, listed } = capPostings(data);
  for (const p of entries) {
    if (!isRecord(p)) continue;
    const title = line(p.text);
    const url = str(p.hostedUrl) ?? str(p.applyUrl);
    if (title === undefined || url === undefined) continue;
    const cat = isRecord(p.categories) ? p.categories : {};
    const all = Array.isArray(cat.allLocations) ? cat.allLocations.map(line) : [];
    const extra = compact({
      department: line(cat.department),
      team: line(cat.team),
      employmentType: line(cat.commitment),
      workplaceType: str(p.workplaceType),
      remote: str(p.workplaceType) === undefined ? undefined : str(p.workplaceType) === "remote",
      compensation: compensation(p),
    });
    items.push({
      sourceId: meta.sourceId,
      sourceType: "lever",
      externalId: str(p.id),
      url,
      title,
      company: meta.company,
      location: joinLocations([line(cat.location), ...all]),
      description: describe(p),
      postedAt: toIso(p.createdAt),
      fetchedAt: meta.fetchedAt,
      ...(extra ? { extra } : {}),
    });
  }
  return { items, listed };
}

export function renderLever(items: RawItem[]): string {
  const postings = items.map((it) => {
    const x = it.extra ?? {};
    return {
      id: it.externalId,
      text: it.title,
      categories: {
        commitment: x.employmentType,
        department: x.department,
        location: it.location,
        team: x.team,
        allLocations: it.location === undefined ? [] : [it.location],
      },
      workplaceType: x.workplaceType,
      opening: "",
      openingPlain: "",
      description: it.description === undefined ? undefined : textToHtml(it.description),
      descriptionPlain: it.description,
      lists: [],
      additional: "",
      additionalPlain: "",
      hostedUrl: it.url,
      applyUrl: `${it.url.replace(/\/$/, "")}/apply`,
      createdAt: it.postedAt === undefined ? undefined : Date.parse(it.postedAt),
      salaryDescriptionPlain: x.compensation,
    };
  });
  return JSON.stringify(postings, null, 2);
}
