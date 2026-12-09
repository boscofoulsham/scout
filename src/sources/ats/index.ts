// ATS board adapters: one parser per vendor behind a single fetch and parse entry point.
import type { RawItem, RunContext, SourceResult } from "../../types.ts";
import { parseAshby } from "./ashby.ts";
import { ATS_ENDPOINTS } from "./endpoints.ts";
import type { BoardAts } from "./endpoints.ts";
import { parseGreenhouse } from "./greenhouse.ts";
import { parseLever } from "./lever.ts";
import { parsePersonio } from "./personio.ts";
import { parseRecruitee } from "./recruitee.ts";
import { MAX_POSTINGS } from "./shared.ts";
import type { BoardMeta, ParsedBoard } from "./shared.ts";
import { parseTeamtailor } from "./teamtailor.ts";
import { parseWorkable } from "./workable.ts";

const PARSERS: Record<BoardAts, (body: string, meta: BoardMeta) => ParsedBoard> = {
  ashby: parseAshby,
  lever: parseLever,
  greenhouse: parseGreenhouse,
  workable: parseWorkable,
  teamtailor: parseTeamtailor,
  recruitee: parseRecruitee,
  personio: parsePersonio,
};

/** Most pages read from a paged feed in one run. A board with more is read in part and marked partial. */
export const MAX_PAGES = 20;

/**
 * Fetches every published posting on one ATS board. ATS boards list what is open now, so
 * there is no since filter here: newness is decided later against the seen list.
 * Never throws for HTTP or parse problems: returns them as warnings.
 *
 * A board read only in part (over MAX_POSTINGS, over MAX_PAGES pages, or a later page that failed)
 * returns what it read with `partial: true` and a warning: a posting missing from it may simply
 * not have been read, so the run must not close leads for being absent from it.
 */
export async function fetchAtsBoard(
  type: BoardAts,
  board: string,
  company: string,
  opts: { ctx: RunContext; sourceId: string },
): Promise<SourceResult> {
  const { ctx, sourceId } = opts;
  const endpoint = ATS_ENDPOINTS[type];
  const meta: BoardMeta = { board, company, sourceId, fetchedAt: ctx.now().toISOString() };
  const items: RawItem[] = [];
  const keys = new Set<string>();
  const partial = (why: string): SourceResult => ({
    items,
    signals: [],
    warnings: [`${sourceId}: ${type} board ${board} ${why}; postings missing from it are not treated as closed this run`],
    partial: true,
  });

  const paging = endpoint.paging;
  for (let page = 0; ; page++) {
    const offset = page * (paging?.pageSize ?? 0);
    const url = page > 0 && paging ? paging.pageUrl(board, offset) : endpoint.listUrl(board);
    const got = await fetchPage(type, board, url, meta, ctx);
    if (typeof got === "string") {
      if (page === 0) return { items: [], signals: [], warnings: [`${sourceId}: ${got}`] };
      return partial(`was read only in part: the page at offset ${offset} failed (${got})`);
    }
    let added = 0;
    for (const item of got.items) {
      const key = item.externalId ?? item.url;
      if (keys.has(key)) continue;
      keys.add(key);
      items.push(item);
      added++;
    }
    if (got.listed > MAX_POSTINGS) return partial(`lists more than ${MAX_POSTINGS} postings; read the first ${MAX_POSTINGS}`);
    if (!paging || got.listed < paging.pageSize) return { items, signals: [], warnings: [] };
    // A full page with nothing new means the feed ignored the offset: later pages would repeat it too.
    if (page > 0 && added === 0) return partial(`gave no new postings at offset ${offset}, so only the first ${items.length} were read`);
    if (page + 1 >= MAX_PAGES) return partial(`has more than ${MAX_PAGES} pages of ${paging.pageSize}; read the first ${items.length} postings`);
  }
}

/** One request and parse. Returns the parsed page, or a message saying what went wrong. */
async function fetchPage(type: BoardAts, board: string, url: string, meta: BoardMeta, ctx: RunContext): Promise<ParsedBoard | string> {
  let res;
  try {
    res = await ctx.http.request({ url });
  } catch (err) {
    return `could not reach ${type} board ${board}: ${errorMessage(err)}`;
  }
  if (res.status === 404) return `board ${board} not found on ${type}`;
  if (res.status !== 200) return `${type} board ${board} returned HTTP ${res.status}`;
  try {
    return PARSERS[type](res.body, meta);
  } catch (err) {
    return `${type} board ${board} returned a response that could not be read: ${errorMessage(err)}`;
  }
}

/**
 * Pure parser for one board response body (JSON, XML or RSS depending on the ATS).
 * Postings without a title or a link are left out. Throws only when the body as a whole is
 * unreadable (not JSON or XML, or the wrong top-level shape); fetchAtsBoard turns that into a warning.
 */
export function parseAtsResponse(type: BoardAts, body: string, meta: BoardMeta): RawItem[] {
  return PARSERS[type](body, meta).items;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
