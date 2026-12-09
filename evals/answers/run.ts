// Eval for `scout answer`: does the question pick the story a person would, does an unrelated question get
// no draft, and does every draft read in order with every figure traceable? Deterministic, no API key.
//
//   node evals/answers/run.ts                     report every held-out test case and every gate
//   node evals/answers/run.ts --split dev         the dev set, the only one looked at while tuning
//   node evals/answers/run.ts --metric coherence  one gate on the test set as JSON (used by evals/suite.sh)
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { draftAnswer, parseStoryBank, selectStories, type Story, wordsMatch } from "../../src/draft/answer.ts";
import { foldForMatch } from "../../src/util/text.ts";

interface Case {
  bank: string;
  q: string;
  expect: string | null;
  context?: string;
  lead?: boolean;
}
interface Gate {
  min: number;
  about: string;
}

const { values } = parseArgs({ options: { metric: { type: "string" }, split: { type: "string", default: "test" } } });
if (values.split !== "dev" && values.split !== "test") throw new Error("--split is dev or test");
const here = (p: string) => new URL(p, import.meta.url);
const spec = JSON.parse(readFileSync(here(`${values.split}.json`), "utf8")) as { banks: Record<string, string>; cases: Case[] };
const gates = JSON.parse(readFileSync(here("thresholds.json"), "utf8")) as Record<string, Gate | string>;
const banks = Object.fromEntries(Object.entries(spec.banks).map(([k, p]) => [k, readFileSync(here(p), "utf8")]));
// The example pipeline's word limit (examples/jobs/pipeline.yml), so trimming to fit is part of what is measured.
const OPTS = { maxWords: 90, bannedWords: [] };

interface Row {
  c: Case;
  got: string | null;
  coherent: boolean;
  traceable: boolean;
  verbatim: boolean;
  /** The pick and the alternatives scout lists. */
  candidates: string[];
  /** Null when there is no draft or it is a general-question fallback; else whether the draft's own text has a matched word, at 90 and at 40 words. */
  hasMatch: boolean | null;
  /** Null when there is no draft; else whether the draft passed its word-limit check at 90 words. */
  withinLimit: boolean | null;
  /** Null when not measurable; else whether the 40- and 20-word drafts are as short as the rule allows. */
  tight: boolean | null;
  /** Null unless the whole story fits 90 words; else whether the draft includes the story's last sentence. */
  result: boolean | null;
  /** Null when no draft fits at any limit; else whether every fitting draft, at 90, 40, 30 and 20, is as long as fits. */
  fills: boolean | null;
}

/**
 * A draft that fits the limit is as long as fits when the story's next sentence (the one after the draft's last)
 * would take it over the limit, or there is no next sentence. Uses the story's own sentence list and plain word counts.
 */
function fillsLimit(question: string, bank: string, context: string, maxWords: number): boolean | null {
  const sel = selectStories(parseStoryBank(bank), question, context, { maxWords });
  const pick = sel?.picks[0];
  if (!sel || sel.fallback || !pick) return null;
  const drafted = pick.sentences.join(" ");
  if (words(drafted) > maxWords) return null;
  const end = pick.story.sentences.indexOf(pick.sentences.at(-1) ?? "");
  const next = pick.story.sentences[end + 1];
  return next === undefined || words(`${drafted} ${next}`) > maxWords;
}

const words = (t: string) => t.split(/\s+/).filter(Boolean).length;

/** The eval's own list of words that frame a question rather than say what it is about. */
const QUESTION_FILLER = new Set(
  "with have that this from your about what when where which while tell describe give example time made make made some more most into over they them their there were been would could should does done".split(" "),
);

/**
 * Written separately from the drafter's own rule, and deliberately strict: signs that a sentence may point back at
 * an earlier one, so it cannot open a draft. Any pronoun, any "this" or "that" (as in "I took that to finance",
 * where no list of verbs can be complete), or an opening that continues ("Also", "Then", "The result").
 */
