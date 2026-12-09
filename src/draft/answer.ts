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
  /** See Selection. */
  matched: string[];
  weak: boolean;
  fallback: false | "lead" | "first-story";
  checks: CopyCheckResult[];
}

const MAX_SENTENCES = 3;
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
  ["improve", "improvement", "faster", "reduce", "fell", "efficiency", "speed", "quicker", "shorter", "lower", "cut"],
  ["negotiate", "negotiation", "renegotiate", "contract", "supplier", "vendor", "carrier"],
  ["lead", "leadership", "manage", "manager", "ownership", "owned"],
  ["event", "conference", "trade show", "expo", "stand", "booth", "meetup"],
  ["mentor", "coach", "train", "training", "develop", "promote", "promoted", "hire", "hiring", "recruit", "interview"],
  ["build", "built", "create", "created", "launch", "launched", "designed"],
];

/** Endings that change a word's form but not its topic. Anything else ("flow" in "workflow") is a different word. */
const ENDINGS = new Set(["", "s", "es", "d", "ed", "ing", "er", "ers", "ment", "ments", "ly", "ion", "ions", "ation", "ations", "e"]);

/**
 * Two words match when equal, or when they share a stem and each differs from it only by a known ending:
 * "process" meets "processes", "improve" meets "improvement", "save" meets "saved", "team" meets "teams".
 * "work" and "worked" do not meet "workflow", "career" does not meet "careful", and "general" does not
 * meet "generate".
 */
export function wordsMatch(a: string, b: string): boolean {
  if (a === b) return true;
  const short = Math.min(a.length, b.length);
  if (short < 4) return false;
  let common = 0;
  while (common < short && a[common] === b[common]) common++;
  // Try the shared start and a letter or two shorter, so "improve" and "improving" meet at "improv".
  for (let stem = common; stem >= 4 && stem >= common - 2; stem--) {
    if (ENDINGS.has(a.slice(stem)) && ENDINGS.has(b.slice(stem))) return true;
  }
  return false;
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
  // "deal with" is about coping, not a sales deal.
  const words = contentWords(text.replace(/\bdeal(?:ing|t)? with\b/gi, " "));
  return { words, groups: groupsOf(words) };
}

interface Hit {
  /** For display: the question word, and the story's word when it is a different form or a related word. */
  label: string;
  /** Question word or group, so a story's breadth of hits can be counted. */
  key: string;
  points: number;
}

/**
 * The hits a text has for a query.
 * - Each question word with a direct hit scores once: 4 for the same word or a long word with another ending
 *   ("processes" for "process"), 2 for a short word with another ending ("booked" for "book"), which is
 *   often a coincidence.
 * - Each related-word group the question touches scores 3, once, if the text has a word from it ("handoff"
 *   for "process") and no question word from that group already hit directly. Counting a group once stops
 *   one word ("sales") from scoring for "pricing", "grow" and "revenue" at the same time.
 */
function hits(q: Query, text: string): Hit[] {
  const words = [...contentWords(text)];
  const out: Hit[] = [];
  const covered = new Set<number>();
  for (const qw of q.words) {
    const variant = words.includes(qw) ? qw : words.find((w) => wordsMatch(qw, w));
    if (!variant) continue;
    out.push({ key: qw, label: variant === qw ? qw : `${qw} (${variant})`, points: variant === qw || Math.min(variant.length, qw.length) >= 6 ? 4 : 2 });
    for (const g of groupsOf([qw])) covered.add(g);
  }
  for (const g of q.groups) {
    if (covered.has(g)) continue;
    const word = words.find((w) => groupsOf([w]).has(g));
    if (!word) continue;
    const asked = [...q.words].find((qw) => groupsOf([qw]).has(g)) ?? "";
    out.push({ key: `group:${g}`, label: `${asked} (related: ${word})`, points: 3 });
  }
  return out;
}

const score = (hs: Hit[]) => hs.reduce((sum, h) => sum + h.points, 0);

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

/**
 * Questions that ask for a view, a habit or a plan rather than something done: "your leadership style",
 * "how would you approach...", "how do you handle conflict", "a mistake you made". A story bank holds
 * achievements, so these get a draft only on a strong match (at least two of the question's words, exactly).
 */
const OPINION_QUESTION =
  /\b(?:would you|style|philosophy|culture|values|mistake|failure|weakness|weaknesses|conflict|prioriti[sz]e|prioriti[sz]ing|difficult (?:colleague|stakeholder|person|people|customer|manager)|disagree\w*|feedback you|motivat\w*|first (?:\d+|thirty|sixty|ninety) days|first (?:week|month|term|year) here)\b/i;
const STRONG_SCORE = 8;

/** Questions that ask for any strong example; when nothing matches by word, the first story answers them. */
const GENERIC_QUESTION = /\b(?:achievement|achievements|accomplish\w*|proud|proudest|biggest|impact\w*|success\w*|best work|strongest|most significant|highlight)\b/i;

export interface StoryPick {
  story: Story;
  sentences: string[];
}

