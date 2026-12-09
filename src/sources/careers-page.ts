// STUB owned by builder "import". Careers-page fallback for companies with no supported ATS.
import type { RawItem, RunContext, SourceResult } from "../types.ts";

/** Fetches a careers page and extracts postings (schema.org JobPosting JSON-LD first, then job-like links). */
export async function fetchCareersPage(
  _url: string,
  _company: string,
  _opts: { ctx: RunContext; sourceId: string },
): Promise<SourceResult> {
  throw new Error("not implemented yet");
}

/** Pure parser used by fetchCareersPage. */
export function parseCareersHtml(
  _html: string,
  _meta: { pageUrl: string; company: string; sourceId: string; fetchedAt: string },
): RawItem[] {
  throw new Error("not implemented yet");
}