const POINTS_BACK = [
  /\b(?:it|its|they|them|their|these|those|he|she|him|his|her|this|that)\b/i,
  /^(?:also|then|so|but|and|the (?:new|same|change|changes|result|results|rest|fix|move))\b/i,
  /\balso\b/i,
];
const pointsBack = (sentence: string) => POINTS_BACK.some((re) => re.test(sentence));

/** A pick is coherent when its sentences are consecutive in the story and the first one can open a draft. */
function coherentPick(story: Story, sentences: string[]): boolean {
  const at = story.sentences.indexOf(sentences[0] ?? "");
  if (at < 0 || story.sentences.slice(at, at + sentences.length).join("\n") !== sentences.join("\n")) return false;
  return at === 0 || !pointsBack(sentences[0] ?? "");
}

/**
 * At a tight limit, the draft must fit whenever some run that contains a match could, and otherwise be no longer
 * than the shortest such run. A run starts at a story's first sentence or one that stands alone and is any
 * sentences long; it contains a match when it has a question word or one of the draft's matched story words.
 */
function tightOk(question: string, bank: string, context: string, maxWords: number): boolean | null {
  const answer = draftAnswer(bank, question, { ...OPTS, maxWords }, context);
  const sel = selectStories(parseStoryBank(bank), question, context, { maxWords });
  if (!answer || answer.fallback || !sel) return null;
  const sentences = sel.picks[0]?.story.sentences ?? [];
  // Its own matching, not the drafter's: lower-case words compared on their first five letters, against the
  // question's longer words and the story words the draft says it matched.
  const stem = (w: string) => (w.length > 5 ? w.slice(0, 5) : w);
  const tokens = (t: string) => t.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const keys = new Set([...tokens(question).filter((w) => w.length >= 4 && !QUESTION_FILLER.has(w)), ...answer.matched.filter((m) => !m.endsWith("(title)")).flatMap((m) => tokens(storyWord(m)))].map(stem));
  const hasMatch = (text: string) => tokens(text).some((w) => keys.has(stem(w)));
  const runs: string[] = [];
  for (let start = 0; start < sentences.length; start++) {
    if (start > 0 && pointsBack(sentences[start] ?? "")) continue;
    for (let len = 1; start + len <= sentences.length; len++) {
      const run = sentences.slice(start, start + len).join(" ");
      if (hasMatch(run)) runs.push(run);
    }
  }
  if (runs.length === 0) return null;
  const got = words(answer.text);
  if (runs.some((r) => words(r) <= maxWords)) return got <= maxWords;
  return got <= Math.min(...runs.map(words));
}

/** The story's side of each "Matched on" label: "costs (related: saved)" -> "saved", "team (teams)" -> "teams", "carrier" -> "carrier". */
function storyWord(label: string): string {
  const inner = /\((?:related: )?([^)]+)\)/.exec(label)?.[1];
  return foldForMatch(inner ?? label);
}

/** True when the draft's own text contains at least one matched word, so the answer is about what was asked. */
function draftHasMatch(text: string, matched: string[]): boolean {
  const words = foldForMatch(text).split(" ");
  return matched.some((m) => words.some((w) => wordsMatch(storyWord(m), w)));
}

/**
 * One token with markdown marks removed from its edges only ("**checked" -> "checked", "`customer_ref`," ->
 * "customer_ref,"), so marks inside a word ("user_id") must survive in the draft. Written separately from the
 * drafter's own emphasis handling so the check is not the code grading itself.
 */
