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

/** Collapses runs of spaces, trims lines, keeps at most one blank line, replaces em dashes. */
export function tidy(s: string): string {
  return s
    .replace(/\u2014/g, "-")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\f\v\u00a0]+/g, " ")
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
