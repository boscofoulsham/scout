// STUB owned by builder "import". CSV and JSON import of leads you already have.
import type { SourceResult } from "../../types.ts";

export interface ImportMapping {
  title: string;
  company: string;
  url: string;
  location?: string;
  description?: string;
  postedAt?: string;
  externalId?: string;
  companyDomain?: string;
}

/** Pure RFC 4180 CSV parser (quoted fields, escaped quotes, CRLF). */
export function parseCsv(_text: string): string[][] {
  throw new Error("not implemented yet");
}

/** Reads a CSV or JSON file (path relative to baseDir) and maps rows to RawItems. Bad rows become warnings. */
export function readImport(
  _cfg: { id: string; type: "csv" | "json"; path: string; mapping: ImportMapping },
  _baseDir: string,
  _fetchedAt: string,
): SourceResult {
  throw new Error("not implemented yet");
}
