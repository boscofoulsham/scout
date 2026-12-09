// Greenhouse: GET boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true -> { jobs: [...], meta }.
import type { RawItem } from "../../types.ts";
import { decodeEntities } from "../../util/text.ts";
import { capPostings, compact, escapeHtml, html, isRecord, joinLocations, line, str, textToHtml, toIso } from "./shared.ts";
import type { BoardMeta, ParsedBoard } from "./shared.ts";

/** `content` is HTML that Greenhouse has entity-escaped, so it is decoded once and then stripped. */
function content(v: unknown): string | undefined {
  const s = str(v);
  return s === undefined ? undefined : html(decodeEntities(s));
}

function names(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((d) => (isRecord(d) ? line(d.name) : undefined)).filter((n) => n !== undefined);
}

export function parseGreenhouse(body: string, meta: BoardMeta): ParsedBoard {
  const data: unknown = JSON.parse(body);
  if (!isRecord(data) || !Array.isArray(data.jobs)) throw new Error("expected an object with a jobs array");
  const items: RawItem[] = [];
  const { entries, listed } = capPostings(data.jobs);
  for (const j of entries) {
    if (!isRecord(j)) continue;
    const title = line(j.title);
    const url = str(j.absolute_url);
    if (title === undefined || url === undefined) continue;
    const loc = isRecord(j.location) ? line(j.location.name) : line(j.location);
    const offices = names(j.offices);
    const departments = names(j.departments);
    const extra = compact({
      department: departments.length > 0 ? departments.join("; ") : undefined,
      office: offices.length > 0 ? offices.join("; ") : undefined,
    });
    items.push({
      sourceId: meta.sourceId,
      sourceType: "greenhouse",
      externalId: str(j.id),
      url,
      title,
      company: meta.company,
      location: loc ?? joinLocations(offices),
      description: content(j.content),
      postedAt: toIso(j.first_published) ?? toIso(j.updated_at),
      fetchedAt: meta.fetchedAt,
      ...(extra ? { extra } : {}),
    });
  }
  return { items, listed };
}

export function renderGreenhouse(items: RawItem[]): string {
  const jobs = items.map((it) => {
    const x = it.extra ?? {};
    const idNumber = Number(it.externalId);
    return {
      id: it.externalId !== undefined && /^\d+$/.test(it.externalId) ? idNumber : it.externalId,
      internal_job_id: undefined,
      title: it.title,
      updated_at: it.postedAt,
      requisition_id: undefined,
      location: { name: it.location ?? "" },
      absolute_url: it.url,
      language: "en",
      metadata: null,
      content: it.description === undefined ? undefined : escapeHtml(textToHtml(it.description)),
      departments: typeof x.department === "string" ? x.department.split("; ").map((name) => ({ name })) : [],
      offices: typeof x.office === "string" ? x.office.split("; ").map((name) => ({ name })) : [],
    };
  });
  return JSON.stringify({ jobs, meta: { total: jobs.length } }, null, 2);
}