function edgeClean(token: string): string {
  return token.replace(/^[*_`]+/, "").replace(/[*_`]+(?=[.,;:!?)"']*$)/, "");
}

/**
 * The bank as one line of tokens, list markers dropped. A wrapped line joins the one above it; every list
 * item, paragraph and heading ends with " ¶", so a fragment cut from the middle of an item cannot pass.
 * A STAR-style label in emphasis ("**Situation:**", "_Result:_") is structure, like a list marker: it is
 * dropped and marks a boundary, so a draft may start after it but may not leave its text half-copied.
 */
function flatten(bank: string): string {
  let out = "";
  for (const raw of bank.split(/\r?\n/)) {
    const line = raw.trim().replace(/(\*\*|__|\*|_)[^*_\n]{1,40}?(?::\1|\1:)\s*/g, " ¶ ").trim();
    if (!line || /^#{1,6}\s/.test(line)) out += " ¶";
    else if (/^(?:[-*+]|\d{1,3}[.)])\s+/.test(line)) out += ` ¶ ${line.replace(/^(?:[-*+]|\d{1,3}[.)])\s+/, "")}`;
    else out += ` ${line}`;
  }
  return `${out} ¶`.split(/\s+/).filter(Boolean).map(edgeClean).join(" ");
}

/** True when the sentence is in the bank word for word, allowing only a full stop added where an item or paragraph ends. */
function inBank(sentence: string, flat: string): boolean {
  const s = sentence.split(/\s+/).map(edgeClean).join(" ");
  return flat.includes(` ${s} `) || (s.endsWith(".") && flat.includes(` ${s.slice(0, -1)} ¶`));
}

const rows: Row[] = spec.cases.map((c) => {
  const bank = banks[c.bank] ?? "";
  // The same options as the draft, so every check below is on the text the user actually gets.
  const selection = selectStories(parseStoryBank(bank), c.q, c.context ?? "", { maxWords: OPTS.maxWords });
  const answer = draftAnswer(bank, c.q, OPTS, c.context ?? "");
  const tight = draftAnswer(bank, c.q, { ...OPTS, maxWords: 40 }, c.context ?? "");
  // Stories picked on their title alone (every "Matched on" entry is "(title)") have no sentence to include.
  const titleOnly = (a: typeof answer) => a !== null && a.matched.length > 0 && a.matched.every((m) => m.endsWith("(title)"));
  const hasMatch =
    answer && !answer.fallback && !titleOnly(answer)
      ? draftHasMatch(answer.text, answer.matched) && (!tight || titleOnly(tight) || draftHasMatch(tight.text, tight.matched))
      : null;
  let coherent = true;
  // Checked at the 90-word limit and at tighter ones, where trimming most often starts a draft mid-story.
  const tighter = [40, 30, 20].map((maxWords) => selectStories(parseStoryBank(bank), c.q, c.context ?? "", { maxWords }));
  for (const sel of [selection, ...tighter]) {
    for (const pick of sel?.picks ?? []) if (!coherentPick(pick.story, pick.sentences)) coherent = false;
  }
  // A draft must start at the start of a sentence, not mid-way through one split at "e.g." or "Dr.".
  if (answer && !/^[\p{Lu}\p{N}£$€"'(]/u.test(answer.text)) coherent = false;
  const traceable = answer ? answer.checks.find((k) => k.id === "numbers-traceable")?.passed === true : true;
  const flat = flatten(bank);
  const verbatim = (selection?.picks ?? []).every((p) => p.sentences.every((t) => inBank(t, flat)));
  const candidates = selection ? [selection.picks[0]?.story.title ?? "", ...selection.alternatives.map((a) => a.title)] : [];
  const withinLimit = answer ? answer.checks.find((k) => k.id === "word-limit")?.passed === true : null;
  const t40 = tightOk(c.q, bank, c.context ?? "", 40);
  const t20 = tightOk(c.q, bank, c.context ?? "", 20);
  const tightness = t40 === null && t20 === null ? null : t40 !== false && t20 !== false;
  const story = selection?.picks[0]?.story;
  const last = story?.sentences.at(-1);
  const result = answer && story && last && words(story.sentences.join(" ")) <= OPTS.maxWords ? answer.text.includes(last) : null;
  const fillChecks = [90, 40, 30, 20].map((maxWords) => fillsLimit(c.q, bank, c.context ?? "", maxWords)).filter((f) => f !== null);
  const fills = fillChecks.length ? fillChecks.every(Boolean) : null;
  return { c, got: answer?.stories[0] ?? null, coherent, traceable, verbatim, candidates, hasMatch, withinLimit, tight: tightness, result, fills };
});

const ratio = (xs: Row[], ok: (r: Row) => boolean) => (xs.length ? Math.round((xs.filter(ok).length / xs.length) * 1000) / 1000 : 1);
const answerable = rows.filter((r) => r.c.expect !== null && !r.c.lead);
const drafted = rows.filter((r) => r.got !== null);
const metrics: Record<string, number> = {
  story_accuracy: ratio(answerable, (r) => r.got === r.c.expect),
  abstain_accuracy: ratio(rows.filter((r) => r.c.expect === null), (r) => r.got === null),
  coherence: ratio(drafted, (r) => r.coherent),
  numbers_traceable: ratio(drafted, (r) => r.traceable),
  verbatim: ratio(drafted, (r) => r.verbatim),
  candidates_include: ratio(answerable, (r) => r.c.expect !== null && r.candidates.includes(r.c.expect)),
  draft_has_match: ratio(rows.filter((r) => r.hasMatch !== null), (r) => r.hasMatch === true),
  within_limit: ratio(rows.filter((r) => r.withinLimit !== null), (r) => r.withinLimit === true),
  tight_limit: ratio(rows.filter((r) => r.tight !== null), (r) => r.tight === true),
  result_included: ratio(rows.filter((r) => r.result !== null), (r) => r.result === true),
  fills_limit: ratio(rows.filter((r) => r.fills !== null), (r) => r.fills === true),
  lead_keeps_question: ratio(rows.filter((r) => r.c.lead), (r) => r.got === r.c.expect),
};

if (values.metric) {
  const gate = gates[values.metric];
  const value = metrics[values.metric];
  if (typeof gate !== "object" || value === undefined) {
    console.error(`unknown metric: ${values.metric}`);
    process.exitCode = 2;
  } else {
    const pass = value >= gate.min;
    console.log(JSON.stringify({ metric: values.metric, kind: "gate", value, min: gate.min, pass }));
    if (!pass) process.exitCode = 1;
  }
} else {
  const unrelated = rows.filter((r) => r.c.expect === null && !r.c.lead).length;
  console.log(`scout answer eval, ${values.split} split: ${rows.length} cases (${answerable.length} answerable, ${unrelated} with no fitting story, ${rows.filter((r) => r.c.lead).length} with a lead)\n`);
  for (const r of rows) {
    const ok = r.got === r.c.expect && r.coherent && r.traceable && r.verbatim && r.hasMatch !== false && r.withinLimit !== false && r.tight !== false && r.fills !== false;
    console.log(`${ok ? "ok  " : "MISS"}  [${r.c.bank}${r.c.lead ? "+lead" : ""}] ${r.c.q}  ->  ${r.got ?? "(no draft)"}${ok ? "" : `  (expected ${r.c.expect ?? "no draft"}${r.c.expect && r.candidates.includes(r.c.expect) ? ", listed as an alternative" : ""}${r.coherent ? "" : ", incoherent"}${r.hasMatch === false ? ", draft has no matched word" : ""}${r.withinLimit === false ? ", over the word limit" : ""}${r.tight === false ? ", longer than needed at a tight limit" : ""}${r.result === false ? " (result left out)" : ""}${r.fills === false ? ", stops short of the limit" : ""}${r.verbatim ? "" : ", not verbatim"})`}`);
  }
  console.log("");
  let failed = false;
  for (const [name, gate] of Object.entries(gates)) {
    if (typeof gate !== "object") continue;
    const value = metrics[name] ?? 0;
    const pass = value >= gate.min;
    failed ||= !pass;
    console.log(`${pass ? "PASS" : "FAIL"}  ${name.padEnd(20)} ${String(value).padStart(6)}  (gate >= ${gate.min})  ${gate.about}`);
  }
  if (failed) process.exitCode = 1;
}
