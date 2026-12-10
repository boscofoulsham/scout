// Reading a markdown story bank: one "## heading" per story, split into sentences. Only structure and markup
// that is not the user's own prose is removed; every sentence is otherwise kept as written.
import { foldForMatch } from "../util/text.ts";
import { inlineText, readBlocks } from "./markdown.ts";

export interface Story {
  title: string;
  /** Sentences in file order, bullet markers removed. */
  sentences: string[];
}

/**
 * Reads `## heading` sections (a "---"-underlined heading counts too). Text before the first one (the file's own
 * intro), and after a `# heading` until the next story, belongs to no story. A `###` sub-heading is dropped and
 * ends a paragraph. Only the user's own prose is read: see readBlocks.
 */
export function parseStoryBank(markdown: string): Story[] {
  return readStories(markdown).filter((s) => s.sentences.length > 0);
}

/** Titles of stories with nothing to draft from (all code, quotes, tables, HTML or comments), so none vanish unseen. */
export function emptyStories(markdown: string): string[] {
  return readStories(markdown)
    .filter((s) => s.sentences.length === 0)
    .map((s) => s.title);
}

function readStories(markdown: string): Story[] {
  const stories: Story[] = [];
  let current: Story | null = null;
  for (const block of readBlocks(markdown)) {
    if (block.kind === "heading") {
      const title = inlineText(block.text);
      if (block.level === 2 && title) {
        current = { title, sentences: [] };
        stories.push(current);
      } else if (block.level <= 2) current = null;
    } else if (block.kind === "prose" && current) {
      for (const part of starBlocks(block.text)) for (const s of splitProse(inlineText(withoutStarLabels(part)))) addSentence(current.sentences, s);
    }
  }
  return stories;
}

/**
 * A STAR-style label in emphasis at the start of a sentence: "**Situation:**", "__Task:__", "_Result:_",
 * "*Action*:". It is structure, like a list marker, so it is dropped from the copied sentence.
 */
const STAR_LABEL = /^(\*\*|__|\*|_)[^*_\n]{1,40}?(?::\1|\1:)\s+/;
const STAR_LABEL_AFTER_SENTENCE = /([.!?]["')\]]?\s+)(\*\*|__|\*|_)[^*_\n]{1,40}?(?::\2|\2:)\s+/g;

/** A paragraph split before each line that opens with a STAR label, so "**Task:** ..." on its own line is its own block. */
function starBlocks(text: string): string[] {
  const parts: string[] = [];
  for (const line of text.split("\n")) {
    if (parts.length === 0 || STAR_LABEL.test(line)) parts.push(line);
    else parts[parts.length - 1] += `\n${line}`;
  }
  return parts;
}

function withoutStarLabels(text: string): string {
  return text.replace(STAR_LABEL, "").replace(STAR_LABEL_AFTER_SENTENCE, "$1");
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
  const re = /[.!?]+["')\]]?\s+(?=[\p{Lu}\p{N}£$€"'(])/gu;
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
  // Light trim only: whitespace and a missing full stop (none after a colon, which already ends the line). The
  // text has already been read as markdown (inlineText).
  const s = raw.replace(/\s+/g, " ").trim();
  if (s) out.push(/[.!?:]$/.test(s) ? s : `${s}.`);
}

/** The text of inline markdown: emphasis, code spans and links keep their words (see inlineText). */
export function stripEmphasis(text: string): string {
  return inlineText(text);
}

/** The story the user named: its exact title, or else the first whose title starts with the name, ignoring case and accents. */
export function findStory(stories: Story[], name: string): Story | undefined {
  const wanted = foldForMatch(name);
  if (!wanted) return undefined;
  return stories.find((st) => foldForMatch(st.title) === wanted) ?? stories.find((st) => foldForMatch(st.title).startsWith(wanted));
}
