// A small markdown reader for story banks: enough of CommonMark and GitHub's extensions to tell the user's own prose
// apart from everything else, in one pass over the lines and one pass over each block's characters (so no input can
// make it slow). It keeps paragraphs and list items; it drops code, quotes, tables, HTML, comments, definitions and
// rules; inside prose it keeps a link's text, a code span's text and emphasised text, and drops images, footnote
// marks, struck-through text and HTML tags.

/** A run of the document: a heading, or a block of the user's own prose (a paragraph or one list item). */
export type MarkdownBlock = { kind: "heading"; level: number; text: string } | { kind: "prose"; text: string } | { kind: "break" };

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}>/;
const HTML_BLOCK = /^ {0,3}<\/?[a-zA-Z][\w-]*(?:[\s/>]|$)/;
const DEFINITION = /^ {0,3}\[[^\]]+\]:/;
// Any indent, tabs included: an indented list is still a list, never code.
const LIST_ITEM = /^[ \t]*(?:[-*+]|\d{1,9}[.)])(?:[ \t]+|$)/;
/** A line that is only bold text, such as "**Notes for myself**": a heading in all but name. */
const BOLD_LINE = /^ {0,3}(\*\*|__)(?=\S)[^*_\n]+?(?<=\S)\1[ \t]*$/;
const TASK_BOX = /^\[[ xX]\][ \t]+/;
const TABLE_DELIMITER = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const BLANK = /^[ \t]*$/;

/** Removes HTML comments, even across lines, but never inside a fenced code block (where "<!--" is just code). */
function withoutComments(lines: string[]): string[] {
  const out: string[] = [];
  let fence: string | null = null;
  let inComment = false;
  for (const line of lines) {
    if (!inComment) {
      const mark = FENCE.exec(line)?.[1];
      if (fence) {
        if (mark && mark[0] === fence[0] && mark.length >= fence.length && BLANK.test(line.slice(line.indexOf(mark) + mark.length))) fence = null;
        out.push(line);
        continue;
      }
      if (mark) {
        fence = mark;
        out.push(line);
        continue;
      }
    }
    let kept = "";
    let i = 0;
    while (i < line.length) {
      if (inComment) {
        const end = line.indexOf("-->", i);
        if (end < 0) break;
        inComment = false;
        i = end + 3;
      } else {
        const start = line.indexOf("<!--", i);
        if (start < 0) {
          kept += line.slice(i);
          break;
        }
        kept += line.slice(i, start);
        inComment = true;
        i = start + 4;
      }
    }
    out.push(kept);
  }
  return out;
}

