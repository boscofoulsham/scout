// CSV and JSON import of leads you already have (a spreadsheet export, a saved search).
// Files are untrusted data: size and row counts are capped, the path may not leave baseDir,
// and every cell is treated as text.
import { readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import type { RawItem, SourceResult } from "../../types.ts";
import { htmlToText, tidy } from "../../util/text.ts";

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

export const MAX_IMPORT_ROWS = 10_000;
export const MAX_IMPORT_BYTES = 20_000_000;

/**
 * Pure RFC 4180 CSV parser: quoted fields, doubled quotes, commas and newlines inside quotes,
 * CRLF, a leading BOM and a trailing newline. Blank lines are skipped. An unterminated quote
 * runs to the end of the input rather than failing.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let fieldStarted = false;
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  const endField = () => {
    row.push(field);
    field = "";
    fieldStarted = false;
  };
  const endRow = () => {
    endField();
    if (!(row.length === 1 && row[0] === "")) rows.push(row);
    row = [];
  };

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"' && !fieldStarted) {
      inQuotes = true;
      fieldStarted = true;
    } else if (c === ",") {
      endField();
    } else if (c === "\r") {
      if (src[i + 1] === "\n") i++;
      endRow();
    } else if (c === "\n") {
      endRow();
    } else {
      field += c;
      fieldStarted = true;
    }
  }
  if (field !== "" || row.length > 0 || fieldStarted) endRow();
  return rows;
}

const empty = (warnings: string[]): SourceResult => ({ items: [], signals: [], warnings });

/** Reads the file only if it stays inside baseDir after symlinks are resolved. */
function readInside(baseDir: string, path: string): { text: string } | { problem: string } {
  const full = resolve(baseDir, path);
  const outside = (p: string, base: string) => {
    const rel = relative(base, p);
    return rel === "" || rel.startsWith("..") || isAbsolute(rel);
  };
  if (outside(full, resolve(baseDir))) return { problem: `path "${path}" is outside the pipeline folder` };
  try {
    const real = realpathSync(full);
    if (outside(real, realpathSync(baseDir))) return { problem: `path "${path}" points outside the pipeline folder` };
    const size = statSync(real).size;
    if (size > MAX_IMPORT_BYTES) return { problem: `file is ${size} bytes, over the ${MAX_IMPORT_BYTES} byte limit` };
    return { text: readFileSync(real, "utf8") };
  } catch (err) {
    return { problem: `cannot read "${path}": ${(err as NodeJS.ErrnoException).code ?? (err as Error).message}` };
  }
}

type Row = Record<string, string>;

function cell(v: unknown): string {
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return "";
}

function toIso(s: string): string | undefined {
  const ms = Date.parse(s);
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}

function bareDomain(s: string): string | undefined {
  const host = s.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").split(/[/?#:]/)[0] ?? "";
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(host) ? host : undefined;
}

function isHttpUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/** One row to a RawItem, or the reason it cannot be one. */
function mapRow(
  row: Row,
  cfg: { id: string; type: "csv" | "json"; mapping: ImportMapping },
  fetchedAt: string,
): { item: RawItem; notes: string[] } | { error: string } {
  const m = cfg.mapping;
  const get = (key: string | undefined) => (key ? tidy(row[key] ?? "") : "");
  const title = get(m.title);
  const company = get(m.company);
  const url = get(m.url);
  const missing = [!title && "title", !company && "company", !url && "url"].filter(Boolean);
  if (missing.length > 0) return { error: `missing ${missing.join(", ")}` };
  if (!isHttpUrl(url)) return { error: `url "${url}" is not an http(s) link` };

  const notes: string[] = [];
  const posted = get(m.postedAt);
  const postedAt = posted ? toIso(posted) : undefined;
  if (posted && !postedAt) notes.push(`date "${posted}" not understood, left blank`);
  const domainText = get(m.companyDomain);
  const companyDomain = domainText ? bareDomain(domainText) : undefined;
  const description = m.description ? htmlToText(row[m.description] ?? "") : "";
  const location = get(m.location);
  const externalId = get(m.externalId);
  return {
    item: {
      sourceId: cfg.id,
      sourceType: cfg.type,
      ...(externalId ? { externalId } : {}),
      url,
      title,
      company,
      ...(companyDomain ? { companyDomain } : {}),
      ...(location ? { location } : {}),
      ...(description ? { description } : {}),
      ...(postedAt ? { postedAt } : {}),
      fetchedAt,
    },
    notes,
  };
}

function csvRows(text: string, mapping: ImportMapping, warnings: string[]): Row[] | null {
  const table = parseCsv(text);
  const header = table[0]?.map((h) => h.trim());
  if (!header) {
    warnings.push("file is empty");
    return null;
  }
  const wanted = Object.values(mapping).filter((v): v is string => typeof v === "string");
  const unknown = wanted.filter((w) => !header.includes(w));
  const required = [mapping.title, mapping.company, mapping.url];
  if (unknown.length > 0) warnings.push(`column(s) not found in the header: ${[...new Set(unknown)].join(", ")}`);
  if (required.some((r) => !header.includes(r))) return null;
  return table.slice(1).map((cells) => Object.fromEntries(header.map((h, i) => [h, cells[i] ?? ""])));
}

function jsonRows(text: string, warnings: string[]): Row[] | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (err) {
    warnings.push(`not valid JSON: ${(err as Error).message}`);
    return null;
  }
  const list = Array.isArray(data) ? data : (data as { items?: unknown } | null)?.items;
  if (!Array.isArray(list)) {
    warnings.push("JSON must be an array of objects, or an object with an items array");
    return null;
  }
  return list.map((entry) =>
    entry && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(Object.entries(entry as Record<string, unknown>).map(([k, v]) => [k, cell(v)]))
      : {},
  );
}

/** Reads a CSV or JSON file (path relative to baseDir) and maps rows to RawItems. Bad rows become warnings. */
export function readImport(
  cfg: { id: string; type: "csv" | "json"; path: string; mapping: ImportMapping },
  baseDir: string,
  fetchedAt: string,
): SourceResult {
  const warn = (msg: string) => `${cfg.id}: ${msg}`;
  const file = readInside(baseDir, cfg.path);
  if ("problem" in file) return empty([warn(file.problem)]);

  const problems: string[] = [];
  const rows = cfg.type === "csv" ? csvRows(file.text, cfg.mapping, problems) : jsonRows(file.text, problems);
  const warnings = problems.map(warn);
  if (!rows) return empty(warnings);

  // CSV row 1 is the header, so the first data row is row 2 and matches what a spreadsheet shows.
  const firstNumber = cfg.type === "csv" ? 2 : 1;
  const label = cfg.type === "csv" ? "row" : "item";
  if (rows.length > MAX_IMPORT_ROWS) {
    warnings.push(warn(`${rows.length} rows found, only the first ${MAX_IMPORT_ROWS} are read`));
  }
  const items: RawItem[] = [];
  rows.slice(0, MAX_IMPORT_ROWS).forEach((row, i) => {
    const result = mapRow(row, cfg, fetchedAt);
    const at = `${label} ${firstNumber + i}`;
    if ("error" in result) {
      warnings.push(warn(`${at}: ${result.error}`));
      return;
    }
    items.push(result.item);
    for (const note of result.notes) warnings.push(warn(`${at}: ${note}`));
  });
  return { items, signals: [], warnings };
}
