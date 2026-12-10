// Word matching for story-bank answers: which words count, which forms of a word meet, and small groups of
// related words. Plain word matching, not meaning.
import { foldForMatch } from "../util/text.ts";

const STOPWORDS = new Set(
  "about after also and any are because been but can did does for from had has have how into its not our out that the their them then there these they this those was were what when where which who why will with would you your tell time describe give example share walk through most more much very really some each every ever one two three four five first last year years month months see yourself need like get got work worked working show showed shown showing demonstrate demonstrated make made use used using new went go going take took put without within above beyond below under over around just only even still quite well better best good great lot lots thing things way ways someone something people person situation".split(" "),
);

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
  ["fundraise", "fundraising", "funding", "grant", "donation", "donor"],
  ["accessible", "accessibility", "disabled", "disability", "wcag"],
  ["retention", "retain", "dropout", "attrition", "turnover", "churn"],
  ["onboarding", "induction", "starter", "newcomer", "welcome"],
];

/** Endings that change a word's form but not its topic. Anything else ("flow" in "workflow") is a different word. */
// "er" and "ers" are left out on purpose: "manager" is a person, "managed" an action.
const ENDINGS = new Set(["", "s", "es", "d", "ed", "ing", "ment", "ments", "ly", "ion", "ions", "ation", "ations", "e", "ure", "ures", "ship", "ships"]);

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
  // A three-letter word never meets another here: the shared start must be three letters and leave an ending on both.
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

export function groupsOf(words: Iterable<string>): Set<number> {
  const groups = new Set<number>();
  for (const w of words) RELATED.forEach((g, i) => { if (g.some((m) => m.split(" ").some((part) => inGroup(w, part)))) groups.add(i); });
  return groups;
}

/** "donor" and "donors", "nurse" and "nurses", "box" and "boxes": the same word, however short. */
export function isPlural(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return long === `${short}s` || long === `${short}es`;
}
