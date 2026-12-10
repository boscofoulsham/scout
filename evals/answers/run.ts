// Eval for `scout answer`: does the question pick the story a person would, does an unrelated question get
// no draft, and does every draft read in order with every figure traceable? Deterministic, no API key.
//
//   node evals/answers/run.ts                     every gate on the held-out test split (totals only)
//   node evals/answers/run.ts --split fresh       every gate on the fresh held-out split, written in round 14
//   node evals/answers/run.ts --split dev         the dev set, the only one looked at while tuning, case by case
//   node evals/answers/run.ts --cases             also print each case of a held-out split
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

const { values } = parseArgs({ options: { metric: { type: "string" }, split: { type: "string", default: "test" }, cases: { type: "boolean" } } });
if (values.split !== "dev" && values.split !== "test" && values.split !== "fresh") throw new Error("--split is dev, test or fresh");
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
  /** Null when no fitting run ends on the result at any limit; else whether the draft ends on the result at each such limit. */
  resultWhenFits: boolean | null;
  /** Null when there is no draft; else whether it is free of markdown marks. */
  noMarkdown: boolean | null;
}

/** Markdown left in a draft: bold or code marks anywhere, or _ or * at the edge of a word. */
const MARKDOWN_LEFT = /\*\*|`|(?:^|\s)[_*]|[_*](?=[\s.,;:!?]|$)|\]\(|!\[|\[\^|\[[ xX]\]|~~|<!--|-->|<\/?[a-zA-Z][^<>]*>|(?:^|[.!?]\s)>\s|\|/;

/**
 * When some run that may start there (the story's first sentence, or one that does not point back), contains a
 * question word or matched word, ends on the story's last sentence and fits the limit, the draft must end on that
 * last sentence. Uses the eval's own sentence-start and word rules.
 */
function resultWhenFitsAt(question: string, bank: string, context: string, maxWords: number): boolean | null {
  const answer = draftAnswer(bank, question, { ...OPTS, maxWords }, context);
  const sel = selectStories(parseStoryBank(bank), question, context, { maxWords });
  const pick = sel?.pick;
  if (!answer || answer.fallback || !pick) return null;
  const s = pick.story.sentences;
  // Exact words only (the question's own, and the story words the draft says it matched), so this check never
  // counts a sentence as matching when the drafter would not ("auditors" for "audit").
  const tokens = (t: string) => t.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const keys = new Set([...tokens(question).filter((w) => w.length >= 4 && !QUESTION_FILLER.has(w)), ...answer.matched.filter((m) => !m.endsWith("(title)")).flatMap((m) => tokens(storyWord(m)))]);
  const hasMatch = (t: string) => tokens(t).some((w) => keys.has(w));
  // From round 17 the drafter first prefers a run with the question's own words, then one ending on the result.
  // What counts as the question's own word is the drafter's (wordsMatch with a plural or a long form): this check
  // is about which run is chosen, not about word matching, which the other gates measure.
  const own = [...tokens(question)].filter((w) => w.length >= 3 && !QUESTION_FILLER.has(w));
  const ownIn = (t: string) =>
    tokens(t).some((w) => own.some((o) => o === w || ((w === `${o}s` || o === `${w}s` || Math.min(o.length, w.length) >= 6) && wordsMatch(o, w))));
  const runs: { text: string; endsOnResult: boolean }[] = [];
  for (let start = 0; start < s.length; start++) {
    if (start > 0 && pointsBack(s[start] ?? "")) continue;
    for (let end = start + 1; end <= s.length; end++) {
      const text = s.slice(start, end).join(" ");
      if (words(text) <= maxWords && hasMatch(text)) runs.push({ text, endsOnResult: end === s.length });
    }
  }
  if (runs.length === 0) return null;
  const drafted = pick.sentences.join(" ");
  const ownRuns = runs.filter((r) => ownIn(r.text));
  // 1. A fitting run with the question's own words exists: the draft must have them.
  if (ownRuns.length && !ownIn(drafted)) return false;
  // 2. Among the runs the drafter may choose from, one ending on the result fits: the draft must end on it.
  const pool = ownRuns.length ? ownRuns : runs;
  if (!pool.some((r) => r.endsOnResult)) return null;
  return pick.sentences.at(-1) === s.at(-1);
}

/**
 * A draft that fits the limit is as long as fits when the story's next sentence (the one after the draft's last)
 * would take it over the limit, or there is no next sentence. Uses the story's own sentence list and plain word counts.
 */
function fillsLimit(question: string, bank: string, context: string, maxWords: number): boolean | null {
  const sel = selectStories(parseStoryBank(bank), question, context, { maxWords });
  const pick = sel?.pick;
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
  "with have that this from your about what when where which while tell describe give example time times made make some more most into over under around through after before during they them their there were been would could should does done".split(" "),
);

/**
 * Written separately from the drafter's own rule, and deliberately strict: signs that a sentence may point back at
 * an earlier one, so it cannot open a draft. Any pronoun, any "this" or "that" (as in "I took that to finance",
 * where no list of verbs can be complete), or an opening that continues ("Also", "Then", "The result").
 */
const POINTS_BACK = [
  /\b(?:it|its|they|them|their|these|those|he|she|him|his|her|this|that)\b/i,
  /^(?:also|then|so|but|and|yet|still|again|later|meanwhile|next|finally|eventually|afterwards|after that|as a result|since then|from then on|by then|in the end|by the end|the)\b/i,
  // Time phrases that count from something earlier, written as a looser rule than the drafter's.
  /^(?:[\w-]+ ){1,2}(?:days?|weeks?|months?|years?|quarters?|terms?) later\b|^within\b|^in the (?:first|second|third|next|following|same)\b|^by the\b|^after\b|^following\b/i,
  // Connectives that turn on something earlier.
  /^(?:however|instead|in response|in turn|afterward|nevertheless|nonetheless|therefore|thus|consequently|even so|at first|over time|soon after)\b/i,
  /\balso\b/i,
];
// "IT" in capitals is the department, not the pronoun.
const pointsBackRaw = (sentence: string) => POINTS_BACK.some((re) => re.test(sentence.replace(/\bIT\b/g, "I.T.")));
const pointsBack = pointsBackRaw;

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
  const sentences = sel.pick.story.sentences ?? [];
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
  let inFence = false;
  for (const raw of bank.replace(/<!--[\s\S]*?(?:-->|$)/g, "").split(/\r?\n/)) {
    // Code fences, quotes, table rows, footnote and link definitions and rules are not the user's prose.
    if (/^\s*(?:```|~~~)/.test(raw)) {
      inFence = !inFence;
      out += " ¶";
      continue;
    }
    if (inFence || /^\s*(?:>|\||\[[^\]]+\]:\s|(?:[-*_]\s*){3,}$)/.test(raw)) {
      out += " ¶";
      continue;
    }
    // Inline: images, footnote marks, struck text, HTML tags and task boxes go; a link keeps its text.
    const inline = raw
      .replace(/!\[[^\]]*\](?:\([^)]*\)|\[[^\]]*\])/g, "")
      .replace(/\[\^[^\]]+\]/g, "")
      .replace(/\[([^\]]+)\](?:\([^)]*\)|\[[^\]]*\])/g, "$1")
      .replace(/<(https?:[^>\s]+)>/g, "$1")
      .replace(/~~[^~]*~~/g, "")
      .replace(/<\/?[a-zA-Z][^<>]*>/g, "")
      .replace(/^(\s*(?:[-*+]|\d{1,3}[.)])\s+)\[[ xX]\]\s+/, "$1");
    const line = inline.trim().replace(/(\*\*|__|\*|_)[^*_\n]{1,40}?(?::\1|\1:)\s*/g, " ¶ ").trim();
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
    if (sel && !coherentPick(sel.pick.story, sel.pick.sentences)) coherent = false;
  }
  // A draft must start at the start of a sentence, not mid-way through one split at "e.g." or "Dr.".
  if (answer && !/^[\p{Lu}\p{N}£$€"'(]/u.test(answer.text)) coherent = false;
  const traceable = answer ? answer.checks.find((k) => k.id === "numbers-traceable")?.passed === true : true;
  const flat = flatten(bank);
  const verbatim = (selection?.pick.sentences ?? []).every((t) => inBank(t, flat));
  const candidates = selection ? [selection.pick.story.title ?? "", ...selection.alternatives.map((a) => a.title)] : [];
  const withinLimit = answer ? answer.checks.find((k) => k.id === "word-limit")?.passed === true : null;
  const t40 = tightOk(c.q, bank, c.context ?? "", 40);
  const t20 = tightOk(c.q, bank, c.context ?? "", 20);
  const tightness = t40 === null && t20 === null ? null : t40 !== false && t20 !== false;
  const story = selection?.pick.story;
  const last = story?.sentences.at(-1);
  const result = answer && story && last && words(story.sentences.join(" ")) <= OPTS.maxWords ? answer.text.includes(last) : null;
  const fillChecks = [90, 40, 30, 20].map((maxWords) => fillsLimit(c.q, bank, c.context ?? "", maxWords)).filter((f) => f !== null);
  const fills = fillChecks.length ? fillChecks.every(Boolean) : null;
  const resultChecks = [90, 40, 30, 20].map((maxWords) => resultWhenFitsAt(c.q, bank, c.context ?? "", maxWords)).filter((f) => f !== null);
  const resultWhenFits = resultChecks.length ? resultChecks.every(Boolean) : null;
  const noMarkdown = answer ? !MARKDOWN_LEFT.test(answer.text) : null;
  return { c, got: answer?.story ?? null, coherent, traceable, verbatim, candidates, hasMatch, withinLimit, tight: tightness, result, fills, resultWhenFits, noMarkdown };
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
  result_when_fits: ratio(rows.filter((r) => r.resultWhenFits !== null), (r) => r.resultWhenFits === true),
  no_markdown: ratio(rows.filter((r) => r.noMarkdown !== null), (r) => r.noMarkdown === true),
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
  const noFit = rows.filter((r) => r.c.expect === null).length;
  const leadAnswerable = rows.filter((r) => r.c.lead && r.c.expect !== null).length;
  console.log(`scout answer eval, ${values.split} split: ${rows.length} cases: ${answerable.length} answerable, ${leadAnswerable} answerable with a lead, ${noFit} with no fitting story (the abstain_accuracy cases)\n`);
  // Held-out splits print totals only, so reading results does not turn them into tuning data; --cases shows each case.
  const showCases = values.split === "dev" || values.cases === true;
  if (!showCases) console.log("(per-case lines hidden for a held-out split; add --cases to show them)\n");
  for (const r of showCases ? rows : []) {
    const ok = r.got === r.c.expect && r.coherent && r.traceable && r.verbatim && r.hasMatch !== false && r.withinLimit !== false && r.tight !== false && r.fills !== false && r.resultWhenFits !== false && r.noMarkdown !== false;
    console.log(`${ok ? "ok  " : "MISS"}  [${r.c.bank}${r.c.lead ? "+lead" : ""}] ${r.c.q}  ->  ${r.got ?? "(no draft)"}${ok ? "" : `  (expected ${r.c.expect ?? "no draft"}${r.c.expect && r.candidates.includes(r.c.expect) ? ", listed as an alternative" : ""}${r.coherent ? "" : ", incoherent"}${r.hasMatch === false ? ", draft has no matched word" : ""}${r.withinLimit === false ? ", over the word limit" : ""}${r.tight === false ? ", longer than needed at a tight limit" : ""}${r.result === false ? " (result left out)" : ""}${r.fills === false ? ", stops short of the limit" : ""}${r.resultWhenFits === false ? ", could have ended on the result" : ""}${r.noMarkdown === false ? ", markdown left in" : ""}${r.verbatim ? "" : ", not verbatim"})`}`);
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
