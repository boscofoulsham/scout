// STUB owned by builder "ats". Replace the bodies; keep the exported signatures.
import type { RawItem, RunContext, SourceResult } from "../../types.ts";
import type { BoardAts } from "./endpoints.ts";

/**
 * Fetches every published posting on one ATS board. ATS boards list what is open now, so
 * there is no since filter here: newness is decided later against the seen list.
 * Never throws for HTTP or parse problems: returns them as warnings.
 */
export async function fetchAtsBoard(
  _type: BoardAts,
  _board: string,
  _company: string,
  _opts: { ctx: RunContext; sourceId: string },
): Promise<SourceResult> {
  throw new Error("not implemented yet");
}

/** Pure parser for one board response body (JSON, XML or RSS depending on the ATS). */
export function parseAtsResponse(
  _type: BoardAts,
  _body: string,
  _meta: { board: string; company: string; sourceId: string; fetchedAt: string },
): RawItem[] {
  throw new Error("not implemented yet");
}
