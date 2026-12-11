// A small markdown reader for story banks: enough of CommonMark and GitHub's extensions to tell the user's own prose
// apart from everything else. It reads the lines once and each block's characters once, and looks ahead for a
// closing mark only a bounded distance, so its time grows in step with the file (a 200 KB bank of the worst
// patterns tried reads in about a second; see the speed tests). It keeps paragraphs and list items; it drops code,
// quotes, tables, HTML, comments, definitions and rules; inside prose it keeps a link's text, a code span's text
// and emphasised text, and drops images, footnote marks, struck-through text, comments and HTML tags. Where it
// departs from CommonMark, it is so that a slip in a notes file never hides a story: see readBlocks.

/** A run of the document: a heading, or a block of the user's own prose (a paragraph or one list item). */
export type MarkdownBlock = { kind: "heading"; level: number; text: string } | { kind: "prose"; text: string } | { kind: "break" };

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}>/;
/** CommonMark's block-level HTML tags: a line opening with one of these starts an HTML block. */
const HTML_BLOCK_TAG = /^ {0,3}<\/?(?:address|article|aside|blockquote|body|center|details|dialog|dd|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|head|header|hr|html|iframe|legend|li|main|menu|nav|ol|p|pre|script|section|style|summary|table|tbody|td|textarea|tfoot|th|thead|title|tr|ul)(?:[\s/>]|$)/i;
const RAW_BLOCK = /^ {0,3}<(pre|script|style|textarea|details)(?:[\s>]|$)/i;
/** Any other tag counts as an HTML block only alone on its line ("<b>Result:</b> I raised..." is prose). */
const HTML_TAG_LINE = /^ {0,3}<\/?[a-zA-Z][\w-]*(?:\s[^<>]*)?\/?>[ \t]*$/;
/**
 * A footnote ("[^1]: ...") or a link definition whose address looks like one ("[site]: https://...", "[a]: /path",
 * "[b]: <x>"). "[Result]: We won the bid." is prose, not a definition, so it is kept.
 */