/** The blocks of a markdown document, in order. */
export function readBlocks(markdown: string): MarkdownBlock[] {
  const lines = withoutComments(clean(markdown).split(/\r?\n/));
  const blocks: MarkdownBlock[] = [];
  let para: string[] = [];
  /** What the current non-prose block is, so its lazy continuation lines are skipped too. */
  let skipping: "quote" | "table" | "html" | "definition" | null = null;
  let fence: string | null = null;
  let inList = false;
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
    if (skipping) continue;
    const fenceMark = FENCE.exec(line)?.[1];
    if (fenceMark) {
      flush();
      // A fence that never closes would hide every story after it, so it ends at the next story heading instead.
      const closes = lines.slice(n + 1).some((l) => (FENCE.exec(l)?.[1] ?? "").startsWith(fenceMark));
      if (closes) fence = fenceMark;
      else while (n + 1 < lines.length && !/^ {0,3}#{1,2}[ \t]/.test(lines[n + 1] ?? "")) n++;
      continue;
    }
    if (BOLD_LINE.test(line)) {
      flush();
      blocks.push({ kind: "heading", level: 6, text: line.trim() });
      continue;
    }
    // Indented code: four spaces or a tab after a blank line, outside a list (where indenting continues an item).
    if (wasBlank && !inList && /^(?: {4}|\t)/.test(line) && !LIST_ITEM.test(line)) {
      flush();
      while (n + 1 < lines.length && (/^(?: {4}|\t)/.test(lines[n + 1] ?? "") || BLANK.test(lines[n + 1] ?? ""))) n++;
      afterBlank = true;
      continue;
    }
    const atx = ATX.exec(line);
    if (atx) {
      flush();
      inList = false;
      blocks.push({ kind: "heading", level: atx[1]?.length ?? 1, text: (atx[2] ?? "").trim() });
      continue;
    }
    // A setext heading: one line of text underlined with "===" (level 1) or "---" (level 2).
    const setext = SETEXT.exec(next);
    if (para.length === 0 && setext && !LIST_ITEM.test(line) && !QUOTE.test(line) && !RULE.test(line)) {
      inList = false;
      blocks.push({ kind: "heading", level: setext[1]?.startsWith("=") ? 1 : 2, text: line.trim() });
      n++;
      continue;
    }
    if (RULE.test(line)) {
      flush();
      blocks.push({ kind: "break" });
      continue;
    }
    if (QUOTE.test(line) || HTML_BLOCK.test(line) || DEFINITION.test(line) || (line.includes("|") && TABLE_DELIMITER.test(next) && next.includes("-"))) {
      flush();
      skipping = QUOTE.test(line) ? "quote" : HTML_BLOCK.test(line) ? "html" : DEFINITION.test(line) ? "definition" : "table";
      continue;
    }
    if (/^ {0,3}\|/.test(line)) {
      flush();
      skipping = "table";
      continue;
    }
    const item = LIST_ITEM.exec(line);
    if (item && !RULE.test(line)) {
      flush();
      inList = true;
      para.push(line.slice(item[0].length).replace(TASK_BOX, ""));
      continue;
    }
    // A line indented under a list item after a blank line continues that item, as its own block.
    if (wasBlank && !/^[ \t]/.test(line)) inList = false;
    para.push(line.trim());
  }
  flush();
  return blocks;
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
function closer(text: string, mark: string, from: number, start: number, reach = REACH): number {
  const at = nextIndex(text, mark, from);
  return at >= 0 && at <= start + reach ? at : -1;
}

/** text.indexOf(mark, from), remembering the last answer per mark so repeated searches never rescan the same text. */
const lastFound = new Map<string, { text: string; from: number; at: number }>();
function nextIndex(text: string, mark: string, from: number): number {
  const memo = lastFound.get(mark);
  if (memo && memo.text === text && from >= memo.from && (memo.at < 0 || from <= memo.at)) return memo.at;
  const at = text.indexOf(mark, from);
  lastFound.set(mark, { text, from, at });
  return at;
}

/** Finds the ")" that closes the "(" at `open`, allowing nested pairs: "(https://x.example/a_(b))". */
function closingParen(text: string, open: number): number {
  if (closer(text, ")", open, open) < 0) return -1;
  let depth = 0;
  for (let i = open; i < Math.min(text.length, open + REACH); i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i;
    else if (c === "\n" && text[i + 1] === "\n") return -1;
  }
  return -1;
}

/** Finds the "]" that closes the "[" at `open`, allowing nested pairs. */
function closingBracket(text: string, open: number): number {
  if (closer(text, "]", open, open) < 0) return -1;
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
export function inlineText(text: string): string {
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
    if (c === "\n") {
      // A hard line break ("  " or "\\" before the newline) is a space like any other.
      while (out.endsWith(" ") || out.endsWith("\t") || out.endsWith("\\")) out = out.slice(0, -1);
      out += " ";
      i++;
      continue;
    }
    if (c === "`") {
      let ticks = 0;
      while (text[i + ticks] === "`") ticks++;
      const fence = "`".repeat(ticks);
      let end = closer(text, fence, i + ticks, i);
      while (end >= 0 && text[end + ticks] === "`") end = closer(text, fence, end + ticks + 1, i);
      if (end >= 0) {
        out += text.slice(i + ticks, end).replace(/\n/g, " ").replace(/^ (.+) $/, "$1");
        i = end + ticks;
      } else {
        out += fence;
        i += ticks;
      }
      continue;
    }
    // Struck-through text: "~~old~~", or "~old~" when a letter follows the first tilde ("~20%" means "about").
    if (c === "~" && (text[i + 1] === "~" || ALPHA.test(text[i + 1] ?? ""))) {
      const mark = text[i + 1] === "~" ? "~~" : "~";
      // A single-tilde phrase is short: it must close within a sentence's length.
      const reach = mark === "~" ? 200 : REACH;
      let end = closer(text, mark, i + mark.length, i, reach);
      while (end >= 0 && mark === "~" && (text[end + 1] === "~" || SPACE.test(text[end - 1] ?? " "))) end = closer(text, mark, end + 1, i, reach);
      if (end > i + mark.length) {
        i = end + mark.length;
        continue;
      }
    }
    if (c === "!" && text[i + 1] === "[") {
      const close = closingBracket(text, i + 1);
      if (close > 0 && text[close + 1] === "(") {
        const end = closingParen(text, close + 1);
        if (end > 0) {
          i = end + 1;
          continue;
        }
      }
      if (close > 0 && text[close + 1] === "[") {
        const end = closingBracket(text, close + 1);
        if (end > 0) {
          i = end + 1;
          continue;
        }
      }
    }
    if (c === "[") {
      const close = closingBracket(text, i);
      if (close > 0 && text[i + 1] === "^") {
        i = close + 1;
        continue;
      }
      if (close > 0 && text[close + 1] === "(") {
        const end = closingParen(text, close + 1);
        if (end > 0) {
          out += inlineText(text.slice(i + 1, close));
          i = end + 1;
          continue;
        }
      }
      if (close > 0 && text[close + 1] === "[") {
        const end = closingBracket(text, close + 1);
        if (end > 0) {
          out += inlineText(text.slice(i + 1, close));
          i = end + 1;
          continue;
        }
      }
    }
    if (c === "<") {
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
