// What kind of question it is: a view, habit or plan; a hard moment; a question about the user's own failure; a
// general "your best work" question. A story bank holds things done, so these decide when there is nothing to draft.
import { contentWords, wordsMatch } from "./words.ts";
import type { Story } from "./story-bank.ts";
import { foldForMatch } from "../util/text.ts";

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
export const HARD_PARTS = /\b(mistakes?|failures?|failed|fail|setbacks?|regrets?|conflicts?|disagree\w*|disagreements?|culture|values)\b/gi;
export const YOUR_HARD_PART =
  /\byour (?:[\p{L}-]+ ){0,2}(?:mistakes?|failures?|setbacks?|regrets?|conflicts?|disagreements?|culture|values)\b|\byou (?:failed|fail|made (?:a|an) (?:\w+ )?(?:mistake|error)|got (?:it|something) wrong|messed up|missed|fell short|disagreed)\b/iu;
const PRESENT_FRAME = /\b(?:do you|will you|are you|is your|are your|you think|you feel|can you)\b/i;
/** Achievements never happen in the conditional, so "would", "could" and "should" always mark a plan, a hypothetical or a pitch. */
export const HYPOTHETICAL = /\b(?:would|could|should)\b/i;
const PAST_FRAME = /\b(?:have you|has your|had you|did you|a time|an example|tell us about|describe (?:a|an|how you)|walk us through)\b/i;

/**
 * Why a question counts as a view: "hard-moment" when it asks about a mistake, failure, conflict or difficult
 * person (often in the past tense), "view" for a view, habit, plan or hypothetical, or null when it asks for
 * something done.
 */
export function viewKind(question: string, stories: Story[] = []): "hard-moment" | "topic" | "view" | null {
  if (!asksForView(question, stories)) return null;
  const parts = [...question.matchAll(HARD_PARTS)].map((m) => (m[1] ?? "").toLowerCase());
  const hard = YOUR_HARD_PART.test(question) || /\bdifficult\b/i.test(question) || parts.some((p) => !TOPIC_PART.test(p));
  if (hard && !HYPOTHETICAL.test(question) && !/\b(?:style|philosophy|approach)\b/i.test(question)) return "hard-moment";
  // "Describe a time you improved team culture" is not a hard moment: it names a topic no story mentions.
  if (parts.length > 0 && !VIEW_WORDS.test(question) && !HYPOTHETICAL.test(question) && !PRESENT_ONLY(question)) return "topic";
  return "view";
}

/** Hard parts of work that are topics rather than moments: "culture", "values". */
const TOPIC_PART = /^(?:culture|values)$/;

/** Present framing with no sign of a past example ("How do you build culture?"). */
const PRESENT_ONLY = (question: string) => PRESENT_FRAME.test(question) && !PAST_FRAME.test(question);

/** True when the question asks for a view, habit or plan. `stories` lets a story's own topic count as fair game. */
export function asksForView(question: string, stories: Story[] = [], fitting: Story[] = failureStories(question, stories)): boolean {
  if (VIEW_WORDS.test(question) || HYPOTHETICAL.test(question)) return true;
  // A question about the user's own failure or mistake is answerable only from a story the user titled as one.
  const failureStory = fitting.length > 0;
  if (YOUR_HARD_PART.test(question) && !failureStory) return true;
  const storyWordSets = stories.map((st) => [...contentWords(`${st.title} ${st.sentences.join(" ")}`)]);
  const has = (words: string[], word: string) => words.some((w) => w === word || wordsMatch(word, w));
  const otherWords = [...contentWords(question)].filter((w) => !FAILURE_WORD.test(w));
  for (const m of question.matchAll(HARD_PARTS)) {
    const word = foldForMatch(m[1] ?? "");
    if (failureStory && FAILURE_WORD.test(word)) continue;
    // A story can make a hard word its topic ("predict pump failures"). For a failure word the same story must also
    // share another of the question's words, so "our site failed basic checks" does not answer "a failed launch
    // you led".
    const fair = storyWordSets.some((words) => has(words, word) && (!FAILURE_WORD.test(word) || otherWords.some((o) => has(words, o))));
    if (!fair) return true;
  }
  // "What is your biggest achievement?" is present tense but asks for something done.
  return PRESENT_FRAME.test(question) && !PAST_FRAME.test(question) && !GENERIC_QUESTION.test(question);
}

/** Questions about the user's own failure, mistake or setback (not a conflict or a difficult person). */
// "missed" alone is not a failure ("reduced missed appointments"); "you missed" is.
export const FAILURE_QUESTION = /\b(?:mistakes?|failures?|failed|fail|setbacks?|regrets?|you missed|went wrong|got (?:it|something) wrong|messed up|fell short)\b/i;

/** Failure words that make a story fair game only from its title. */
const FAILURE_WORD = /^(?:mistakes?|failures?|failed|fail|setbacks?|regrets?)$/i;

/** Words any failure question may carry that say nothing about which failure ("your biggest setback, how did you handle it"). */
// Words about what came after a failure ("how you fixed it", "what happened", "what you did next", "what you
// changed afterwards") say nothing about which failure, so a failure story need not mention them.
const FAILURE_FRAME = /^(?:biggest|worst|faced?|handled?|handling|learn(?:ed|t)?|lessons?|recover(?:ed)?|overc[ao]me|deal|dealt|respond(?:ed)?|response|fix(?:ed)?|right|correct(?:ed)?|happened|next|afterwards?|after|chang(?:e|ed)|resolv(?:e|ed)|sorted|outcome|career|job|professional(?:ly)?|life|role|workplace)$/i;

/** A title that says the story is about the user's own hard moment: "Failed product launch", "A mistake I learned from". */
export const HARD_MOMENT_TITLE = /\b(?:failed|failure of|mistakes?|setbacks?|went wrong|lessons? learned|what i learned)\b/i;

/** For a question about the user's own failure: the stories titled as one, what else the question names, and which fit. */
export interface FailureFit {
  titled: Story[];
  /** The question's other words ("customer" in "a mistake with a customer"). */
  named: string[];
  /** Titled stories that mention every one of `named`, or every titled story when the question names nothing else. */
  fitting: Story[];
}

/** How a question about the user's own failure, mistake or setback fits the bank; null for any other question. */
export function failureFit(question: string, stories: Story[]): FailureFit | null {
  if (!FAILURE_QUESTION.test(question)) return null;
  const titled = stories.filter((s) => HARD_MOMENT_TITLE.test(s.title));
  const rest = question.replace(new RegExp(FAILURE_QUESTION.source, "gi"), " ");
  const named = [...contentWords(rest)].filter((w) => !FAILURE_FRAME.test(w) && !/^(?:something|anything|things?)$/i.test(w));
  if (named.length === 0) return { titled, named, fitting: titled };
  const fitting = titled.filter((s) => {
    const words = [...contentWords(`${s.title} ${s.sentences.join(" ")}`)];
    return named.every((w) => words.some((t) => wordsMatch(w, t)));
  });
  return { titled, named, fitting };
}

/** Stories titled as a failure that fit a question about the user's own failure (see failureFit). */
export function failureStories(question: string, stories: Story[]): Story[] {
  return failureFit(question, stories)?.fitting ?? [];
}

/** Questions that ask for any strong example; when nothing matches by word, the first story answers them. */
export const GENERIC_QUESTION = /\b(?:achievement|achievements|accomplish\w*|proud|proudest|biggest|impact\w*|success\w*|best work|strongest|most significant|highlight)\b/i;
