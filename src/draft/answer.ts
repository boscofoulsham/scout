// Story-bank answers. Deterministic and extractive: an answer is made only of sentences copied (or lightly
// trimmed) from the user's own story bank, so it can never state a fact the user did not write down.
import type { CopyCheckResult } from "../types.ts";
import { escapeRegExp, foldForMatch } from "../util/text.ts";
import { copyChecks, countWords } from "./checks.ts";

export interface Story {
  title: string;
  /** Sentences in file order, bullet markers removed. */
  sentences: string[];
}

export interface StoryAnswer {
  text: string;
  /** Titles of the stories the sentences came from, best match first. */
  stories: string[];
  checks: CopyCheckResult[];
}

const MAX_SENTENCES = 4;
const MIN_SENTENCES = 2;
const STOPWORDS = new Set(
  "about after also and any are because been but can did does for from had has have how into its not our out that the their them then there these they this those was were what when where which who why will with would you your tell time describe give example".split(" "),
);

/** Reads `## heading` sections. Text before the first heading (the file's own intro) belongs to no story. */
export function parseStoryBank(markdown: string): Story[] {
  const sections: { title: string; lines: string[] }[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^##\s+(.+?)\s*#*\s*$/.exec(line);
    const last = sections.at(-1);
    if (heading) sections.push({ title: heading[1] ?? "", lines: [] });
    else if (last && !/^#{1,6}\s/.test(line)) last.lines.push(line);
  }
  return sections
    .map((s) => ({ title: s.title, sentences: splitSentences(s.lines) }))
    .filter((s) => s.sentences.length > 0);
}

function splitSentences(lines: string[]): string[] {
  const out: string[] = [];
  let prose = "";
  const flush = () => {
    for (const s of prose.split(/(?<=[.!?])\s+/)) addSentence(out, s);
    prose = "";
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (/^[-*+]\s+/.test(line)) {
      flush();
      addSentence(out, line.replace(/^[-*+]\s+/, ""));
    } else if (line === "") flush();
    else prose += `${prose ? " " : ""}${line}`;
  }
  flush();
  return out;
}

function addSentence(out: string[], raw: string): void {
  // Light trim only: whitespace, markdown emphasis and a missing full stop. No rewording.
  const s = raw.replace(/[*_`]/g, "").replace(/\s+/g, " ").trim();
  if (s) out.push(/[.!?]$/.test(s) ? s : `${s}.`);
}

/** Distinct content words, with a trailing "s" folded so "contracts" meets "contract". */
export function contentWords(text: string): Set<string> {
  const words = new Set<string>();
  for (const w of foldForMatch(text).split(" ")) {
    if (w.length < 3 || STOPWORDS.has(w)) continue;
    words.add(w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w);
  }
  return words;
}

function overlap(words: Set<string>, text: string): number {
  let n = 0;
  for (const w of contentWords(text)) if (words.has(w)) n++;
  return n;
}

const HAS_NUMBER = /\d/;

/**
 * A sentence that leans on an earlier one ("It cut...", "Repricing those accounts...", "The team used it")
 * reads wrongly once the sentence before it is gone, so it may only follow its own story's earlier sentences.
 */
const REFERS_BACK = /\b(?:it|its|this|that|these|those|they|them|their|he|she|his|her)\b/i;

export function standsAlone(sentence: string): boolean {
  return !REFERS_BACK.test(sentence);
}

/** The second story must share at least this many content words with the query to be worth a sentence. */
const SECOND_STORY_MIN_OVERLAP = 2;

/**
 * Picks the 1 or 2 stories whose words best overlap the query, then 2 to 4 of their sentences. The
 * strongest story gives a run of up to 3 consecutive sentences that starts with one that stands alone, so
 * every "it" and "those" still points where the user meant. A second story adds its first stand-alone
 * sentence, and only when it shares at least two words with the query. Numbers break ties because a figure
 * is what makes an answer concrete. Returns null when no story shares a word with the query.
 */
export function selectStories(stories: Story[], query: string): { story: Story; sentences: string[] }[] | null {
  const words = contentWords(query);
  const ranked = stories
    .map((story, index) => ({ story, index, score: overlap(words, `${story.title} ${story.sentences.join(" ")}`) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 2);
  const [first, second] = ranked;
  if (!first) return null;

  const sentenceScore = (text: string) => overlap(words, text) * 2 + (HAS_NUMBER.test(text) ? 1 : 0);
  const run = (story: Story, length: number): string[] => {
    const s = story.sentences;
    let best = { start: 0, score: -1 };
    for (let start = 0; start < s.length; start++) {
      if (start > 0 && !standsAlone(s[start] ?? "")) continue;
      const score = s.slice(start, start + length).reduce((sum, text) => sum + sentenceScore(text), 0);
      if (score > best.score) best = { start, score };
    }
    return s.slice(best.start, best.start + length);
  };

  const picks = [{ story: first.story, sentences: run(first.story, 3) }];
  const opener = second && second.score >= SECOND_STORY_MIN_OVERLAP ? second.story.sentences.find(standsAlone) : undefined;
  if (second && opener) picks.push({ story: second.story, sentences: [opener] });
  return picks;
}

const NUMBER = /[£$€]\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:k|m|bn|million|billion))?\b|\d[\d,]*(?:\.\d+)?(?:\s?(?:%|percent|k|m|bn|million|billion)\b|%)?/gi;

/** Every figure in the text: plain numbers, percentages and money amounts, as written. */
export function numbersIn(text: string): string[] {
  return [...new Set((text.match(NUMBER) ?? []).map((n) => n.trim()))];
}

/** The check that keeps a draft honest: every figure must appear verbatim in the story bank. */
export function numbersTraceable(draft: string, storyBank: string): CopyCheckResult {
  const missing = numbersIn(draft).filter((n) => {
    // Not glued to other digits, so "12" does not pass because the bank says "120".
    const re = new RegExp(`(?<![\\p{N}.,])${escapeRegExp(n)}(?![\\p{N}]|[.,]\\p{N})`, "u");
    return !re.test(storyBank);
  });
  const total = numbersIn(draft).length;
  return {
    id: "numbers-traceable",
    passed: missing.length === 0,
    detail: missing.length
      ? `not in your story bank: ${missing.join(", ")}`
      : total === 0
        ? "no numbers in the draft"
        : `${total} number${total === 1 ? "" : "s"}, all found in your story bank`,
  };
}

/** Drafts an answer, or returns null when no story relates to the question. */
export function draftAnswer(
  storyBankMarkdown: string,
  query: string,
  opts: { maxWords: number; bannedWords: string[] },
): StoryAnswer | null {
  const stories = parseStoryBank(storyBankMarkdown);
  const picks = selectStories(stories, query);
  if (!picks) return null;
  let sentences = picks.flatMap((p) => p.sentences);
  // Short enough for the word limit if we can do it while keeping a real answer; the check reports the rest.
  while (sentences.length > MIN_SENTENCES && countWords(sentences.join(" ")) > opts.maxWords) sentences = sentences.slice(0, -1);
  sentences = sentences.slice(0, MAX_SENTENCES);
  const text = sentences.join(" ");
  return {
    text,
    stories: picks.map((p) => p.story.title),
    checks: [...copyChecks(text, opts), numbersTraceable(text, storyBankMarkdown)],
  };
}