const DEFINITION = /^ {0,3}(?:\[\^[^\]]+\]:|\[[^\]]+\]:[ \t]*(?:<[^>]*>|(?:[a-zA-Z][a-zA-Z0-9+.-]*:|\/|\.{1,2}\/|#)\S*)(?:[ \t]+(?:"[^"]*"|'[^']*'|\([^)]*\)))?[ \t]*$)/;
// Any indent, tabs included: an indented list is still a list, never code.
const LIST_ITEM = /^[ \t]*(?:[-*+]|(\d{1,9})[.)])(?:[ \t]+|$)/;
/** A line that is only bold text, such as "**Notes for myself**": a heading in all but name. */
const BOLD_LINE = /^ {0,3}(\*\*|__)(?=\S)[^*_\n]+?(?<=\S)\1[ \t]*$/;
const TASK_BOX = /^\[[ xX]\][ \t]+/;
const TABLE_DELIMITER = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const BLANK = /^[ \t]*$/;
const STORY_HEADING = /^ {0,3}#{1,2}[ \t]/;

/**
 * For each line, whether a code fence of each kind and at least each length closes somewhere after it: computed
 * once from the end, so checking whether a fence ever closes costs nothing per fence.
 */
function fenceClosers(lines: string[], fence: RegExp = FENCE): (mark: string, after: number) => boolean {
  const longest: Record<string, number[]> = { "`": new Array(lines.length + 1).fill(0), "~": new Array(lines.length + 1).fill(0) };
  for (let n = lines.length - 1; n >= 0; n--) {
    const mark = fence.exec(lines[n] ?? "")?.[1] ?? "";
    for (const c of ["`", "~"]) {
      const after = longest[c]?.[n + 1] ?? 0;
      (longest[c] as number[])[n] = mark[0] === c ? Math.max(after, mark.length) : after;
    }
  }
  return (mark, after) => (longest[mark[0] ?? "`"]?.[after + 1] ?? 0) >= mark.length;
}

/** Whether a line starts a block that ends a lazy continuation (of a quote, a definition or a list item's text). */
function startsBlock(line: string): boolean {
  const item = LIST_ITEM.exec(line);
  const listStart = item !== null && !BLANK.test(line.slice(item[0].length)) && (item[1] === undefined || item[1] === "1");
  return BLANK.test(line) || ATX.test(line) || FENCE.test(line) || RULE.test(line) || QUOTE.test(line) || HTML_BLOCK_TAG.test(line) || listStart;
}

const indentOf = (line: string) => /^ */.exec(line)?.[0].length ?? 0;

/**
 * The blocks of a markdown document, in order. It follows CommonMark with GitHub's tables and strikethrough, list
 * items read as documents of their own (so a quote or code block inside an item is left out like any other), except
 * where a slip in a notes file would otherwise hide the user's stories or prose:
 *   - a code fence or HTML comment that never closes ends at the next "#" or "##" heading;
 *   - a table ends at the first line without a "|";
 *   - "---" under a line that ends a sentence (".", "!" or "?") is a rule, not a heading;
 *   - a paragraph that is only bold text, with no full stop, is a sub-heading.
 */
export function readBlocks(markdown: string): MarkdownBlock[] {
  return readLines(withoutComments(prepare(markdown)).lines, 0);
}

/** The document's lines, cleaned, with leading tabs as four spaces. */
function prepare(markdown: string): string[] {
  return clean(markdown)
    .split(/\r?\n/)
    .map((l) => l.replace(/^[ \t]+/, (lead) => lead.replace(/\t/g, "    ")));
}

/**
 * How deep list items are read as documents of their own. Notes rarely nest past three levels; past eight, an
 * item's lines are read as text in place, which keeps reading quick and the stack shallow whatever the input.
 */
const MAX_NESTING = 8;

function readLines(lines: string[], depth: number): MarkdownBlock[] {
  const closes = fenceClosers(lines);
  const blocks: MarkdownBlock[] = [];
  let para: string[] = [];
  /** What the current non-prose block is, so its lazy continuation lines are skipped too. */
  let skipping: "quote" | "table" | "html" | "definition" | null = null;
  let fence: string | null = null;
  let afterBlank = true;
  const flush = () => {
    if (para.length) blocks.push({ kind: "prose", text: para.join("\n") });
    para = [];
  };
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n] ?? "";
    const next = lines[n + 1] ?? "";
    if (fence) {
      const mark = FENCE.exec(line)?.[1];
      if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = null;
      continue;
    }
    if (BLANK.test(line)) {
      flush();
      skipping = null;
      afterBlank = true;
      continue;
    }
    const wasBlank = afterBlank;
    afterBlank = false;
    // A table stops at the first line without a "|"; a quote or a definition at a line that starts another block.
    if (skipping === "table" && !line.includes("|")) skipping = null;
    if ((skipping === "quote" || skipping === "definition") && !QUOTE.test(line) && startsBlock(line)) skipping = null;
    if (skipping) continue;
    const fenceMark = FENCE.exec(line)?.[1];
    if (fenceMark) {
      flush();
      if (closes(fenceMark, n)) fence = fenceMark;
      else while (n + 1 < lines.length && !STORY_HEADING.test(lines[n + 1] ?? "")) n++;
      continue;
    }
    // A line that is only bold text, opening a paragraph, stands as its own sentence ("**Notes for myself**"
    // is not run into the line below it). Inside a paragraph it is part of the paragraph.
    if (para.length === 0 && BOLD_LINE.test(line)) {
      blocks.push({ kind: "prose", text: line.trim() });
      continue;
    }
    const item = LIST_ITEM.exec(line);
    // In CommonMark, an ordered item can break into a paragraph only when it is numbered 1, so a wrapped line
    // that starts "2024." continues the sentence above it.
    const startsItem = item !== null && depth < MAX_NESTING && !RULE.test(line) && !(para.length > 0 && item[1] !== undefined && item[1] !== "1");
    if (startsItem) {
      flush();
      // The item's own lines: the rest of this one, lines indented to its text (with blank lines between them),
      // and unindented lines that carry on its text. They are read as a document of their own.
      const width = item[0].length;
      const own = [line.slice(width).replace(TASK_BOX, "")];
      let text = !BLANK.test(own[0] ?? "");
      let k = n + 1;
      while (k < lines.length) {
        const l = lines[k] ?? "";
        if (BLANK.test(l)) {
          let j = k + 1;
          while (j < lines.length && BLANK.test(lines[j] ?? "")) j++;
          if (j >= lines.length || indentOf(lines[j] ?? "") < width) break;
          own.push("");
          text = false;
        } else if (indentOf(l) >= width) {
          own.push(l.slice(width));
          text = true;
        } else if (text && !startsBlock(l) && !LIST_ITEM.test(l)) {
          own.push(l.trim());
        } else break;
        k++;
      }
      blocks.push(...readLines(own, depth + 1));
      n = k - 1;
      continue;
    }
    // Indented code: four spaces after a blank line (or at the start), outside a paragraph.
    if (wasBlank && para.length === 0 && indentOf(line) >= 4) {
      while (n + 1 < lines.length && (indentOf(lines[n + 1] ?? "") >= 4 || BLANK.test(lines[n + 1] ?? ""))) n++;
      afterBlank = true;
      continue;
    }
    const atx = ATX.exec(line);
    // "# of orders fell..." wrapped onto its own line inside a paragraph is prose, not a top-level heading.
    if (atx && !(atx[1] === "#" && para.length > 0 && /^\p{Ll}/u.test(atx[2] ?? ""))) {
      flush();
      blocks.push({ kind: "heading", level: atx[1]?.length ?? 1, text: (atx[2] ?? "").trim() });
      continue;
    }
    // A setext heading: one line of text underlined with "===" (level 1) or "---" (level 2). A line that ends a
    // sentence is prose followed by a rule.
    const setext = SETEXT.exec(next);
    if (para.length === 0 && setext && !QUOTE.test(line) && !RULE.test(line) && !/[.!?]["')\]]?[ \t]*$/.test(line)) {
      blocks.push({ kind: "heading", level: setext[1]?.startsWith("=") ? 1 : 2, text: line.trim() });
      n++;
      continue;
    }
    if (RULE.test(line)) {
      flush();
      blocks.push({ kind: "break" });
      continue;
    }
    // Raw blocks (<pre>, <script>, <style>, <textarea>, as in CommonMark) and collapsed <details> notes run to their
    // closing tag, blank lines included; one that never closes ends before the next story heading.
    const raw = RAW_BLOCK.exec(line)?.[1]?.toLowerCase();
    if (raw) {
      flush();
      const end = new RegExp(`</${raw}\\s*>`, "i");
      let k = n;
      while (k < lines.length && !end.test(lines[k] ?? "")) {
        if (k > n && STORY_HEADING.test(lines[k] ?? "")) {
          k--;
          break;
        }
        k++;
      }
      n = Math.min(k, lines.length - 1);
      continue;
    }
    const htmlBlock = HTML_BLOCK_TAG.test(line) || (para.length === 0 && HTML_TAG_LINE.test(line));
    if (QUOTE.test(line) || htmlBlock || DEFINITION.test(line) || (line.includes("|") && TABLE_DELIMITER.test(next))) {
      flush();
      skipping = QUOTE.test(line) ? "quote" : htmlBlock ? "html" : DEFINITION.test(line) ? "definition" : "table";
      continue;
    }
    if (/^ {0,3}\|/.test(line)) {
      flush();
      skipping = "table";
      continue;
    }
    para.push(line.trim());
  }
  flush();
  return blocks;
}

