// Personio: GET {company}.jobs.personio.de/xml -> <workzag-jobs><position>...</position></workzag-jobs>.
import type { RawItem } from "../../types.ts";
import { ATS_ENDPOINTS } from "./endpoints.ts";
import { asList, asRecords, capPostings, compact, escapeHtml, html, isRecord, joinLocations, line, str, textToHtml, toIso } from "./shared.ts";
import type { BoardMeta, ParsedBoard } from "./shared.ts";
import { parseXml } from "./xml.ts";

export function parsePersonio(body: string, meta: BoardMeta): ParsedBoard {
  const doc = parseXml(body, "Personio XML");
  const root = doc["workzag-jobs"];
  if (root === "") return { items: [], listed: 0 };
  if (!isRecord(root)) throw new Error("expected a workzag-jobs document");
  const items: RawItem[] = [];
  const { entries, listed } = capPostings(asRecords(root.position));
  for (const p of entries) {
    const id = str(p.id);
    const title = line(p.name);
    if (id === undefined || title === undefined) continue;
    const sections = asRecords(isRecord(p.jobDescriptions) ? p.jobDescriptions.jobDescription : undefined).map((d) => {
      const heading = line(d.name);
      const text = html(d.value);
      return [heading, text].filter((s) => s !== undefined).join("\n");
    });
    const description = sections.filter((s) => s !== "").join("\n\n");
    const additional = isRecord(p.additionalOffices) ? asList(p.additionalOffices.office) : [];
    const extra = compact({
      department: line(p.department),
      employmentType: line(p.employmentType),
      schedule: line(p.schedule),
      seniority: line(p.seniority),
      category: line(p.recruitingCategory),
      subcompany: line(p.subcompany),
    });
    items.push({
      sourceId: meta.sourceId,
      sourceType: "personio",
      externalId: id,
      // The feed carries no link, so the hosted posting URL is built from the board page and the id.
      url: `${ATS_ENDPOINTS.personio.boardPageUrl(meta.board)}job/${encodeURIComponent(id)}`,
      title,
      company: meta.company,
      location: joinLocations([line(p.office), ...additional.map((o) => line(o))]),
      description: description === "" ? undefined : description,
      postedAt: toIso(p.createdAt),
      fetchedAt: meta.fetchedAt,
      ...(extra ? { extra } : {}),
    });
  }
  return { items, listed };
}

/**
 * The description goes into one unnamed section: real feeds name their sections ("Your tasks"),
 * but the parser turns names into headings, and a round trip must give back the same text.
 */
export function renderPersonio(items: RawItem[]): string {
  const positions = items.map((it, i) => {
    const x = it.extra ?? {};
    const tag = (name: string, v: unknown) => (typeof v === "string" ? `    <${name}>${escapeHtml(v)}</${name}>\n` : "");
    const description = it.description === undefined ? "" : escapeHtml(textToHtml(it.description));
    return (
      "  <position>\n" +
      `    <id>${escapeHtml(it.externalId ?? String(i + 1))}</id>\n` +
      tag("subcompany", x.subcompany) +
      tag("office", it.location) +
      tag("department", x.department) +
      tag("recruitingCategory", x.category) +
      `    <name>${escapeHtml(it.title)}</name>\n` +
      "    <jobDescriptions>\n" +
      `      <jobDescription>\n        <name></name>\n        <value>${description}</value>\n      </jobDescription>\n` +
      "    </jobDescriptions>\n" +
      tag("employmentType", x.employmentType) +
      tag("seniority", x.seniority) +
      tag("schedule", x.schedule) +
      tag("createdAt", it.postedAt) +
      "  </position>\n"
    );
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<workzag-jobs>\n${positions.join("")}</workzag-jobs>\n`;
}
