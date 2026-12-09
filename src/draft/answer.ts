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
  /** See Selection.fallback. */
  fallback: false | "lead" | "first-story";
  checks: CopyCheckResult[];
}

const MAX_SENTENCES = 4;
const MIN_SENTENCES = 1;
const STOPWORDS = new Set(
  "about after also and any are because been but can did does for from had has have how into its not our out that the their them then there these they this those was were what when where which who why will with would you your tell time describe give example share walk through most more much very really some each every ever one two three four five first last year years month months see yourself want join hear need like get make made use used using new".split(" "),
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

/** A bullet or numbered list item: "- ", "* ", "+ ", "1. " or "1) ". */
const LIST_ITEM = /^(?:[-*+]|\d{1,3}[.)])\s+/;

function splitSentences(lines: string[]): string[] {
  const out: string[] = [];
  let prose = "";
  const flush = () => {
    for (const s of prose.split(/(?<=[.!?])\s+/)) addSentence(out, s);
    prose = "";
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (LIST_ITEM.test(line)) {
      flush();
      addSentence(out, line.replace(LIST_ITEM, ""));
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

/**
 * Small groups of related words, so "reduced costs" meets "saved £86k" and "worked across teams" meets
 * "handoffs between sales and support". Deliberately short and plain: this is word matching, not meaning.
 */
const RELATED: readonly (readonly string[])[] = [
  ["cost", "saving", "save", "spend", "budget", "money", "cheaper", "expense", "surcharge", "overspend"],
  ["revenue", "sales", "growth", "grow", "income", "upsell", "pricing", "price", "repricing", "margin"],
  ["data", "analysis", "analytics", "analyse", "analyze", "model", "spreadsheet", "report", "reporting", "metric", "dashboard", "numbers", "insight"],
  ["process", "workflow", "handoff", "checklist", "procedure", "operations", "backlog"],
  ["team", "colleague", "across", "between", "stakeholder", "department", "together", "collaborate", "collaboration", "cross"],
  ["customer", "client", "account", "user"],
  ["improve", "improvement", "faster", "reduce", "fell", "efficiency", "speed", "quicker", "shorter"],
  ["negotiate", "negotiation", "renegotiate", "contract", "supplier", "vendor", "carrier", "deal"],
  ["lead", "leadership", "manage", "manager", "ownership", "owned"],
  ["event", "conference", "trade show", "expo", "stand", "booth", "meetup"],
  ["mentor", "coach", "train", "training", "develop", "promote", "promoted", "hire", "hiring", "recruit", "interview"],
  ["build", "built", "create", "created", "launch", "launched", "designed"],
];

/**
 * Two words match when equal, or when they differ only by an ending: "process" meets "processes" and
 * "improve" meets "improvement". A short word must be the whole start of the longer one with at most two
 * letters more ("save" and "saved", "team" and "teams"), so "work" does not meet "workflow" and "book"
 * does not meet "bookings".
 */
export function wordsMatch(a: string, b: string): boolean {
  if (a === b) return true;
  const short = Math.min(a.length, b.length);
  const diff = Math.abs(a.length - b.length);
  if (short < 4) return false;
  let common = 0;
  while (common < short && a[common] === b[common]) common++;
  if (short <= 5) return common === short && diff <= 2;
  return common >= short - 2 && diff <= 4;
}

/** Distinct content words in the text. */
export function contentWords(text: string): Set<string> {
  const words = new Set<string>();
  for (const w of foldForMatch(text).split(" ")) if (w.length >= 3 && !STOPWORDS.has(w)) words.add(w);
  return words;
}

function groupsOf(words: Iterable<string>): Set<number> {
  const groups = new Set<number>();
  for (const w of words) RELATED.forEach((g, i) => { if (g.some((m) => m.split(" ").some((part) => wordsMatch(w, part)))) groups.add(i); });
  return groups;
}

interface Query {
  words: Set<string>;
  groups: Set<number>;
}

function makeQuery(text: string): Query {
  const words = contentWords(text);
  return { words, groups: groupsOf(words) };
}

/**
 * How well a text answers a query.
 * - Each question word with a direct hit scores once: 4 for the same word or a long word with another ending
 *   ("processes" for "process"), 2 for a short word with another ending ("booked" for "book"), which is
 *   often a coincidence.
 * - Each related-word group the question touches scores 3, once, if the text has a word from it ("handoff"
 *   for "process") and no question word from that group already hit directly. Counting a group once stops
 *   one word ("sales") from scoring for "pricing", "grow" and "revenue" at the same time.
 * `breadth` counts the text's words that hit the query, and breaks ties toward the story that says more about it.
 */
function relevance(q: Query, text: string): { score: number; breadth: number } {
  const words = [...contentWords(text)];
  const textGroups = groupsOf(words);
  const covered = new Set<number>();
  let score = 0;
  for (const qw of q.words) {
    const variant = words.find((w) => wordsMatch(qw, w));
    if (!variant) continue;
    score += words.includes(qw) || Math.min(variant.length, qw.length) >= 6 ? 4 : 2;
    for (const g of groupsOf([qw])) covered.add(g);
  }
  for (const g of q.groups) if (!covered.has(g) && textGroups.has(g)) score += 3;
  let breadth = 0;
  for (const w of words) if ([...q.words].some((qw) => wordsMatch(qw, w)) || [...groupsOf([w])].some((g) => q.groups.has(g))) breadth++;
  return { score, breadth };
}

const HAS_NUMBER = /\d/;

/**
 * A sentence that leans on an earlier one ("It cut...", "Repricing those accounts...", "The new process...",
 * "Errors also fell") reads wrongly once the sentence before it is gone, so it may only follow its own
 * story's earlier sentences. A story's first sentence is always allowed: it is where the user starts.
 */
const REFERS_BACK = [
  /\b(?:it|its|this|that|these|those|they|them|their|he|she|his|her|him)\b/i,
  /\balso\b/i,
  /^(?:then|after that|afterwards|as a result|so|but|and|still|again|later|meanwhile|next|finally)\b/i,
  /^the (?:new|same|change|changes|result|results|effect|rest|fix|move|outcome|switch)\b/i,
];

export function standsAlone(sentence: string): boolean {
  return !REFERS_BACK.some((re) => re.test(sentence));
}

/**
 * A story must score at least this to answer: one exact word or one related word is enough, but a short
 * word with another ending alone (2) is too easy a coincidence, such as "book" and "booked".
 */
const MIN_SCORE = 3;

/** The second story must match the question about as well as two exact words do before it adds a sentence. */
const SECOND_STORY_MIN_SCORE = 8;

/** Questions that ask for any strong example; when nothing matches by word, the first story answers them. */
const GENERIC_QUESTION = /\b(?:achievement|achievements|accomplish\w*|proud|proudest|biggest|impact|success\w*|best work|strongest|most significant|highlight)\b/i;

export interface StoryPick {
  story: Story;
  sentences: string[];
}

export interface Selection {
  picks: StoryPick[];
  /**
   * How a general "your best work" question with no matching words was answered: from the story that best
   * fits the lead, or from the first story in the file. False when the question's own words picked the story.
   */
  fallback: false | "lead" | "first-story";
}

/**
 * Picks the 1 or 2 stories that best match the question, then 1 to 4 of their sentences.
 *
 * - The question decides. `context` (a lead's title and description) only re-ranks stories that already
 *   match the question, so adding a lead never makes the answer stop answering the question.
 * - The best story gives a run of up to 3 consecutive sentences that starts with one that stands alone,
 *   so every "it" and "those" still points where the user meant.
 * - A second story adds its first stand-alone sentence, only when it matches the question well.
 * - Ties go to the story with more matching words, then more figures, then file order.
 * - With no match, a general question ("your biggest achievement") gets the story that best fits the lead, or
 *   else the first story in the file; anything else gets null.
 */
export function selectStories(stories: Story[], question: string, context = ""): Selection | null {
  const q = makeQuery(question);
  const c = makeQuery(context);
  const numbers = (s: Story) => s.sentences.filter((t) => HAS_NUMBER.test(t)).length;
  const ranked = stories
    .map((story, index) => {
      const text = `${story.title} ${story.sentences.join(" ")}`;
      const r = relevance(q, text);
      // A question word in the story's own title is the strongest sign the user filed it under that topic.
      r.score += 3 * [...q.words].filter((qw) => [...contentWords(story.title)].some((t) => wordsMatch(qw, t))).length;
      return { story, index, ...r, ctx: context ? relevance(c, text).score : 0 };
    })
    .filter((r) => r.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score || b.ctx - a.ctx || b.breadth - a.breadth || numbers(b.story) - numbers(a.story) || a.index - b.index);

  let fallback: Selection["fallback"] = false;
  let first = ranked[0];
  if (!first) {
    if (!stories[0] || !GENERIC_QUESTION.test(question)) return null;
    // A general question has nothing to match, so the lead may choose; failing that, the user's first story.
    const byLead = context
      ? stories
          .map((story, index) => ({ story, index, score: 0, breadth: 0, ctx: relevance(c, `${story.title} ${story.sentences.join(" ")}`).score }))
          .filter((r) => r.ctx >= MIN_SCORE)
          .sort((a, b) => b.ctx - a.ctx || a.index - b.index)[0]
      : undefined;
    fallback = byLead ? "lead" : "first-story";
    first = byLead ?? { story: stories[0], index: 0, score: 0, breadth: 0, ctx: 0 };
  }

  const sentenceScore = (text: string) => relevance(q, text).score * 10 + (context ? relevance(c, text).score : 0) + (HAS_NUMBER.test(text) ? 1 : 0);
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

  const picks: StoryPick[] = [{ story: first.story, sentences: run(first.story, 3) }];
  const second = fallback ? undefined : ranked[1];
  const opener = second && second.score >= SECOND_STORY_MIN_SCORE ? second.story.sentences.find(standsAlone) : undefined;
  if (second && opener) picks.push({ story: second.story, sentences: [opener] });
  return { picks, fallback };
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

/** Drafts an answer, or returns null when no story relates to the question. `context` only re-ranks. */
export function draftAnswer(
  storyBankMarkdown: string,
  question: string,
  opts: { maxWords: number; bannedWords: string[] },
  context = "",
): StoryAnswer | null {
  const stories = parseStoryBank(storyBankMarkdown);
  const selection = selectStories(stories, question, context);
  if (!selection) return null;
  let sentences = selection.picks.flatMap((p) => p.sentences);
  // Short enough for the word limit if we can do it while keeping a real answer; the check reports the rest.
  // Dropping from the end keeps every remaining sentence after the ones it leans on.
  while (sentences.length > MIN_SENTENCES && countWords(sentences.join(" ")) > opts.maxWords) sentences = sentences.slice(0, -1);
  sentences = sentences.slice(0, MAX_SENTENCES);
  const text = sentences.join(" ");
  const used = selection.picks.filter((p) => p.sentences.some((t) => sentences.includes(t)));
  return {
    text,
    stories: used.map((p) => p.story.title),
    fallback: selection.fallback,
    checks: [...copyChecks(text, opts), numbersTraceable(text, storyBankMarkdown)],
  };
}
