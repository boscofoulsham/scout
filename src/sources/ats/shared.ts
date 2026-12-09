// Helpers shared by the vendor parsers and renderers. Everything here treats input as untrusted data.
import type { RawItem } from "../../types.ts";
import { htmlToText, tidy } from "../../util/text.ts";

export interface BoardMeta {
  board: string;
  company: string;
  sourceId: string;
  fetchedAt: string;
}

export type Extra = Record<string, string | number | boolean | null>;

/** Largest number of postings taken from one board response: a guard against absurd bodies. */
export const MAX_POSTINGS = 5000;

/** What a vendor parser read from one response. */
export interface ParsedBoard {
  items: RawItem[];
  /**
   * Postings the response listed, before the MAX_POSTINGS cap and before entries without a title
   * or link were dropped. More than MAX_POSTINGS means the board was cut short.
   */
  listed: number;
}

/** The first MAX_POSTINGS entries of a vendor's list, and how many it listed in all. */
export function capPostings<T>(list: T[]): { entries: T[]; listed: number } {
  return { entries: list.slice(0, MAX_POSTINGS), listed: list.length };
}

const MAX_TEXT = 50_000;

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** XML gives one child as a value and several as an array: always a list. */
export function asList(v: unknown): unknown[] {
  return Array.isArray(v) ? v : v === undefined ? [] : [v];
}

export function asRecords(v: unknown): Array<Record<string, unknown>> {
  return asList(v).filter(isRecord);
}

/** A trimmed, non-empty string, or undefined. Numbers are accepted because some vendors send ids as numbers. */
export function str(v: unknown): string | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t === "" ? undefined : t;
}

/** Single-line plain text for titles and short labels. */
export function line(v: unknown): string | undefined {
  const s = str(v);
  if (s === undefined) return undefined;
  const t = tidy(htmlToText(s, 500)).replace(/\s*\n\s*/g, " ");
  return t === "" ? undefined : t;
}

/** Plain text from a vendor plain field, with the same clean-up as stripped HTML. */
export function plain(v: unknown): string | undefined {
  const s = str(v);
  if (s === undefined) return undefined;
  const t = tidy(s).slice(0, MAX_TEXT);
  return t === "" ? undefined : t;
}

export function html(v: unknown): string | undefined {
  const s = str(v);
  if (s === undefined) return undefined;
  const t = htmlToText(s);
  return t === "" ? undefined : t;
}

/**
 * Normalises a vendor timestamp to ISO 8601 UTC. Accepts epoch milliseconds (number or digit string),
 * ISO strings, RFC 822 dates and Recruitee's "YYYY-MM-DD HH:MM:SS UTC". Returns undefined if unparseable.
 */
export function toIso(v: unknown): string | undefined {
  if (typeof v === "number") return fromMs(v);
  const s = str(v);
  if (s === undefined) return undefined;
  if (/^\d{10,}$/.test(s)) return fromMs(Number(s));
  const spaced = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) UTC$/.exec(s);
  return fromMs(Date.parse(spaced ? `${spaced[1]}T${spaced[2]}Z` : s));
}

function fromMs(ms: number): string | undefined {
  if (!Number.isFinite(ms)) return undefined;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

/** Joins locations in order, dropping blanks and case-insensitive duplicates. */
export function joinLocations(parts: Array<string | undefined>, sep = "; "): string | undefined {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    if (p === undefined) continue;
    const key = p.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out.length > 0 ? out.join(sep) : undefined;
}

/** Copies only the entries that have a value, so extra never carries undefined. */
export function compact(entries: Record<string, string | number | boolean | null | undefined>): Extra | undefined {
  const out: Extra = {};
  for (const [k, v] of Object.entries(entries)) if (v !== undefined) out[k] = v;
  return Object.keys(out).length > 0 ? out : undefined;
}

function money(v: unknown): string | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n.toLocaleString("en-GB", { maximumFractionDigits: 2 }) : undefined;
}

/** "GBP 55,000-70,000 per year", from whatever parts the vendor gave. Undefined when there is no amount. */
export function salarySummary(min: unknown, max: unknown, currency: unknown, period: unknown): string | undefined {
  const lo = money(min);
  const hi = money(max);
  if (lo === undefined && hi === undefined) return undefined;
  const amount = lo !== undefined && hi !== undefined && lo !== hi ? `${lo}-${hi}` : (lo ?? hi);
  const cur = str(currency);
  const per = str(period);
  return [cur, amount, per ? `per ${per}` : undefined].filter((p) => p !== undefined).join(" ");
}

// ---- rendering side ----------------------------------------------------------------------------

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Plain text back to simple HTML that htmlToText turns into the same text: blank-line separated
 * blocks become paragraphs, runs of "- " lines become lists, single newlines become <br>.
 */
export function textToHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block.split("\n");
      if (lines.every((l) => l.startsWith("- "))) {
        return `<ul>${lines.map((l) => `<li>${escapeHtml(l.slice(2))}</li>`).join("")}</ul>`;
      }
      return `<p>${lines.map(escapeHtml).join("<br>")}</p>`;
    })
    .join("\n");
}

/** ISO timestamp to a calendar date, for vendors that only publish a day. */
export function isoDate(iso: string): string {
  return iso.slice(0, 10);
}