/** Comment marks: HTML's, and Obsidian's "%% ... %%". */
const COMMENTS: [string, string][] = [
  ["<!--", "-->"],
  ["%%", "%%"],
];

/** Lines with the stories a comment hides, and the comment-free lines (see withoutComments). */
interface Uncommented {
  lines: string[];
  /** Titles of "## " stories that sit wholly or partly inside a comment, so they can be named. */
  hidden: string[];
  /** Titles of stories where a comment opens and never closes (so the rest of that story is left out). */
  unclosed: string[];
}

/**
 * Removes comments before anything else is read, so a private note never reaches a draft whatever it spans:
 * lines, list items, paragraphs or whole stories. A comment runs to its closing mark wherever that is, even past
 * headings (commenting out an old story is common); one that never closes ends before the next "#" or "##" heading,
 * so a slip cannot hide every story after it. Code fences are found by the reader's own rule, and a comment mark
 * inside a fence or a code span is code, not a comment.
 */
function withoutComments(lines: string[]): Uncommented {
  const closes = fenceClosers(lines);
  // Where every opening and closing mark is, as offsets into the whole text, so whether a comment closes (at a
  // closing mark that comes before the next opening one) is a lookup, not a rescan.
  const starts: number[] = [];
  let offset = 0;
  for (const line of lines) {
    starts.push(offset);
    offset += line.length + 1;
  }
  const whole = lines.join("\n");
  const positions = (mark: string): number[] => {
    const found: number[] = [];
    for (let at = whole.indexOf(mark); at >= 0; at = whole.indexOf(mark, at + mark.length)) found.push(at);
    return found;
  };
  const marks = COMMENTS.map(([open, close]) => ({ opens: positions(open), closes: positions(close) }));
  /** The first value in a sorted list that is greater than `after`, or undefined. */
  const next = (list: number[], after: number): number | undefined => {
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((list[mid] ?? 0) > after) hi = mid;
      else lo = mid + 1;
    }
    return list[lo];
  };
  const out: string[] = [];
  const hidden: string[] = [];
  const unclosed: string[] = [];
  let story = "";
  let fence: { mark: string; closed: boolean } | null = null;
  /** The open comment: the mark that ends it, and whether that mark comes later at all. */
  let comment: { close: string; closed: boolean } | null = null;
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n] ?? "";
    if (fence) {
      const mark = FENCE.exec(line)?.[1];
      if (!fence.closed && STORY_HEADING.test(line)) fence = null;
      else {
        if (fence.closed && mark && mark[0] === fence.mark[0] && mark.length >= fence.mark.length) fence = null;
        out.push(line);
        continue;
      }
    }
    if (comment && !comment.closed && STORY_HEADING.test(line)) comment = null;
    const title = /^ {0,3}##[ \t]+(.+?)[ \t#]*$/.exec(line)?.[1];
    if (comment) {
      if (title) hidden.push(title);
    } else {
      if (title) story = title;
      const mark = FENCE.exec(line)?.[1];
      if (mark) {
        fence = { mark, closed: closes(mark, n) };
        out.push(line);
        continue;
      }
    }
    let kept = "";
    let i = 0;
    while (i < line.length) {
      if (comment) {
        const end = line.indexOf(comment.close, i);
        if (end < 0) break;
        i = end + comment.close.length;
        comment = null;
        continue;
      }
      const tick = line.indexOf("`", i);
      const opens = COMMENTS.map(([open], k) => ({ k, at: line.indexOf(open, i) })).filter((o) => o.at >= 0);
      const first = opens.sort((a, b) => a.at - b.at)[0];
      if (!first) {
        kept += line.slice(i);
        break;
      }
      if (tick >= 0 && tick < first.at) {
        // Copy a code span whole, so a comment mark inside it stays text.
        let run = 0;
        while (line[tick + run] === "`") run++;
        const close = line.indexOf("`".repeat(run), tick + run);
        const end = close < 0 ? tick + run : close + run;
        kept += line.slice(i, end);
        i = end;
        continue;
      }
      const [open, close] = COMMENTS[first.k] ?? ["", ""];
      const from = first.at + open.length;
      const at = (starts[n] ?? 0) + from;
      const { opens: openAt, closes: closeAt } = marks[first.k] ?? { opens: [], closes: [] };
      const end = next(closeAt, at - 1);
      const reopen = open === close ? undefined : next(openAt, at - 1);
      // Comments do not nest: a "<!--" before the next "-->" means this one was never closed.
      const closed = end !== undefined && (reopen === undefined || end < reopen);
      kept += line.slice(i, first.at);
      if (!closed && !unclosed.includes(story)) unclosed.push(story);
      comment = { close, closed };
      i = from;
    }
    out.push(kept);
  }
  return { lines: out, hidden, unclosed };
}

