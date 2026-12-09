// Pure ATS detection: which vendor hosts a company's board, and under which board id.
import { ATS_ENDPOINTS, BOARD_ATS } from "../sources/ats/endpoints.ts";
import type { BoardAts } from "../sources/ats/endpoints.ts";
import type { AtsType } from "../types.ts";

export interface Detected {
  ats: AtsType;
  board: string;
}

/**
 * Hostnames and path words that vendor patterns can capture but that are never a customer's board:
 * marketing, API and embed hosts of the vendors themselves.
 */
const GENERIC_BOARDS = new Set([
  "www", "api", "app", "jobs", "careers", "career", "apply", "boards", "job-boards", "embed",
  "support", "help", "docs", "developers", "blog", "status", "cdn", "static", "assets", "partners",
]);

/** Most text we scan: a careers page is small, and an oversized body should not cost seconds of regex. */
const MAX_SCAN_CHARS = 1_000_000;

/** Decodes %xx, drops any query or fragment, trailing slashes and dots. Null when nothing usable is left. */
export function normaliseBoardId(raw: string): string | null {
  let id = raw;
  try {
    id = decodeURIComponent(raw);
  } catch {
    // A malformed escape means the capture is not a clean id; keep the raw text and let the checks below judge it.
  }
  id = id.split(/[?#\s/\\"'<>]/)[0] ?? "";
  id = id.replace(/[./-]+$/, "");
  if (id.length === 0 || id.length > 100) return null;
  if (!/^[A-Za-z0-9][A-Za-z0-9._~-]*$/.test(id)) return null;
  if (GENERIC_BOARDS.has(id.toLowerCase())) return null;
  return id;
}

/** HTML attribute values arrive entity-encoded and JSON blobs escape slashes; undo both before matching. */
function prepare(input: string): string {
  return input
    .slice(0, MAX_SCAN_CHARS)
    .replace(/\\\//g, "/")
    .replace(/&amp;/gi, "&")
    .replace(/&#x2F;|&#47;/gi, "/");
}

/**
 * Every distinct board mentioned in the input, in the order it appears. Works on a bare URL and on
 * HTML alike: the patterns look for vendor hostnames wherever they sit (href, iframe src, script
 * src, visible text), so there is no need to parse the markup.
 */
export function detectAll(urlOrHtml: string): Detected[] {
  const text = prepare(urlOrHtml);
  const hits: Array<Detected & { at: number }> = [];
  for (const ats of BOARD_ATS) {
    for (const pattern of ATS_ENDPOINTS[ats].patterns) {
      // A fresh global copy: the shared patterns are not global and a stateful lastIndex must not leak.
      for (const m of text.matchAll(new RegExp(pattern.source, "gi"))) {
        const board = normaliseBoardId(m[1] ?? "");
        if (board) hits.push({ ats, board, at: m.index ?? 0 });
      }
    }
  }
  hits.sort((a, b) => a.at - b.at);
  const seen = new Set<string>();
  const out: Detected[] = [];
  for (const h of hits) {
    const key = `${h.ats}:${h.board.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ats: h.ats, board: h.board });
  }
  return out;
}

/** Pure: finds an ATS and board id in a URL or a careers page's HTML. The first mention wins. */
export function detectAts(urlOrHtml: string): Detected | null {
  return detectAll(urlOrHtml)[0] ?? null;
}

export type { BoardAts };
