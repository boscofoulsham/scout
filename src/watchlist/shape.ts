// Does a response body look like a given vendor's board feed? Used to reject guessed slugs and stale boards.
import type { BoardAts } from "../sources/ats/endpoints.ts";
import type { HttpResponse } from "../types.ts";

function parseJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** First element name of an XML document, ignoring the declaration, comments and a BOM. */
function rootElement(body: string): string | null {
  const m = /^\uFEFF?\s*(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<([A-Za-z][\w:.-]*)/.exec(body.slice(0, 4000));
  return m?.[1] ?? null;
}

/**
 * True when the response is a 200 whose body has the vendor's top-level structure. An empty board
 * still passes (a company can have no open roles); an HTML error page or a JSON error object does not.
 */
export function isValidBoard(ats: BoardAts, res: HttpResponse): boolean {
  if (res.status !== 200) return false;
  switch (ats) {
    case "ashby":
    case "greenhouse":
    case "workable": {
      const json = parseJson(res.body);
      return isRecord(json) && Array.isArray(json.jobs);
    }
    case "recruitee": {
      const json = parseJson(res.body);
      return isRecord(json) && Array.isArray(json.offers);
    }
    case "lever":
      return Array.isArray(parseJson(res.body));
    case "personio":
      return rootElement(res.body) === "workzag-jobs";
    case "teamtailor":
      return rootElement(res.body) === "rss";
  }
}
