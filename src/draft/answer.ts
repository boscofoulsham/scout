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
const STOPWORDS = new Set(
  "about after also and any are because been but can did does for from had has have how into its not our out that the their them then there these they this those was were what when where which who why will with would you your tell time describe give example share walk through most more much very really some each every ever one two three four five first last year years month months see yourself need like get got work worked working show showed shown showing demonstrate demonstrated make made use used using new went go going take took put without within above beyond below under over around just only even still quite well better best good great lot lots thing things way ways someone something people person situation".split(" "),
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
    const line = raw.trim();
    if (LIST_ITEM.test(line)) {
      flush();
      block = line.replace(LIST_ITEM, "");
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

/**
 * Small groups of related words, so "reduced costs" meets "saved £86k" and "worked across teams" meets
 * "handoffs between sales and support". Deliberately short and plain: this is word matching, not meaning.
 */
const RELATED: readonly (readonly string[])[] = [
  ["cost", "saving", "save", "spend", "budget", "money", "cheaper", "expense", "surcharge", "overspend"],
  ["revenue", "sales", "growth", "grow", "income", "upsell", "pricing", "price", "repricing", "margin"],
  ["data", "analysis", "analytics", "analyse", "analyze", "model", "spreadsheet", "report", "reporting", "metric", "dashboard", "numbers", "insight"],
  ["process", "workflow", "handoff", "checklist", "procedure", "operations", "backlog"],
  ["team", "colleague", "between", "stakeholder", "department", "together", "collaborate", "collaboration", "cross"],
  ["customer", "client", "account", "user"],
  // No group for "improve": "cut", "fell" and "faster" end almost every story, so "improved X" would meet them all.
  ["negotiate", "negotiation", "renegotiate", "contract", "supplier", "vendor", "carrier"],
  // Not "manager" (a person, not managing) or "owned" (too common an ending to a sentence about anything).
  ["lead", "led", "leadership", "manage", "ownership"],
  // Whole words only: "trade show" would let "show" (and "showed") in, and "stand" meets "stand-up".
  ["event", "conference", "trade", "tradeshow", "expo", "booth", "meetup", "webinar"],
  ["mentor", "coach", "train", "training", "develop", "promote", "promoted", "hire", "hiring", "recruit", "interview"],
  ["build", "built", "create", "created", "launch", "launched", "designed"],
];

/** Endings that change a word's form but not its topic. Anything else ("flow" in "workflow") is a different word. */
// "er" and "ers" are left out on purpose: "manager" is a person, "managed" an action.
const ENDINGS = new Set(["", "s", "es", "d", "ed", "ing", "ment", "ments", "ly", "ion", "ions", "ation", "ations", "e", "ure", "ures"]);

/**
 * Two words match when equal, or when they share a stem and each differs from it only by a known ending:
 * "process" meets "processes", "improve" meets "improvement", "save" meets "saved", "team" meets "teams".
 * "work" and "worked" do not meet "workflow", "career" does not meet "careful", and "general" does not
 * meet "generate".
 */
export function wordsMatch(a: string, b: string): boolean {
  if (a === b) return true;
  if (sameVerb(a, b)) return true;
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

/** Verb endings that keep a short stem's meaning: "save", "saved", "saving", "saves" all share "sav". */
const VERB_ENDINGS = new Set(["e", "es", "ed", "ing"]);

/** "saved" and "saving", "cared" and "caring": the same verb, though their shared start is only three letters. */
function sameVerb(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 4) return false;
  const stem = a.slice(0, 3);
  if (b.slice(0, 3) !== stem) return false;
  for (let len = Math.min(a.length, b.length); len >= 3; len--) {
    if (a.slice(0, len) === b.slice(0, len)) return VERB_ENDINGS.has(a.slice(len)) && VERB_ENDINGS.has(b.slice(len));
  }
  return false;
}

/** Distinct content words in the text. */
export function contentWords(text: string): Set<string> {
  const words = new Set<string>();
  for (const w of foldForMatch(text).split(" ")) if (w.length >= 3 && !STOPWORDS.has(w)) words.add(w);
  return words;
}

/**
 * Group membership is stricter than word matching: a word belongs to a group only as itself or with a plain
 * inflection ("costs", "saved", "training"). "short" is not "shorter" and "quickly" is not "quicker", so ordinary
 * words do not slip into the improvement group.
 */
const GROUP_ENDINGS = new Set(["", "e", "s", "es", "d", "ed", "ing"]);

function inGroup(w: string, member: string): boolean {
  if (w === member) return true;
  const short = Math.min(w.length, member.length);
  if (short < 4) return false;
  let common = 0;
  while (common < short && w[common] === member[common]) common++;
  for (let stem = common; stem >= 4 && stem >= common - 1; stem--) {
    if (GROUP_ENDINGS.has(w.slice(stem)) && GROUP_ENDINGS.has(member.slice(stem))) return true;
  }
  return false;
}

function groupsOf(words: Iterable<string>): Set<number> {
  const groups = new Set<number>();
  for (const w of words) RELATED.forEach((g, i) => { if (g.some((m) => m.split(" ").some((part) => inGroup(w, part)))) groups.add(i); });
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
  /** The question's own word (or its plural or a long form of it), not a related word or a loose ending. */
  exact: boolean;
  /** The question word this hit answers. */
  asked: string;
}

/** "donor" and "donors", "nurse" and "nurses", "box" and "boxes": the same word, however short. */
function isPlural(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return long === `${short}s` || long === `${short}es`;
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
  /\balso\b/i,
  /^(?:then|afterwards|as a result|so|but|and|yet|still|again|later|meanwhile|next|finally|eventually|since then|from then on|by then|in the end|by the end)\b/i,
  // Time phrases that count from something earlier: "Six months later", "After three months", "Within weeks",
  // "In the first term", "By the summer".
  /^(?:(?:[\w-]+ ){0,2}(?:days?|weeks?|months?|years?|quarters?|terms?) later|after (?:[\w-]+ ){0,2}(?:days?|weeks?|months?|years?|quarters?|terms?)|within (?:a |the )?(?:days?|weeks?|months?|a year|the year)|in the (?:first|second|third|next|following|same) (?:days?|weeks?|months?|years?|quarters?|terms?)|by the (?:summer|spring|autumn|winter|end of))\b/i,
  /^the (?:new|same|change|changes|result|results|effect|effects|rest|fix|move|outcome|outcomes|switch)\b/i,
  // Connectives that answer or turn on something earlier: "However,", "Instead,", "In response,", "Following the launch,".
  /^(?:however|instead|in response|in turn|afterward|following|nevertheless|nonetheless|therefore|thus|consequently|even so|at first|over time|soon after)\b/i,
];

export function standsAlone(sentence: string): boolean {
  // "IT" in capitals is the department, not the pronoun.
  const text = sentence.replace(/\bIT\b/g, "I.T.");
  return !REFERS_BACK.some((re) => re.test(text));
}

/**
 * A story must score at least this to answer: one exact word or one related word is enough, but a short
 * word with another ending alone (2) is too easy a coincidence, such as "book" and "booked".
 */
const MIN_SCORE = 3;

/**
 * Questions that ask for a view, a habit or a plan rather than something done. A story bank holds
 * achievements, so these get a draft only when a story contains at least two of the question's own words.
 * Any one of four signs is enough:
 * - Words that always name a view or plan: "style", "philosophy", "approach to", "weakness", "what ... means
 *   to you", "outside work", "your first 90 days".
 * - Words for the hard parts of work ("mistake", "failure", "setback", "conflict", "disagree", "culture",
 *   "values") when no story uses the word. "Describe a time you predicted failures" is a real question if a
 *   story is about failures; "Tell us about a time you disagreed with your manager" is a trick one if none
 *   is. With "your" in front ("your biggest failure"), or as something "you" did ("a time you failed", "a time
 *   you made a mistake"), they ask about the user, not a story's topic, and are answered only from a story the
 *   user titled as a hard moment ("Failed product launch").
 * - Hypothetical framing ("would", "could"), which an achievement never needs.
 * - Present framing ("How do you...", "Why do you...", "Are you...") with no sign of a past example ("Have
 *   you", "a time", "an example", "Tell us about") and not a general "your biggest achievement" question.
 */
const VIEW_WORDS =
  /\b(?:style|philosophy|approach to|your approach|weakness(?:es)?|prioriti[sz]\w*|motivat\w*|to you|describe you|see yourself|outside (?:of )?work|difficult (?:colleague|stakeholder|person|people|customer|client|manager|guest|patient)s?|first (?:\d+|thirty|sixty|ninety) days|first (?:week|month|term|year|weeks|months) here)\b/i;
const HARD_PARTS = /\b(mistakes?|failures?|failed|fail|setbacks?|regrets?|conflicts?|disagree\w*|disagreements?|missed|culture|values)\b/gi;
const YOUR_HARD_PART =
  /\byour (?:[\p{L}-]+ ){0,2}(?:mistakes?|failures?|setbacks?|regrets?|conflicts?|disagreements?|culture|values)\b|\byou (?:failed|fail|made (?:a|an) (?:\w+ )?(?:mistake|error)|got (?:it|something) wrong|messed up|missed|fell short|disagreed)\b/iu;
const PRESENT_FRAME = /\b(?:do you|will you|are you|is your|are your|you think|you feel|can you)\b/i;
/** Achievements never happen in the conditional, so "would", "could" and "should" always mark a plan, a hypothetical or a pitch. */
const HYPOTHETICAL = /\b(?:would|could|should)\b/i;
const PAST_FRAME = /\b(?:have you|has your|had you|did you|a time|an example|tell us about|describe (?:a|an|how you)|walk us through)\b/i;

/**
 * Why a question counts as a view: "hard-moment" when it asks about a mistake, failure, conflict or difficult
 * person (often in the past tense), "view" for a view, habit, plan or hypothetical, or null when it asks for
 * something done.
 */
export function viewKind(question: string, stories: Story[] = []): "hard-moment" | "view" | null {
  if (!asksForView(question, stories)) return null;
  const hard = YOUR_HARD_PART.test(question) || /\bdifficult\b/i.test(question) || [...question.matchAll(HARD_PARTS)].length > 0;
  return hard && !HYPOTHETICAL.test(question) && !/\b(?:style|philosophy|approach)\b/i.test(question) ? "hard-moment" : "view";
}

/** True when the question asks for a view, habit or plan. `stories` lets a story's own topic count as fair game. */
export function asksForView(question: string, stories: Story[] = []): boolean {
  if (VIEW_WORDS.test(question) || HYPOTHETICAL.test(question)) return true;
  // A question about the user's own failure or mistake is answerable only from a story the user titled as one.
  const failureStory = failureStories(question, stories).length > 0;
  if (YOUR_HARD_PART.test(question) && !failureStory) return true;
  const storyWords = stories.flatMap((st) => [...contentWords(`${st.title} ${st.sentences.join(" ")}`)]);
  for (const m of question.matchAll(HARD_PARTS)) {
    const word = foldForMatch(m[1] ?? "");
    if (failureStory && FAILURE_QUESTION.test(word)) continue;
    if (!storyWords.some((w) => w === word || wordsMatch(word, w))) return true;
  }
  // "What is your biggest achievement?" is present tense but asks for something done.
  return PRESENT_FRAME.test(question) && !PAST_FRAME.test(question) && !GENERIC_QUESTION.test(question);
}

/** A title that says the story is about the user's own hard moment: "Failed product launch", "A mistake I learned from". */
/** Questions about the user's own failure, mistake or setback (not a conflict or a difficult person). */
const FAILURE_QUESTION = /\b(?:mistakes?|failures?|failed|fail|setbacks?|regrets?|missed|went wrong|got (?:it|something) wrong|messed up|fell short)\b/i;

/** Words any failure question may carry that say nothing about which failure ("your biggest setback, how did you handle it"). */
const FAILURE_FRAME = /^(?:biggest|worst|faced?|handled?|handling|learn(?:ed|t)?|lessons?|recover(?:ed)?|overc[ao]me|deal|dealt|respond(?:ed)?|response)$/i;

/**
 * Stories titled as a failure that fit a question about the user's own failure: any such story when the question
 * names nothing else ("a time you made a mistake"); otherwise only one that shares a word with what it names
 * ("a mistake with a customer" needs a story that mentions customers).
 */
export function failureStories(question: string, stories: Story[]): Story[] {
  if (!FAILURE_QUESTION.test(question)) return [];
  const titled = stories.filter((s) => HARD_MOMENT_TITLE.test(s.title));
  const rest = question.replace(new RegExp(FAILURE_QUESTION.source, "gi"), " ");
  const named = [...contentWords(rest)].filter((w) => !FAILURE_FRAME.test(w) && !/^(?:something|anything|things?)$/i.test(w));
  if (named.length === 0) return titled;
  return titled.filter((s) => {
    const words = [...contentWords(`${s.title} ${s.sentences.join(" ")}`)];
    return named.some((w) => words.some((t) => wordsMatch(w, t)));
  });
}

const HARD_MOMENT_TITLE = /\b(?:failed|failure of|mistakes?|setbacks?|went wrong|lessons? learned|what i learned)\b/i;

export function hasHardMomentStory(stories: Story[]): boolean {
  return stories.some((st) => HARD_MOMENT_TITLE.test(st.title));
}

/** The story the user named: its exact title, or else the first whose title starts with the name, ignoring case and accents. */
export function findStory(stories: Story[], name: string): Story | undefined {
  const wanted = foldForMatch(name);
  if (!wanted) return undefined;
  return stories.find((st) => foldForMatch(st.title) === wanted) ?? stories.find((st) => foldForMatch(st.title).startsWith(wanted));
}

/** Questions that ask for any strong example; when nothing matches by word, the first story answers them. */
const GENERIC_QUESTION = /\b(?:achievement|achievements|accomplish\w*|proud|proudest|biggest|impact\w*|success\w*|best work|strongest|most significant|highlight)\b/i;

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
export function betterRun(a: Run, b: Run): boolean {
  if (a.fits !== b.fits) return a.fits;
  if (a.fits && Boolean(a.ownWord) !== Boolean(b.ownWord)) return Boolean(a.ownWord);
  if (a.fits && a.endsOnResult !== b.endsOnResult) return a.endsOnResult;
  if (a.fits) return a.score > b.score || (a.score === b.score && a.run.length > b.run.length);
  const aWords = countWords(a.run.join(" "));
  const bWords = countWords(b.run.join(" "));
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
  const view = asksForView(question, stories);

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
  // A view question needs two of its own words in the story; anything else needs one word or a related word.
  const ranked = scored.filter((r) => (view ? exactHits(r.hs) >= 2 : r.bar >= MIN_SCORE));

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
  } else if (!view && failureStories(question, stories).length > 0) {
    // A question about the user's own failure goes to a story they titled as one, the best-matching if several.
    const fitting = failureStories(question, stories);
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
  const anyMatch = !fallback ? matches.some(Boolean) : false;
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
  for (let start = 0; start < s.length; start++) {
    if (!canStart[start]) continue;
    const longest = opts.maxWords === undefined ? Math.min(s.length, start + MAX_SENTENCES) : s.length;
    let total = 0;
    let words = 0;
    let hasMatch = false;
    let own = false;
    for (let end = start + 1; end <= longest; end++) {
      total += weights[end - 1] ?? 0;
      words += wordCounts[end - 1] ?? 0;
      hasMatch ||= matches[end - 1] ?? false;
      own ||= ownWords[end - 1] ?? false;
      if (anyMatch && !hasMatch) continue;
      const candidate: Run = { run: s.slice(start, end), score: total, fits: fits(words), endsOnResult: end === s.length, ownWord: own };
      if (best.score < 0 || betterRun(candidate, best)) best = candidate;
      if (!candidate.fits) break;
    }
  }
  const sentences = best.run;
  // What the user will read: matches in the drafted sentences, then question words found only in the title
  // (printed with the draft), marked as such. Nothing from sentences left out of the draft.
  const inDraft = fallback ? [] : hits(q, sentences.join(" "));
  // Every kind of hit the title adds (its own word, another form, a related word) is listed, marked "(title)".
  const inTitleOnly = fallback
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
    storyMatched: fallback ? [] : first.hs.map((h) => h.label),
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
  storyBankMarkdown: string,
  question: string,
  opts: { maxWords: number; bannedWords: string[]; story?: string },
  context = "",
): StoryAnswer | null {
  const stories = parseStoryBank(storyBankMarkdown);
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
    checks: [...copyChecks(text, opts), numbersTraceable(text, storyBankMarkdown)],
  };
}