export interface Selection {
  picks: StoryPick[];
  /** What in the story matched the question, for display ("costs (related: saved)", "carrier"). Empty on a fallback. */
  matched: string[];
  /** True when only one word or group of the question matched, so the user should check the pick. */
  weak: boolean;
  /**
   * How a general "your best work" question with no matching words was answered: from the story that best
   * fits the lead, or from the first story in the file. False when the question's own words picked the story.
   */
  fallback: false | "lead" | "first-story";
}

/**
 * Picks the one story that best matches the question, then up to 3 consecutive sentences of it.
 *
 * - The question decides. `context` (a lead's title and description) only re-ranks stories that already
 *   match the question, so adding a lead never makes the answer stop answering the question.
 * - A hit on a word that most stories share (the same "ward" in every nursing story) counts half, so the
 *   story that is about the question wins over the one that merely mentions its setting.
 * - A question that asks for a view or a plan needs a strong match, or gets null.
 * - The run of sentences starts with one that stands alone, so every "it" and "those" still points where the
 *   user meant, and it is chosen for the sentences that match the question, with a figure as tie-break.
 * - Ties go to the story with more distinct hits, then more figures, then file order.
 * - With no match, a general question ("your biggest achievement") gets the story that best fits the lead, or
 *   else the first story in the file; anything else gets null.
 */
export function selectStories(stories: Story[], question: string, context = ""): Selection | null {
  const q = makeQuery(question);
  const c = makeQuery(context);
  const texts = stories.map((s) => `${s.title} ${s.sentences.join(" ")}`);
  const storyHits = texts.map((t) => hits(q, t));
  // How many stories each hit appears in, for the "most stories share it" discount.
  const df = new Map<string, number>();
  for (const hs of storyHits) for (const h of hs) df.set(h.key, (df.get(h.key) ?? 0) + 1);
  const common = (key: string) => stories.length >= 3 && (df.get(key) ?? 0) > stories.length / 2;
  const numbers = (s: Story) => s.sentences.filter((t) => HAS_NUMBER.test(t)).length;

  const ranked = stories
    .map((story, index) => {
      const hs = storyHits[index] ?? [];
      let total = hs.reduce((sum, h) => sum + (common(h.key) ? h.points / 2 : h.points), 0);
      // A question word in the story's own title is the strongest sign the user filed it under that topic.
      const title = [...contentWords(story.title)];
      total += 3 * [...q.words].filter((qw) => title.some((t) => wordsMatch(qw, t))).length;
      return { story, index, hs, score: total, ctx: context ? score(hits(c, texts[index] ?? "")) : 0 };
    })
    .filter((r) => r.score >= (OPINION_QUESTION.test(question) ? STRONG_SCORE : MIN_SCORE))
    .sort((a, b) => b.score - a.score || b.ctx - a.ctx || b.hs.length - a.hs.length || numbers(b.story) - numbers(a.story) || a.index - b.index);

  let fallback: Selection["fallback"] = false;
  let first = ranked[0];
  if (!first) {
    if (!stories[0] || !GENERIC_QUESTION.test(question)) return null;
    // A general question has nothing to match, so the lead may choose; failing that, the user's first story.
    const byLead = context
      ? stories
          .map((story, index) => ({ story, index, hs: [] as Hit[], score: 0, ctx: score(hits(c, texts[index] ?? "")) }))
          .filter((r) => r.ctx >= MIN_SCORE)
          .sort((a, b) => b.ctx - a.ctx || a.index - b.index)[0]
      : undefined;
    fallback = byLead ? "lead" : "first-story";
    first = byLead ?? { story: stories[0], index: 0, hs: [], score: 0, ctx: 0 };
  }

  const sentenceScore = (text: string) => score(hits(q, text)) * 10 + (context ? score(hits(c, text)) : 0) + (HAS_NUMBER.test(text) ? 1 : 0);
  const s = first.story.sentences;
  let best = { start: 0, score: -1 };
  for (let start = 0; start < s.length; start++) {
    if (start > 0 && !standsAlone(s[start] ?? "")) continue;
    const total = s.slice(start, start + MAX_SENTENCES).reduce((sum, text) => sum + sentenceScore(text), 0);
    if (total > best.score) best = { start, score: total };
  }
  return {
    picks: [{ story: first.story, sentences: s.slice(best.start, best.start + MAX_SENTENCES) }],
    matched: first.hs.map((h) => h.label),
    weak: !fallback && first.hs.length <= 1,
    fallback,
  };
}

const NUMBER = /[£$€]\s?\d+(?:,\d{3})*(?:\.\d+)?(?:\s?(?:k|m|bn|million|billion))?\b|\d+(?:,\d{3})*(?:\.\d+)?(?:\s?(?:%|percent|k|m|bn|million|billion)\b|%)?/gi;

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
    matched: selection.matched,
    weak: selection.weak,
    fallback: selection.fallback,
    checks: [...copyChecks(text, opts), numbersTraceable(text, storyBankMarkdown)],
  };
}
