// Text helpers shared by every source. Owned by the lead.
// Fetched HTML is untrusted: it is reduced to plain text here and never rendered or executed.

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "-",
  mdash: "-",
  hellip: "...",
  pound: "£",
  euro: "€",
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
  bull: "*",
  middot: "*",
};

/** Decodes HTML character references. Unknown named references are left as they are. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]{2,8});/gi, (m, ref: string) => {
    if (ref[0] === "#") {
      const code = ref[1] === "x" || ref[1] === "X" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return NAMED[ref.toLowerCase()] ?? m;
  });
}

/**
 * HTML to readable plain text: drops script, style and comments, turns block ends and <br> into
 * newlines and list items into "- " lines, removes remaining tags, decodes entities, tidies spaces.
 * Em dashes become hyphens so drafts quoting a posting never carry one.
 */
export function htmlToText(html: string, maxChars = 50_000): string {
  const text = html
    .slice(0, maxChars * 4)
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<\/(p|div|ul|ol|h[1-6]|tr|section|article|header|footer)\s*>/gi, "\n")
    // Inline tags vanish without a gap ("<b>Acme</b>." stays "Acme."); anything else becomes a space.
    .replace(/<\/?(?:a|b|i|em|strong|span|u|small|sup|sub|code|abbr)\b[^>]{0,2000}>/gi, "")
    .replace(/<[^>]{0,2000}>/g, " ");
  return tidy(decodeEntities(text)).slice(0, maxChars);
}

// Line separators that are not "\n": a terminal, editor or model may treat any of them as a line break.
const LINE_BREAKS = /\r\n?|[\u0085\u2028\u2029]/g;
// Control characters (C0, DEL, C1) other than tab and newline, plus the invisible bidirectional
// marks and overrides that can make text display in a different order from how it reads.
const CONTROLS = /(?![\t\n])[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;

/**
 * Removes characters that can drive a terminal or disguise text: ESC sequences lose their ESC,
 * bidi overrides vanish, and every kind of line separator becomes "\n" so callers that split or
 * flatten on "\n" see every line. Tab and newline are kept; vertical tab and form feed become spaces.
 */
export function stripControls(s: string): string {
  return s.replace(LINE_BREAKS, "\n").replace(/[\v\f]/g, " ").replace(CONTROLS, "");
}

/** Fetched text made safe to print on one line: controls stripped, all whitespace runs one space. */
export function singleLine(s: string): string {
  return stripControls(s).replace(/\s+/g, " ").trim();
}

/** Strips control characters, collapses runs of spaces, trims lines, keeps at most one blank line, replaces em dashes. */
export function tidy(s: string): string {
  return stripControls(s)
    .replace(/\u2014/g, "-")
    .replace(/[ \t\u00a0]+/g, " ")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Escapes a string for use inside a RegExp. */
export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Lowercase, accents removed, punctuation to spaces, single spaces. Used for matching keys. */
export function foldForMatch(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Cuts to at most n characters on a word boundary and adds "..." when it cut. */
export function clip(s: string, n: number): string {
  if (s.length <= n) return s;
  const cut = s.slice(0, n - 3);
  const space = cut.lastIndexOf(" ");
  return `${space > n / 2 ? cut.slice(0, space) : cut}...`;
}