/** The stories a comment hides, and those where a comment never closes, so the command can name them. */
export function commentNotes(markdown: string): { hidden: string[]; unclosed: string[] } {
  const { hidden, unclosed } = withoutComments(prepare(markdown));
  return { hidden, unclosed };
}

/** A byte-order mark, zero-width characters, terminal escapes and other control characters are never text. */
function clean(text: string): string {
  return text
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", pound: "£", euro: "€", copy: "©", times: "×",
};

/**
 * How far ahead a closing mark is looked for. A link, code span or struck phrase longer than this is not one, and the
 * bound keeps reading linear however many unclosed "[", "(", "`" or "~" a story holds.
 */
const REACH = 1000;

/** The next `mark` at or after `from` and within REACH of `start`, or -1. */
function closer(memo: Memo, text: string, mark: string, from: number, start: number, reach = REACH): number {
  const at = nextIndex(memo, text, mark, from);
  return at >= 0 && at <= start + reach ? at : -1;
}

/** The last search per mark within one block of text, so repeated searches never rescan the same characters. */
type Memo = Map<string, { from: number; at: number }>;

/** text.indexOf(mark, from), answered from the memo when an earlier search already covers it. */
function nextIndex(memo: Memo, text: string, mark: string, from: number): number {
  const last = memo.get(mark);
  if (last && from >= last.from && (last.at < 0 || from <= last.at)) return last.at;
  const at = text.indexOf(mark, from);
  memo.set(mark, { from, at });
  return at;
}

