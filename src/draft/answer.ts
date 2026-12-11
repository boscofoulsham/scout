// Story-bank answers. Deterministic and extractive: an answer is made only of sentences copied (or lightly
// trimmed) from the user's own story bank, so it can never state a fact the user did not write down.
import type { CopyCheckResult } from "../types.ts";
import { escapeRegExp } from "../util/text.ts";
import { copyChecks, countWords } from "./checks.ts";
import { asksForView, failureFit, failureStories, GENERIC_QUESTION, viewKind, YOUR_HARD_PART } from "./question.ts";
import { commentNotes, inlineText } from "./markdown.ts";
import { emptyStories, findStory, parseStoryBank, readStories, splitProse, stripEmphasis, type Story } from "./story-bank.ts";
import { contentWords, groupsOf, isPlural, wordsMatch } from "./words.ts";

export { asksForView, commentNotes, contentWords, emptyStories, readStories, failureFit, failureStories, findStory, inlineText, parseStoryBank, splitProse, stripEmphasis, viewKind, wordsMatch };
export type { FailureFit } from "./question.ts";
export type { Story } from "./story-bank.ts";

export interface StoryAnswer {
  text: string;
  /** Title of the story the sentences came from. */
  story: string;
  /** See Selection. */
  matched: string[];
  weak: boolean;
  storyMatched: string[];
  fallback: false | "lead" | "first-story" | "hard-moment";
  chosen: boolean;

  alternatives: { title: string; matched: string[] }[];
  checks: CopyCheckResult[];
}

/** Without a word limit (only in direct calls; the command always has one), a draft is at most this many sentences. */
const MAX_SENTENCES = 4;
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
  /** The question's own word (or its plural or a long form of it), not a related word or a loose ending. */
  exact: boolean;
  /** The question word this hit answers. */
  asked: string;
}

/**
 * The hits a text has for a query.
 * - Each question word with a direct hit scores once: 4 for the same word, its plural ("donors" for "donor")
 *   or a long word with another ending ("processes" for "process"); 2 for a short word with another ending
 *   ("booked" for "book"), which is often a coincidence.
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
    const same = variant === qw || Math.min(variant.length, qw.length) >= 6 || isPlural(qw, variant);
    out.push({ key: qw, label: variant === qw ? qw : `${qw} (${variant})`, points: same ? 4 : 2, exact: same, asked: qw });
    for (const g of groupsOf([qw])) covered.add(g);
  }
  for (const g of q.groups) {
    if (covered.has(g)) continue;
    const word = words.find((w) => groupsOf([w]).has(g));
    if (!word) continue;
    const asked = [...q.words].find((qw) => groupsOf([qw]).has(g)) ?? "";
    out.push({ key: `group:${g}`, label: `${asked} (related: ${word})`, points: 3, exact: false, asked });
  }
  return out;
}

const score = (hs: Hit[]) => hs.reduce((sum, h) => sum + h.points, 0);

/** How many of the text's words touch the question, directly or through a group: the story that says more about it. */
function breadth(q: Query, text: string): number {
  let n = 0;
  for (const w of contentWords(text)) if ([...q.words].some((qw) => wordsMatch(qw, w)) || [...groupsOf([w])].some((g) => q.groups.has(g))) n++;
  return n;
}

const HAS_NUMBER = /\d/;

/**
 * A sentence that leans on an earlier one ("It cut...", "Repricing those accounts...", "The new process...",
 * "Errors also fell") reads wrongly once the sentence before it is gone, so it may only follow its own
 * story's earlier sentences. A story's first sentence is always allowed: it is where the user starts.
 */
const REFERS_BACK = [
  // "that" counts wherever it is. It is often harmless ("a harness that compared..."), but it can point back after
  // almost any verb ("I took that to finance", "we rolled that out"), and no list of verbs is ever complete. A
  // sentence with "that" can still be drafted, just never as the first sentence of a run that starts mid-story.
  /\b(?:it|its|this|that|these|those|they|them|their|he|she|his|her|him)\b/i,
  /\b(?:also|then|again|instead|too|same)\b/i,
];

