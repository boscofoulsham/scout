// Linear-time scanning of untrusted HTML for the few tags scout reads: JSON-LD script blocks and
// anchors. One regex over a whole page (`<a\b[^>]*...`) retries from every "<a" and rescans the rest
// of the page each time, so a page of "<a<a<a..." costs seconds per megabyte. Here every search only
// moves forward, each tag is bounded, and a whole scan is linear in the size of the page.

/** Most HTML scanned per page. Careers pages are far smaller; anything past this is ignored. */
export const MAX_HTML_SCAN_CHARS = 1_000_000;
/** Longest tag (between "<a" and ">") or anchor text considered. Longer ones are skipped. */
export const MAX_TAG_CHARS = 2000;

/**
 * First match of a global regex at or after `from`. The answer is remembered while later queries
 * stay at or before it, so a run of queries that never goes backwards scans the text only once.
 */
function forwardSearch(text: string, re: RegExp): (from: number) => RegExpExecArray | null {
  let found: RegExpExecArray | null = null;
  let exhausted = false;
  return (from) => {
    if (exhausted) return null;
    if (found && found.index >= from) return found;
    re.lastIndex = from;
    found = re.exec(text);
    if (!found) exhausted = true;
    return found;
  };
}

const JSON_LD_TYPE = /\btype\s{0,20}=\s{0,20}["']?application\/ld\+json/i;

/** The raw contents of every `<script type="application/ld+json">` block, in document order. */
export function jsonLdScripts(html: string): string[] {
  const text = html.slice(0, MAX_HTML_SCAN_CHARS);
  const open = /<script\b/gi;
  const tagEnd = forwardSearch(text, />/g);
  const close = forwardSearch(text, /<\/script\s{0,100}>/gi);
  const out: string[] = [];
  let from = 0;
  for (;;) {
    open.lastIndex = from;
    const start = open.exec(text);
    if (!start) break;
    const attrsFrom = start.index + start[0].length;
    const gt = tagEnd(attrsFrom);
    if (!gt) break;
    from = gt.index + 1;
    if (gt.index - attrsFrom > MAX_TAG_CHARS || !JSON_LD_TYPE.test(text.slice(attrsFrom, gt.index))) continue;
    const end = close(from);
    if (!end) break;
    out.push(text.slice(from, end.index));
    from = end.index + end[0].length;
  }
  return out;
}

/** The attribute text of every opening `<a ...>` tag, in document order. */
export function* anchorTagAttributes(html: string): Generator<string> {
  const text = html.slice(0, MAX_HTML_SCAN_CHARS);
  const open = /<a\b/gi;
  const tagEnd = forwardSearch(text, />/g);
  let from = 0;
  for (;;) {
    open.lastIndex = from;
    const start = open.exec(text);
    if (!start) return;
    const attrsFrom = start.index + start[0].length;
    const gt = tagEnd(attrsFrom);
    if (!gt) return;
    from = gt.index + 1;
    if (gt.index - attrsFrom <= MAX_TAG_CHARS) yield text.slice(attrsFrom, gt.index);
  }
}

export interface Anchor {
  /** Text between "<a" and ">". */
  attrs: string;
  /** Markup between the opening tag and "</a>". */
  inner: string;
}

/**
 * Every `<a ...>inner</a>` with at most MAX_TAG_CHARS of attributes and of inner markup: what
 * /<a\b([^>]{0,2000})>([\s\S]{0,2000}?)<\/a\s*>/gi finds, in time linear in the page.
 */
export function* anchors(html: string): Generator<Anchor> {
  const text = html.slice(0, MAX_HTML_SCAN_CHARS);
  const open = /<a\b/gi;
  const tagEnd = forwardSearch(text, />/g);
  const close = forwardSearch(text, /<\/a\s{0,100}>/gi);
  let from = 0;
  for (;;) {
    open.lastIndex = from;
    const start = open.exec(text);
    if (!start) return;
    const attrsFrom = start.index + start[0].length;
    const gt = tagEnd(attrsFrom);
    if (!gt) return;
    const innerFrom = gt.index + 1;
    const end = close(innerFrom);
    if (!end) return;
    if (gt.index - attrsFrom > MAX_TAG_CHARS || end.index - innerFrom > MAX_TAG_CHARS) {
      // Not an anchor we read; an anchor may still start inside it, as the single regex would find.
      from = start.index + 1;
      continue;
    }
    yield { attrs: text.slice(attrsFrom, gt.index), inner: text.slice(innerFrom, end.index) };
    from = end.index + end[0].length;
  }
}