/** Finds the ")" that closes the "(" at `open`, allowing nested pairs: "(https://x.example/a_(b))". */
function closingParen(memo: Memo, text: string, open: number): number {
  if (closer(memo, text, ")", open, open) < 0) return -1;
  let depth = 0;
  for (let i = open; i < Math.min(text.length, open + REACH); i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i;
  }
  return -1;
}

/** Finds the "]" that closes the "[" at `open`, allowing nested pairs. */
function closingBracket(memo: Memo, text: string, open: number): number {
  if (closer(memo, text, "]", open, open) < 0) return -1;
  let depth = 0;
  for (let i = open; i < Math.min(text.length, open + REACH); i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === "[") depth++;
    else if (c === "]" && --depth === 0) return i;
  }
  return -1;
}

const PUNCT = /[\p{P}\p{S}]/u;
const SPACE = /\s/u;
const ALNUM = /[\p{L}\p{N}]/u;
const ALPHA = /\p{L}/u;

/**
 * The text of a block of prose, with its inline markdown read rather than copied: a link becomes its text, a code
 * span its contents, emphasis its words; an image, a footnote mark, struck-through text and an HTML tag go;
 * escapes and entities become their characters; line breaks become spaces. Characters that are not markup stay,
 * including "_" inside a word ("user_id"). One pass, plus one pass to pair emphasis marks.
 */