/**
 * How a sentence may open a draft that starts mid-story. A list of openers that point back ("However", "Two
 * weeks in", "Doing so") can never be complete, so this is the other way round: only a sentence about what the
 * user did ("I...", "We...", "My...", "Our...") or one dated on its own ("In 2023...", "In March 2024...") may.
 */
// "I'm", "We've" and the like match through "I" and "We": the apostrophe ends the word.
const OPENS_ALONE = /^(?:I|We|My|Our)\b|^(?:In|During|Since|From|By) (?:(?:early|late|mid-?)\s?)?(?:(?:January|February|March|April|May|June|July|August|September|October|November|December) )?(?:19|20)\d\d\b/;

export function standsAlone(sentence: string): boolean {
  // "IT" in capitals is the department, not the pronoun.
  const text = sentence.replace(/\bIT\b/g, "I.T.").replace(/^[“"'‘(]+/, "");
  return OPENS_ALONE.test(text) && !REFERS_BACK.some((re) => re.test(text));
}

/**
 * A story must score at least this to answer: one exact word or one related word is enough, but a short
 * word with another ending alone (2) is too easy a coincidence, such as "book" and "booked".
 */
const MIN_SCORE = 3;

export interface StoryPick {
  story: Story;
  sentences: string[];
}

export interface Selection {
  /** The story drafted from and the sentences copied from it. */
  pick: StoryPick;
  /** What in the story matched the question, for display ("costs (related: saved)", "carrier"). Empty on a fallback. */
  matched: string[];
  /** True when the story matched on one word or group of the question or less, or only on its title. */
  weak: boolean;
  /** Every match in the whole story, including sentences left out of the draft to fit the word limit. */
  storyMatched: string[];
  /**
   * How a general "your best work" question with no matching words was answered: from the story that best
   * fits the lead, or from the first story in the file. False when the question's own words picked the story.
   */
  fallback: false | "lead" | "first-story" | "hard-moment";
  /** True when the user named the story with --story. */
  chosen: boolean;
  /** Up to two other stories that also passed the bar, best first, with what matched in each. */
  alternatives: { title: string; matched: string[] }[];
}

const MAX_ALTERNATIVES = 2;

/** Extra points per question word in a story's title: the title says what the story is about, the body only mentions things. */
const TITLE_BONUS = 4;

/**
 * A hit's points for ranking. A word most stories share counts one point less, never below a related word's 3 or
 * a loose ending's 2, so it still beats a loose link. The bar a story must clear uses the full points instead.
 */
export function rankPoints(points: number, shared: boolean): number {
  return shared ? Math.max(points - 1, 2) : points;
}

/** What the story ranking compares, for one story. */
export interface Candidate {
  score: number;
  exact: number;
  ctx: number;
  breadth: number;
  figures: number;
  index: number;
}

/**
 * Orders two candidate stories, best first: higher score; then more of the question's own words; then the lead
 * (its title and description); then more of the story's words touching the question; then more figures; then
 * file order.
 */
export function compareCandidates(a: Candidate, b: Candidate): number {
  return b.score - a.score || b.exact - a.exact || b.ctx - a.ctx || b.breadth - a.breadth || b.figures - a.figures || a.index - b.index;
}

/**
 * How much one sentence counts when choosing which sentences to draft: matches with the question dominate (ten
 * times their points), then matches with the lead, then one point for a figure, which makes an answer concrete.
 */
export function sentenceWeight(questionPoints: number, leadPoints: number, hasFigure: boolean): number {
  return questionPoints * 10 + leadPoints + (hasFigure ? 1 : 0);
}

export interface Run {
  run: string[];
  score: number;
  fits: boolean;
  /** Ends on the story's last sentence, which is usually its result. */
  endsOnResult: boolean;
  /** Holds a sentence with one of the question's own words, not only a related word. */
  ownWord?: boolean;
  /** Starts at the story's first sentence. */
  opensStory?: boolean;
  /** Its word count and number of sentences, when already known (so a long run is never counted twice). */
  words?: number;
  sentences?: number;
}

/**
 * Which of two runs of sentences to draft, in order of priority:
 * 1. A run within the word limit beats one over it.
 * 2. Among runs that fit, one holding a sentence with the question's own words beats one that matches only
 *    through related words.
 * 3. Then one that ends on the story's result beats one that does not.
 * 4. Then the higher score (more matching sentences and figures), then the longer run, so a draft is as many
 *    sentences as fit.
 * Among runs that do not fit, the shorter wins (then the higher score), so a tight limit is missed by as little
 * as possible.
 */
export function betterRun(a: Run, b: Run, fromStart = false): boolean {
  if (a.fits !== b.fits) return a.fits;
  if (fromStart && a.fits && Boolean(a.opensStory) !== Boolean(b.opensStory)) return Boolean(a.opensStory);
  if (a.fits && Boolean(a.ownWord) !== Boolean(b.ownWord)) return Boolean(a.ownWord);
  if (a.fits && a.endsOnResult !== b.endsOnResult) return a.endsOnResult;
  if (a.fits) return a.score > b.score || (a.score === b.score && (a.sentences ?? a.run.length) > (b.sentences ?? b.run.length));
  const aWords = a.words ?? countWords(a.run.join(" "));
  const bWords = b.words ?? countWords(b.run.join(" "));
  return aWords < bWords || (aWords === bWords && a.score > b.score);
}

/**
 * Picks the one story that best matches the question, then as many consecutive sentences of it as fit the word limit.
 *
 * - The question decides. `context` (a lead's title and description) only re-ranks stories that already
 *   match the question, so adding a lead never makes the answer stop answering the question.
 * - A hit on a word that most stories share (the same "ward" in every nursing story) counts a point less, so
 *   the story that is about the question wins over the one that merely mentions its setting.
 * - A question that asks for a view or a plan (see asksForView) needs a strong match, or gets null.
 * - The run of sentences starts with one that stands alone, so every "it" and "those" still points where the
 *   user meant, and it is chosen for the sentences that match the question, with a figure as tie-break.
 * - Ties go to the story with more of the question's own words, then the lead, then more words touching the
 *   question, then more figures, then file order.
 * - With no match, a general question ("your biggest achievement") gets the story that best fits the lead, or
 *   else the first story in the file, flagged as weak. A view question never does ("your biggest weakness").
 * - `opts.story` names the story (exact title, or the start of one); the question then only picks sentences.
 */
export function selectStories(
  stories: Story[],
  question: string,
  context = "",
  opts: { story?: string; maxWords?: number } = {},
): Selection | null {
  const q = makeQuery(question);
  const c = makeQuery(context);
  const texts = stories.map((s) => `${s.title} ${s.sentences.join(" ")}`);
  const storyHits = texts.map((t) => hits(q, t));
  // How many stories each hit appears in, for the "most stories share it" discount.
  const df = new Map<string, number>();
  for (const hs of storyHits) for (const h of hs) df.set(h.key, (df.get(h.key) ?? 0) + 1);
  const common = (key: string) => stories.length >= 3 && (df.get(key) ?? 0) > stories.length / 2;
  const numbers = (s: Story) => s.sentences.filter((t) => HAS_NUMBER.test(t)).length;
  const exactHits = (hs: Hit[]) => hs.filter((h) => h.exact).length;
  const candidate = (r: { score: number; hs: Hit[]; ctx: number; breadth: number; story: Story; index: number }): Candidate => ({
    score: r.score, exact: exactHits(r.hs), ctx: r.ctx, breadth: r.breadth, figures: numbers(r.story), index: r.index,
  });
  // A view question is a view whatever else it contains: "your biggest weakness" is not a general achievement question.
  const fitting = failureStories(question, stories);
  const view = asksForView(question, stories, fitting);

  const scored = stories
    .map((story, index) => {
      const hs = storyHits[index] ?? [];
      // For ranking, a shared word counts one point less, never less than a related word, so it still beats a
      // loose link. The bar a story must clear uses the full points, so the discount never hides a real match.
      const discounted = hs.reduce((sum, h) => sum + rankPoints(h.points, common(h.key)), 0);
      // A question word in the story's own title is the strongest sign the user filed it under that topic.
      const title = [...contentWords(story.title)];
      const titleBonus = TITLE_BONUS * [...q.words].filter((qw) => title.some((t) => wordsMatch(qw, t))).length;
      const ctx = context ? score(hits(c, texts[index] ?? "")) : 0;
      return { story, index, hs, score: discounted + titleBonus, bar: score(hs) + titleBonus, ctx, breadth: breadth(q, texts[index] ?? "") };
    })
    .sort((a, b) => compareCandidates(candidate(a), candidate(b)));
  // A view question needs two of its own words in the story; anything else needs one word or a related word. A
  // question about the user's own hard moment ("a time you failed", "a time you disagreed") is never answered by
  // word matching: only from a failure-titled story (below) or with --story.
  const yourHardMoment = view && YOUR_HARD_PART.test(question);
  const ranked = yourHardMoment ? [] : scored.filter((r) => (view ? exactHits(r.hs) >= 2 : r.bar >= MIN_SCORE));

  let fallback: Selection["fallback"] = false;
  let chosen = false;
  let first = ranked[0];
  if (opts.story !== undefined) {
    // The user picked the story; the question only chooses which of its sentences to copy.
    const named = findStory(stories, opts.story);
    const match = scored.find((r) => r.story === named);
    if (!match) return null;
    first = match;
    chosen = true;
  } else if (!view && fitting.length > 0) {
    // A question about the user's own failure goes to a story they titled as one, the best-matching if several.
    first = scored.find((r) => fitting.includes(r.story));
    if (!first) return null;
    fallback = "hard-moment";
  } else if (!first) {
    if (!stories[0] || view || !GENERIC_QUESTION.test(question)) return null;
    // A general question has nothing to match, so the lead may choose; failing that, the user's first story.
    const byLead = context
      ? stories
          .map((story, index) => ({ story, index, hs: [] as Hit[], score: 0, bar: 0, ctx: score(hits(c, texts[index] ?? "")), breadth: 0 }))
          .filter((r) => r.ctx >= MIN_SCORE)
          .sort((a, b) => b.ctx - a.ctx || a.index - b.index)[0]
      : undefined;
    fallback = byLead ? "lead" : "first-story";
    first = byLead ?? { story: stories[0], index: 0, hs: [], score: 0, bar: 0, ctx: 0, breadth: 0 };
  }

  const s = first.story.sentences;
  // A run of sentences must contain one that matches the question, whenever the story has one, so a tight word
  // limit can never leave a draft that does not answer. Each candidate run is trimmed to the word limit from its
  // end, but never past its last matching sentence; if that sentence alone is over the limit it is still drafted,
  // and the word-limit check reports it.
  // Each sentence is scored once; runs are then built up with running totals, so a long story stays fast.
  const sentenceHits = s.map((text) => hits(q, text));
  const matches = sentenceHits.map((h) => h.length > 0);
  // Even with --story, the question picks the sentences: a run must hold a match whenever the story has one.
  // A failure story is chosen by its title, but what it shares with the question is still shown (and the run
  // order below already prefers sentences with the question's own words).
  const matchedOn = fallback === false || fallback === "hard-moment";
  // A failure story is drafted from its start (so the failure itself is told) and, like any story, with a sentence
  // that matches the question.
  const failureStory = fallback === "hard-moment";
  const anyMatch = !fallback || failureStory ? matches.some(Boolean) : false;
  const ownWords = sentenceHits.map((h) => h.some((x) => x.exact));
  const weights = s.map((text, i) => sentenceWeight(score(sentenceHits[i] ?? []), context ? score(hits(c, text)) : 0, HAS_NUMBER.test(text)));
  const wordCounts = s.map((text) => countWords(text));
  const canStart = s.map((text, i) => i === 0 || standsAlone(text));
  const fits = (words: number) => opts.maxWords === undefined || words <= opts.maxWords;
  // Every run of consecutive sentences is a candidate if it starts at the story's first sentence or one that
  // stands alone and, when the story has a matching sentence, contains one. With a word limit a run can be any
  // length; without one it is at most MAX_SENTENCES. betterRun picks between them (see its order). Once a run that
  // holds a match is over the limit, every longer run from the same start is longer and still over, so it can
  // never win and the loop moves on.
  let best: Run = { run: s.slice(0, 1), score: -1, fits: fits(wordCounts[0] ?? 0), endsOnResult: s.length === 1 };
  // Running totals, so a run's score, length and matches come from two lookups, and the first matching sentence at or
  // after each start, so a run with no match is never built. Each start then builds only runs that fit, plus the
  // first that does not: linear in the story's length for a given word limit.
  const sum = (xs: number[]) => xs.reduce<number[]>((acc, x) => (acc.push((acc.at(-1) ?? 0) + x), acc), [0]);
  const weightSum = sum(weights);
  const wordSum = sum(wordCounts);
  const ownSum = sum(ownWords.map((o) => (o ? 1 : 0)));
  const nextMatch: number[] = new Array(s.length + 1).fill(s.length);
  for (let i = s.length - 1; i >= 0; i--) nextMatch[i] = matches[i] ? i : (nextMatch[i + 1] ?? s.length);
  for (let start = 0; start < s.length; start++) {
    if (!canStart[start]) continue;
    const longest = opts.maxWords === undefined ? Math.min(s.length, start + MAX_SENTENCES) : s.length;
    const firstEnd = anyMatch ? (nextMatch[start] ?? s.length) + 1 : start + 1;
    for (let end = firstEnd; end <= longest; end++) {
      const words = (wordSum[end] ?? 0) - (wordSum[start] ?? 0);
      const candidate: Run = {
        run: [],
        words,
        sentences: end - start,
        score: (weightSum[end] ?? 0) - (weightSum[start] ?? 0),
        fits: fits(words),
        endsOnResult: end === s.length,
        ownWord: (ownSum[end] ?? 0) - (ownSum[start] ?? 0) > 0,
        opensStory: start === 0,
      };
      // The sentences are copied only for a new best, so a long run that loses costs nothing.
      if (best.score < 0 || betterRun(candidate, best, failureStory)) best = { ...candidate, run: s.slice(start, end) };
      if (!candidate.fits) break;
    }
  }
  const sentences = best.run;
  // What the user will read: matches in the drafted sentences, then question words found only in the title
  // (printed with the draft), marked as such. Nothing from sentences left out of the draft.
  const inDraft = matchedOn ? hits(q, sentences.join(" ")) : [];
  // Every kind of hit the title adds (its own word, another form, a related word) is listed, marked "(title)".
  const inTitleOnly = !matchedOn
    ? []
    : hits(q, first.story.title)
        .filter((h) => !inDraft.some((d) => d.key === h.key || d.asked === h.asked))
        .map((h) => `${h.label} (title)`);
  const shown = [...inDraft.map((h) => h.label), ...inTitleOnly];
  const pick = first.story;
  return {
    pick: { story: pick, sentences },
    matched: shown,
    // Weak when the story itself matched on one word or less, or the draft holds none of what matched.
    weak: !chosen && (fallback !== false || first.hs.length <= 1 || inDraft.length === 0),
    // What the story matched on, including sentences left out to fit the limit.
    storyMatched: matchedOn ? first.hs.map((h) => h.label) : [],
    fallback,
    chosen,
    // Other stories that passed the bar, so a wrong pick is one --story away from right.
    alternatives: ranked
      .filter((r) => r.story !== pick)
      .slice(0, MAX_ALTERNATIVES)
      .map((r) => ({ title: r.story.title, matched: r.hs.map((h) => h.label) })),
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
  /** The bank's markdown, or its stories already read (so a caller reads the bank once). */
  storyBank: string | Story[],
  question: string,
  opts: { maxWords: number; bannedWords: string[]; story?: string },
  context = "",
): StoryAnswer | null {
  const stories = typeof storyBank === "string" ? parseStoryBank(storyBank) : storyBank;
  const selection = selectStories(stories, question, context, { story: opts.story, maxWords: opts.maxWords });
  if (!selection) return null;
  const text = selection.pick.sentences.join(" ");
  return {
    text,
    story: selection.pick.story.title,
    matched: selection.matched,
    weak: selection.weak,
    storyMatched: selection.storyMatched,
    fallback: selection.fallback,
    chosen: selection.chosen,
    alternatives: selection.alternatives,
    // Every figure must come from the stories as read, so not from a comment, quote or code block either.
    checks: [...copyChecks(text, opts), numbersTraceable(text, stories.map((st) => st.sentences.join(" ")).join("\n"))],
  };
}
