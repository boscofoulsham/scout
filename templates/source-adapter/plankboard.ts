// Template adapter for a made-up vendor, "Plankboard". Copy it, rename it, and change the field
// names to match the real vendor's response. docs/adding-a-source.md has the steps.
//
//   GET https://plankboard.example/api/boards/{board}/roles -> { "roles": [ ... ] }
//
// The same three pieces exist for every real vendor in src/sources/ats/:
//   parse    response body -> ParsedBoard   pure, no network, throws only when the body is unreadable
//   render   RawItem[] -> response body   the inverse, used for round-trip tests and replay fixtures
//   fetch    URL -> SourceResult          never throws: every problem becomes a warning
//
// Imports below point at src/ from this folder. After you copy the file to src/sources/ats/ they
// become "../../types.ts" and "./shared.ts".
import type { RawItem, RunContext, SourceResult } from "../../src/types.ts";
import {
  compact,
  html,
  capPostings,
  isRecord,
  line,
  salarySummary,
  str,
  textToHtml,
  toIso,
} from "../../src/sources/ats/shared.ts";
import type { BoardMeta, ParsedBoard } from "../../src/sources/ats/shared.ts";

export function plankboardUrl(board: string): string {
  return `https://plankboard.example/api/boards/${encodeURIComponent(board)}/roles`;
}

/** Only web links become a lead's URL: the digest links to it and the dedupe key is built from it. */
function webUrl(v: unknown): string | undefined {
  const s = str(v);
  return s !== undefined && /^https?:\/\//i.test(s) ? s : undefined;
}

/**
 * Parses one board response. Everything in it is untrusted text from the web: titles are reduced to
 * one plain line, descriptions go through the HTML stripper, and the number of postings is capped.
 * A posting without a title or a web link is left out. A body that is not JSON, or has the wrong
 * top-level shape, throws; the fetch function below turns that into a warning. `listed` is how many
 * postings the response held before the cap, so a board cut short can be marked partial and never
 * closes leads for postings it did not read.
 */
export function parsePlankboard(body: string, meta: BoardMeta): ParsedBoard {
  const data: unknown = JSON.parse(body);
  if (!isRecord(data) || !Array.isArray(data.roles)) throw new Error("expected an object with a roles array");
  const items: RawItem[] = [];
  const { entries, listed } = capPostings(data.roles);
  for (const role of entries) {
    if (!isRecord(role)) continue;
    const title = line(role.name);
    const url = webUrl(role.link);
    if (title === undefined || url === undefined) continue;
    const pay = isRecord(role.pay) ? role.pay : {};
    const extra = compact({
      team: line(role.team),
      remote: typeof role.remote === "boolean" ? role.remote : undefined,
      compensation: salarySummary(pay.from, pay.to, pay.ccy, pay.per),
    });
    items.push({
      sourceId: meta.sourceId,
      sourceType: "plankboard",
      externalId: str(role.ref),
      url,
      title,
      company: meta.company,
      location: line(role.city),
      description: html(role.body_html),
      postedAt: toIso(role.posted),
      fetchedAt: meta.fetchedAt,
      ...(extra ? { extra } : {}),
    });
  }
  return { items, listed };
}

/** Inverse of salarySummary for "GBP 50,000-60,000 per year". Text that does not fit gives no pay block. */
function parsePay(text: string): Record<string, unknown> | undefined {
  const m = /^([A-Z]{3}) ([\d,.]+)(?:-([\d,.]+))? per (\w+)$/.exec(text);
  if (!m) return undefined;
  const num = (s: string | undefined) => (s === undefined ? undefined : Number(s.replace(/,/g, "")));
  return { from: num(m[2]), to: num(m[3] ?? m[2]), ccy: m[1], per: m[4] };
}

/** Writes items back in Plankboard's format, so tests and replay fixtures can use the real parser. */
export function renderPlankboard(items: RawItem[]): string {
  const roles = items.map((it) => {
    const x = it.extra ?? {};
    return {
      ref: it.externalId,
      name: it.title,
      link: it.url,
      city: it.location,
      remote: x.remote ?? false,
      team: x.team,
      body_html: it.description === undefined ? undefined : textToHtml(it.description),
      posted: it.postedAt,
      pay: typeof x.compensation === "string" ? parsePay(x.compensation) : undefined,
    };
  });
  return JSON.stringify({ roles }, null, 2);
}

/**
 * Fetches one board. ATS boards listed in ATS_ENDPOINTS do not need this: fetchAtsBoard does the
 * same job for them. Keep it only for a source that is not a job board.
 */
export async function fetchPlankboard(
  board: string,
  company: string,
  opts: { ctx: RunContext; sourceId: string },
): Promise<SourceResult> {
  const { ctx, sourceId } = opts;
  const warn = (message: string): SourceResult => ({ items: [], signals: [], warnings: [`${sourceId}: ${message}`] });
  let res;
  try {
    res = await ctx.http.request({ url: plankboardUrl(board) });
  } catch (err) {
    return warn(`could not reach plankboard board ${board}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (res.status === 404) return warn(`board ${board} not found on plankboard`);
  if (res.status !== 200) return warn(`plankboard board ${board} returned HTTP ${res.status}`);
  try {
    const { items } = parsePlankboard(res.body, { board, company, sourceId, fetchedAt: ctx.now().toISOString() });
    return { items, signals: [], warnings: [] };
  } catch (err) {
    return warn(`plankboard board ${board} returned a response that could not be read: ${err instanceof Error ? err.message : String(err)}`);
  }
}