export function inlineText(source: string): string {
  // A line break, hard ("  " or "\\" before it) or not, is a space like any other.
  const text = source.replace(/[ \t]*\\?\n/g, " ");
  const memo: Memo = new Map();
  let out = "";
  /** Positions in `out` of runs of "*" or "_" that may open or close emphasis. */
  const runs: { at: number; char: string; length: number; open: boolean; close: boolean }[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i] ?? "";
    if (c === "\\" && i + 1 < text.length && PUNCT.test(text[i + 1] ?? "")) {
      out += text[i + 1];
      i += 2;
      continue;
    }
    if (c === "`") {
      let ticks = 0;
      while (text[i + ticks] === "`") ticks++;
      const fence = "`".repeat(ticks);
      let end = closer(memo, text, fence, i + ticks, i);
      while (end >= 0 && text[end + ticks] === "`") end = closer(memo, text, fence, end + ticks + 1, i);
      if (end >= 0) {
        out += text.slice(i + ticks, end).replace(/\n/g, " ").replace(/^ (.+) $/, "$1");
        i = end + ticks;
      } else {
        // An unmatched run of three or more is a stray fence mark, never prose; a shorter one is text.
        if (ticks < 3) out += fence;
        i += ticks;
      }
      continue;
    }
    // Struck-through text: "~~old~~", or "~old~" when a letter follows the first tilde ("~20%" means "about").
    if (c === "~" && (text[i + 1] === "~" || ALPHA.test(text[i + 1] ?? ""))) {
      const mark = text[i + 1] === "~" ? "~~" : "~";
      // A single-tilde phrase is short: it must close within a sentence's length.
      const reach = mark === "~" ? 200 : REACH;
      let end = closer(memo, text, mark, i + mark.length, i, reach);
      while (end >= 0 && mark === "~" && (text[end + 1] === "~" || SPACE.test(text[end - 1] ?? " "))) end = closer(memo, text, mark, end + 1, i, reach);
      if (end > i + mark.length) {
        i = end + mark.length;
        continue;
      }
    }
    if (c === "!" && text[i + 1] === "[") {
      const close = closingBracket(memo, text, i + 1);
      if (close > 0 && text[close + 1] === "(") {
        const end = closingParen(memo, text, close + 1);
        if (end > 0) {
          i = end + 1;
          continue;
        }
      }
      if (close > 0 && text[close + 1] === "[") {
        const end = closingBracket(memo, text, close + 1);
        if (end > 0) {
          i = end + 1;
          continue;
        }
      }
    }
    if (c === "[") {
      const close = closingBracket(memo, text, i);
      if (close > 0 && text[i + 1] === "^") {
        i = close + 1;
        continue;
      }
      if (close > 0 && text[close + 1] === "(") {
        const end = closingParen(memo, text, close + 1);
        if (end > 0) {
          out += inlineText(text.slice(i + 1, close));
          i = end + 1;
          continue;
        }
      }
      if (close > 0 && text[close + 1] === "[") {
        const end = closingBracket(memo, text, close + 1);
        if (end > 0) {
          out += inlineText(text.slice(i + 1, close));
          i = end + 1;
          continue;
        }
      }
    }
    if (c === "<" && /^<br\s*\/?>/i.test(text.slice(i, i + 8))) {
      out += " ";
      i += /^<br\s*\/?>/i.exec(text.slice(i, i + 8))?.[0].length ?? 4;
      continue;
    }
    if (c === "[" && text[i + 1] === "[") {
      // A wikilink ("[[Page]]", "[[Page|shown text]]") shows its text.
      const end = closer(memo, text, "]]", i + 2, i, 200);
      if (end > 0) {
        const inner = text.slice(i + 2, end);
        out += inner.slice(inner.lastIndexOf("|") + 1);
        i = end + 2;
        continue;
      }
    }
    if (c === "<") {
      const email = /^<([\w.+-]+@[\w-]+(?:\.[\w-]+)+)>/.exec(text.slice(i, i + 256));
      if (email) {
        out += email[1];
        i += email[0].length;
        continue;
      }
      const auto = /^<((?:https?|mailto):[^<>\s]+)>/i.exec(text.slice(i, i + 512));
      if (auto) {
        out += auto[1];
        i += auto[0].length;
        continue;
      }
      const tag = /^<\/?[a-zA-Z][\w-]*(?:\s[^<>]*)?\/?>/.exec(text.slice(i, i + 512));
      if (tag) {
        i += tag[0].length;
        continue;
      }
    }
    if (c === "&") {
      const entity = /^&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z]{2,8}));/.exec(text.slice(i, i + 12));
      const code = entity ? (entity[1] ? Number(entity[1]) : entity[2] ? Number.parseInt(entity[2], 16) : undefined) : undefined;
      const named = entity?.[3] ? ENTITIES[entity[3].toLowerCase()] : undefined;
      if (entity && (named !== undefined || (code !== undefined && code > 0 && code <= 0x10ffff))) {
        out += named ?? String.fromCodePoint(code ?? 32);
        i += entity[0].length;
        continue;
      }
    }
    if (c === "*" || c === "_") {
      let length = 0;
      while (text[i + length] === c) length++;
      const before = i > 0 ? (text[i - 1] ?? " ") : " ";
      const after = text[i + length] ?? " ";
      // CommonMark's flanking rules: a run can open emphasis when it is not followed by a space (and, if followed by
      // punctuation, is preceded by a space or punctuation); closing is the mirror. "_" never opens or closes inside
      // a word, so "user_id" keeps its underscore.
      const leftFlanking = !SPACE.test(after) && (!PUNCT.test(after) || SPACE.test(before) || PUNCT.test(before));
      const rightFlanking = !SPACE.test(before) && (!PUNCT.test(before) || SPACE.test(after) || PUNCT.test(after));
      const open = leftFlanking && (c === "*" || !ALNUM.test(before));
      const close = rightFlanking && (c === "*" || !ALNUM.test(after));
      if (open || close) runs.push({ at: out.length, char: c, length, open, close });
      out += c.repeat(length);
      i += length;
      continue;
    }
    out += c;
    i++;
  }
  return pairEmphasis(out, runs).replace(/[ \t]+/g, " ").trim();
}

/**
 * Drops the emphasis marks that pair up, leaving any that do not ("5 * 3", a lone "*"). Each closer pairs with the
 * most recent unpaired opener of the same character, so the work is linear in the number of marks.
 */
function pairEmphasis(text: string, runs: { at: number; char: string; length: number; open: boolean; close: boolean }[]): string {
  const drop = new Set<number>();
  const openers: Record<string, { at: number; length: number }[]> = { "*": [], _: [] };
  for (const run of runs) {
    const stack = openers[run.char] ?? [];
    const opener = run.close ? stack.at(-1) : undefined;
    if (opener) {
      stack.pop();
      const used = Math.min(opener.length, run.length);
      for (let k = 0; k < used; k++) {
        drop.add(opener.at + opener.length - 1 - k);
        drop.add(run.at + k);
      }
      continue;
    }
    if (run.open) stack.push({ at: run.at, length: run.length });
  }
  if (drop.size === 0) return text;
  let out = "";
  for (let k = 0; k < text.length; k++) if (!drop.has(k)) out += text[k];
  return out;
}
