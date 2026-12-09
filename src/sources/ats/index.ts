// ATS board adapters: one parser per vendor behind a single fetch and parse entry point.
import type { RawItem, RunContext, SourceResult } from "../../types.ts";
import { parseAshby } from "./ashby.ts";
import { ATS_ENDPOINTS } from "./endpoints.ts";
import type { BoardAts } from "./endpoints.ts";
import { parseGreenhouse } from "./greenhouse.ts";
import { parseLever } from "./lever.ts";
import { parsePersonio } from "./personio.ts";
import { parseRecruitee } from "./recruitee.ts";
import type { BoardMeta } from "./shared.ts";
import { parseTeamtailor } from "./teamtailor.ts";
import { parseWorkable } from "./workable.ts";

const PARSERS: Record<BoardAts, (body: string, meta: BoardMeta) => RawItem[]> = {
  ashby: parseAshby,
  lever: parseLever,
  greenhouse: parseGreenhouse,
  workable: parseWorkable,
  teamtailor: parseTeamtailor,
  recruitee: parseRecruitee,
  personio: parsePersonio,
};

/**
 * Fetches every published posting on one ATS board. ATS boards list what is open now, so
 * there is no since filter here: newness is decided later against the seen list.
 * Never throws for HTTP or parse problems: returns them as warnings.
 */
export async function fetchAtsBoard(
  type: BoardAts,
  board: string,
  company: string,
  opts: { ctx: RunContext; sourceId: string },
): Promise<SourceResult> {
  const { ctx, sourceId } = opts;
  const warn = (message: string): SourceResult => ({ items: [], signals: [], warnings: [`${sourceId}: ${message}`] });
  let res;
  try {
    res = await ctx.http.request({ url: ATS_ENDPOINTS[type].listUrl(board) });
  } catch (err) {
    return warn(`could not reach ${type} board ${board}: ${errorMessage(err)}`);
  }
  if (res.status === 404) return warn(`board ${board} not found on ${type}`);
  if (res.status !== 200) return warn(`${type} board ${board} returned HTTP ${res.status}`);
  try {
    const items = parseAtsResponse(type, res.body, { board, company, sourceId, fetchedAt: ctx.now().toISOString() });
    return { items, signals: [], warnings: [] };
  } catch (err) {
    return warn(`${type} board ${board} returned a response that could not be read: ${errorMessage(err)}`);
  }
}

/**
 * Pure parser for one board response body (JSON, XML or RSS depending on the ATS).
 * Postings without a title or a link are left out. Throws only when the body as a whole is
 * unreadable (not JSON or XML, or the wrong top-level shape); fetchAtsBoard turns that into a warning.
 */
export function parseAtsResponse(type: BoardAts, body: string, meta: BoardMeta): RawItem[] {
  return PARSERS[type](body, meta);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
