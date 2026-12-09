// Text helpers shared by every source. Fetched HTML is untrusted: it is reduced to plain text here
// and never rendered or executed.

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

/** Longest tag (between "<" and ">") read as a tag; a longer one is left as text. */
const MAX_TAG = 2000;
/** Elements whose content is never text. */
const RAW_OPEN = /<(script|style|noscript|template)\b/iy;
const RAW_CLOSE: Record<string, RegExp> = {
  script: /<\/script\s*>/gi,
  style: /<\/style\s*>/gi,
  noscript: /<\/noscript\s*>/gi,
  template: /<\/template\s*>/gi,
};
const BLOCK_END = /^\/(?:p|div|ul|ol|h[1-6]|tr|section|article|header|footer)\s*$/i;
// Inline tags vanish without a gap ("<b>Acme</b>." stays "Acme."); anything else becomes a space.
const INLINE = /^\/?(?:a|b|i|em|strong|span|u|small|sup|sub|code|abbr)\b/i;

/**
 * Finds the next match of a fixed pattern at or after a position. Positions only move forward
 * through one call of htmlToText, so a match found earlier is reused until it falls behind, and a
 * pattern with no match left is never searched again: every search costs at most one pass.
 */
function forwardFinder(find: (from: number) => { at: number; end: number } | null): (from: number) => { at: number; end: number } | null {
  let found: { at: number; end: number } | null = null;
  let exhausted = false;
  return (from) => {
    if (exhausted) return null;
    if (found && found.at >= from) return found;
    found = find(from);
    if (!found) exhausted = true;
    return found;
  };
}

function indexFinder(text: string, needle: string): (from: number) => { at: number; end: number } | null {
  return forwardFinder((from) => {
    const at = text.indexOf(needle, from);
    return at < 0 ? null : { at, end: at + needle.length };
  });
}

function regexFinder(text: string, re: RegExp): (from: number) => { at: number; end: number } | null {
  const own = new RegExp(re.source, re.flags);
  return forwardFinder((from) => {
    own.lastIndex = from;
    const m = own.exec(text);
    return m ? { at: m.index, end: m.index + m[0].length } : null;
  });
}

/** What one tag becomes in the text. */
function tagText(body: string): string {
  if (/^br\b/i.test(body)) return "\n";
  if (/^li\b/i.test(body)) return "\n- ";
  if (BLOCK_END.test(body)) return "\n";
  if (INLINE.test(body)) return "";
  return " ";
}

/**
 * HTML to readable plain text: drops script, style and comments, turns block ends and <br> into
 * newlines and list items into "- " lines, removes remaining tags, decodes entities, tidies spaces.
 * Em dashes become hyphens so drafts quoting a posting never carry one.
 *
 * One forward scan, linear in the input: a regex per construct would retry from every "<!--" or
 * "<script" that has no end and rescan the rest of the page each time, which is quadratic on hostile
 * pages. A comment or script with no end, or a tag longer than MAX_TAG, is left as text.
 */
export function htmlToText(html: string, maxChars = 50_000): string {
  const s = html.slice(0, maxChars * 4);
  const nextGt = indexFinder(s, ">");
  const commentEnd = indexFinder(s, "-->");
  const rawEnd = Object.fromEntries(Object.entries(RAW_CLOSE).map(([name, re]) => [name, regexFinder(s, re)]));
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf("<", i);
    if (lt < 0) break;
    out.push(s.slice(i, lt));
    if (s.startsWith("<!--", lt)) {
      const end = commentEnd(lt + 4);
      if (end) {
        out.push(" ");
        i = end.end;
        continue;
      }
    }
    RAW_OPEN.lastIndex = lt;
    const raw = RAW_OPEN.exec(s);
    if (raw?.[1]) {
      const end = rawEnd[raw[1].toLowerCase()]?.(lt + raw[0].length);
      if (end) {
        out.push(" ");
        i = end.end;
        continue;
      }
    }
    const gt = nextGt(lt + 1);
    if (!gt || gt.at - lt - 1 > MAX_TAG) {
      out.push("<");
      i = lt + 1;
      continue;
    }
    out.push(tagText(s.slice(lt + 1, gt.at)));
    i = gt.end;
  }
  out.push(s.slice(i));
  return tidy(decodeEntities(out.join(""))).slice(0, maxChars);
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
