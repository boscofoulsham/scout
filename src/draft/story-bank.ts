// Reading a markdown story bank: one "## heading" per story, split into sentences. Only structure and markup
// that is not the user's own prose is removed; every sentence is otherwise kept as written.
import { foldForMatch } from "../util/text.ts";

export interface Story {
  title: string;
  /** Sentences in file order, bullet markers removed. */
  sentences: string[];
}

/** Reads `## heading` sections. Text before the first heading (the file's own intro) belongs to no story. */
export function parseStoryBank(markdown: string): Story[] {
  const sections: { title: string; lines: string[] }[] = [];
  // HTML comments are the user's private notes, never story text, even across lines.
  const text = markdown.replace(/<!--[\s\S]*?(?:-->|$)/g, "");
  let fence: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    // Fenced code blocks are not prose: skipped whole, fences included.
    const fenceMark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (fenceMark && fenceMark[0] === fence[0] && fenceMark.length >= fence.length) fence = null;
      continue;
    }
    if (fenceMark) {
      fence = fenceMark;
      continue;
    }
    const heading = /^##\s+(.+?)\s*#*\s*$/.exec(line);
    const last = sections.at(-1);
    if (heading) sections.push({ title: heading[1] ?? "", lines: [] });
    else if (last && !/^#{1,6}\s/.test(line)) last.lines.push(NOT_PROSE.test(line) ? "" : line);
  }
  return sections
    .map((s) => ({ title: s.title, sentences: splitSentences(s.lines) }))
    .filter((s) => s.sentences.length > 0);
}

/**
 * Lines that are not the user's own prose, read as blank lines: a quote ("> ..."), which is someone else's words;
 * a table row ("| ... |"); a footnote or link definition ("[^1]: ...", "[site]: https://..."); a rule ("---").
 */
const NOT_PROSE = /^\s*(?:>|\||\[[^\]]+\]:\s|(?:[-*_]\s*){3,}$)/;

/**
 * Inline markdown and HTML that is not text: an image goes; a link keeps its text and loses its address; a
 * footnote mark goes; struck-through text goes (the user deleted it); an HTML tag goes; a task-list box goes.
 */
export function stripMarkup(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/!\[[^\]]*\]\[[^\]]*\]/g, "")
    .replace(/\[\^[^\]]+\]/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1")
    .replace(/<(https?:\/\/[^>\s]+)>/g, "$1")
    .replace(/~~(?=\S)[^~]*?(?<=\S)~~/g, "")
    .replace(/<\/?[a-z][a-z0-9-]*(?:\s[^<>]*)?\/?>/gi, "")
    .replace(/^\[[ xX]\]\s+/, "");
}

/**
 * A STAR-style label in emphasis at the start of a sentence: "**Situation:**", "__Task:__", "_Result:_",
 * "*Action*:". It is structure, like a list marker, so it is dropped from the copied sentence.
 */
const STAR_LABEL = /^(\*\*|__|\*|_)[^*_\n]{1,40}?(?::\1|\1:)\s+/;

/** A bullet or numbered list item: "- ", "* ", "+ ", "1. " or "1) ". */
const LIST_ITEM = /^(?:[-*+]|\d{1,3}[.)])\s+/;

/**
 * Splits a story into sentences. A list item is one block, and a wrapped line (any non-blank line that is
 * not a new item) joins the block above it with a space, so "...plan for new\n  starters, cutting..." stays
 * one sentence. Each block is then split at sentence ends (see splitProse).
 */
function splitSentences(lines: string[]): string[] {
  const out: string[] = [];
  let block = "";
  const flush = () => {
    for (const s of splitProse(block)) addSentence(out, s);
    block = "";
  };
  for (const raw of lines) {
    const line = stripMarkup(raw.trim());
    if (LIST_ITEM.test(line)) {
      flush();
      block = stripMarkup(line.replace(LIST_ITEM, ""));
    } else if (STAR_LABEL.test(line)) {
      // "**Situation:** ..." on its own line starts a new block, like a list item.
      flush();
      block = line;
    } else if (line === "") flush();
    else block += `${block ? " " : ""}${line}`;
  }
  flush();
  return out;
}

/**
 * Abbreviations after which scout never ends a sentence. Some can end one ("...from Example Ltd. The plan..."),
 * but splitting there can also cut a sentence in two ("At Example Ltd. I replaced..."), and a run-on sentence
 * loses nothing while a cut one loses its start. Compared lower-case, without the stop.
 */
const ABBREVIATIONS = new Set(
  "e.g i.e vs cf al approx dept incl no nos fig mr mrs ms dr prof rev st sr jr mt etc ltd inc co corp plc llc est u.s u.k e.u".split(" "),
);

/**
 * Sentence ends: ".", "!" or "?" followed by a space and then a capital, a digit, a currency sign or a quote,
 * with any markdown marks in front of it.
 * Not after an abbreviation ("e.g.", "Dr.", "Ltd.") or a single initial ("J."), and never before a lower-case
 * word, so "e.g. pricing" and "Dr. Example" stay inside their sentence.
 */
export function splitProse(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  // Markdown marks may come first: "...stopped. **Action:** I..." and "...late. `ERP` records..." still split.
  const re = /[.!?]+["')\]]?\s+(?=[*_`]*[\p{Lu}\p{N}£$€"'(])/gu;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const before = text.slice(start, m.index + 1);
    const lastWord = (/(\S+)[.!?]+["')\]]?$/.exec(before.trimEnd())?.[1] ?? "").toLowerCase().replace(/[.]+$/, "");
    if (text[m.index] === "." && (ABBREVIATIONS.has(lastWord) || /^\p{L}$/u.test(lastWord))) continue;
    out.push(text.slice(start, m.index + m[0].trimEnd().length));
    start = m.index + m[0].length;
  }
  out.push(text.slice(start));
  return out.map((t) => t.trim()).filter(Boolean);
}

function addSentence(out: string[], raw: string): void {
  // Light trim only: a leading STAR label, whitespace, markdown emphasis in matched pairs (**bold**, *em*, _em_,
  // `code`) and a missing full stop. Marks inside a word stay, so "user_id" and "customer_ref" are copied as written.
  const s = stripEmphasis(raw.trim().replace(STAR_LABEL, "")).replace(/\s+/g, " ").trim();
  if (s) out.push(/[.!?]$/.test(s) ? s : `${s}.`);
}

/** Removes markdown emphasis that wraps whole words, and nothing else. */
export function stripEmphasis(text: string): string {
  return text
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, "$2")
    .replace(/(?<![\p{L}\p{N}*])\*(?=\S)(.+?)(?<=\S)\*(?![\p{L}\p{N}*])/gu, "$1")
    .replace(/(?<![\p{L}\p{N}_])_(?=\S)(.+?)(?<=\S)_(?![\p{L}\p{N}_])/gu, "$1");
}

/** The story the user named: its exact title, or else the first whose title starts with the name, ignoring case and accents. */
export function findStory(stories: Story[], name: string): Story | undefined {
  const wanted = foldForMatch(name);
  if (!wanted) return undefined;
  return stories.find((st) => foldForMatch(st.title) === wanted) ?? stories.find((st) => foldForMatch(st.title).startsWith(wanted));
}
