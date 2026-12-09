// Ashby: GET api.ashbyhq.com/posting-api/job-board/{board}?includeCompensation=true -> { jobs: [...] }.
import type { RawItem } from "../../types.ts";
import { capPostings, compact, html, isRecord, joinLocations, line, plain, str, textToHtml, toIso } from "./shared.ts";
import type { BoardMeta, ParsedBoard } from "./shared.ts";

export function parseAshby(body: string, meta: BoardMeta): ParsedBoard {
  const data: unknown = JSON.parse(body);
  if (!isRecord(data) || !Array.isArray(data.jobs)) throw new Error("expected an object with a jobs array");
  const items: RawItem[] = [];
  const { entries, listed } = capPostings(data.jobs);
  for (const job of entries) {
    if (!isRecord(job) || job.isListed === false) continue;
    const title = line(job.title);
    const url = str(job.jobUrl) ?? str(job.applyUrl);
    if (title === undefined || url === undefined) continue;
    const secondary = Array.isArray(job.secondaryLocations)
      ? job.secondaryLocations.map((s) => (isRecord(s) ? line(s.location) : line(s)))
      : [];
    const compensation = isRecord(job.compensation) ? job.compensation : {};
    const extra = compact({
      department: line(job.department),
      team: line(job.team),
      employmentType: str(job.employmentType),
      workplaceType: str(job.workplaceType),
      remote: typeof job.isRemote === "boolean" ? job.isRemote : undefined,
      compensation: line(job.compensationTierSummary) ?? line(compensation.compensationTierSummary),
    });
    items.push({
      sourceId: meta.sourceId,
      sourceType: "ashby",
      externalId: str(job.id) ?? url,
      url,
      title,
      company: meta.company,
      location: joinLocations([line(job.location), ...secondary]),
      description: plain(job.descriptionPlain) ?? html(job.descriptionHtml),
      postedAt: toIso(job.publishedAt),
      fetchedAt: meta.fetchedAt,
      ...(extra ? { extra } : {}),
    });
  }
  return { items, listed };
}

export function renderAshby(items: RawItem[]): string {
  const jobs = items.map((it) => {
    const x = it.extra ?? {};
    return {
      ...(it.externalId && it.externalId !== it.url ? { id: it.externalId } : {}),
      title: it.title,
      department: x.department,
      team: x.team,
      employmentType: x.employmentType,
      location: it.location,
      secondaryLocations: [],
      isListed: true,
      isRemote: x.remote,
      workplaceType: x.workplaceType,
      descriptionHtml: it.description === undefined ? undefined : textToHtml(it.description),
      descriptionPlain: it.description,
      publishedAt: it.postedAt,
      jobUrl: it.url,
      applyUrl: `${it.url.replace(/\/$/, "")}/application`,
      compensation: x.compensation === undefined ? undefined : { compensationTierSummary: x.compensation },
      compensationTierSummary: x.compensation,
    };
  });
  return JSON.stringify({ apiVersion: "1", jobs }, null, 2);
}
