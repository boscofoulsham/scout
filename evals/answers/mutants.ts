// Mutation testing for `scout answer`: break one rule of src/draft/answer.ts at a time and check that a unit test
// or an eval gate notices. A mutant that nothing notices means a rule the README relies on is unguarded.
//
//   node evals/answers/mutants.ts            every mutant (about forty minutes)
//   node evals/answers/mutants.ts --list     list the mutants without running them
//   node evals/answers/mutants.ts --only rb  run the mutants whose name starts with "rb"
//
// It works on a temporary copy of the repository, so the real source files are never changed, even if the run is
// stopped part-way.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const PATHS = {
  draft: "src/draft/answer.ts",
  markdown: "src/draft/markdown.ts",
  words: "src/draft/words.ts",
  bank: "src/draft/story-bank.ts",
  question: "src/draft/question.ts",
  command: "src/commands/answer.ts",
} as const;
type FileKey = keyof typeof PATHS;

interface Mutant {
  name: string;
  /** Exact text in the source, which must occur exactly once. */
  find: string;
  replace: string;
  /** Which file to break; found from `find` unless named (it must then occur in exactly one file). */
  file?: FileKey;
}

const KEYS = Object.keys(PATHS) as FileKey[];
const sources = Object.fromEntries(KEYS.map((k) => [k, readFileSync(join(REPO, PATHS[k]), "utf8")])) as Record<FileKey, string>;
/** Every drafter file (not the command), for finding a rule's line. */
const source = KEYS.filter((k) => k !== "command").map((k) => sources[k]).join("\n");
const occurrences = (text: string, find: string) => text.split(find).length - 1;
/** The file a mutant breaks: the one named, or the one file its text occurs in. */
function fileOf(m: Mutant): FileKey {
  if (m.file) return m.file;
  const found = KEYS.filter((k) => occurrences(sources[k], m.find) > 0);
  return found.length === 1 ? (found[0] as FileKey) : "draft";
}

/** One mutant per listed alternative of a regex: the same line with that alternative taken out. */
function dropAlts(prefix: string, lineStart: string, alts: string[]): Mutant[] {
  const l = line(lineStart);
  return alts.map((alt) => {
    const cut = [[`|${alt}|`, "|"], [`(?:${alt}|`, "(?:"], [`|${alt})`, ")"], [`(${alt}|`, "("]].find(([f]) => l.includes(f ?? ""));
    if (!cut) throw new Error(`alternative ${alt} not found in ${lineStart}`);
    return { name: `${prefix}:${alt}`, find: l, replace: l.replace(cut[0] ?? "", cut[1] ?? "") };
  });
}

/** One mutant per word of a regex alternation: the same line with that one word taken out. */
function dropEach(prefix: string, line: string): Mutant[] {
  const group = /\(\?:([^()]+)\)/.exec(line)?.[1];
  if (!group) throw new Error(`no (?:...) group in ${line}`);
  const words = group.split("|");
  return words.map((w) => ({
    name: `${prefix}:${w}`,
    find: line,
    replace: line.replace(`(?:${group})`, `(?:${words.filter((x) => x !== w).join("|")})`),
  }));
}

/** One mutant per entry of a string array literal written on one line. */
function dropEachEntry(prefix: string, line: string, keep: (entry: string) => boolean = () => true): Mutant[] {
  const entries = [...line.matchAll(/"([^"]*)"/g)].map((m) => m[1] ?? "");
  return entries.filter(keep).map((e) => ({
    name: `${prefix}:${e || "(empty)"}`,
    find: line,
    replace: line.replace(`"${e}", `, "").replace(`, "${e}"`, ""),
  }));
}

function line(start: string): string {
  const found = source.split("\n").find((l) => l.startsWith(start) || l.startsWith(`export ${start}`));
  if (!found) throw new Error(`no line starting with ${start}`);
  return found;
}

const relatedLines = source.split("\n").filter((l) => /^ {2}\["[a-z]+", /.test(l));

const MUTANTS: Mutant[] = [
  // Sentences that may point back cannot open a draft mid-story.
  ...dropEach("rb-pronoun", line("  /\\b(?:it|its|this")),
  // Parsing.
  { name: "parse-star-label-colon-outside", find: "(?::\\1|\\1:)", replace: "(?::\\1)" },
  { name: "parse-single-initial", find: " || /^\\p{L}$/u.test(lastWord)", replace: "" },
  ...line('  "e.g i.e vs').trim().replace(/^"|"\.split.*$/g, "").split(" ").map((a) => ({
    name: `parse-abbrev:${a}`,
    find: line('  "e.g i.e vs'),
    replace: line('  "e.g i.e vs').replace(new RegExp(`(^|\\s|")${a.replace(".", "\\.")}(?=\\s|")`), "$1"),
  })),
  // Word matching.
  ...dropEachEntry("ending", line("const ENDINGS = "), (e) => e !== ""),
  { name: "group-ending-e", find: 'const GROUP_ENDINGS = new Set(["", "e", ', replace: 'const GROUP_ENDINGS = new Set(["", ' },
  { name: "match-same-verb", find: "  if (sameVerb(a, b)) return true;\n", replace: "" },
  { name: "match-plural-is-exact", find: " || isPlural(qw, variant);", replace: ";" },
  { name: "match-deal-with", find: 'text.replace(/\\bdeal(?:ing|t)? with\\b/gi, " ")', replace: "text" },
  ...relatedLines.map((l) => ({ name: `group:${/"([a-z]+)"/.exec(l)?.[1]}`, find: l, replace: "" })),
  // Story ranking.
  { name: "rank-min-score-2", find: "const MIN_SCORE = 3;", replace: "const MIN_SCORE = 2;" },
  { name: "rank-min-score-4", find: "const MIN_SCORE = 3;", replace: "const MIN_SCORE = 4;" },
  { name: "rank-no-shared-word-discount", find: "return shared ? Math.max(points - 1, 2) : points;", replace: "return points;" },
  { name: "rank-no-title-bonus", find: "const TITLE_BONUS = 4;", replace: "const TITLE_BONUS = 0;" },
  { name: "rank-tie-exact", find: " || b.exact - a.exact", replace: "" },
  { name: "rank-tie-lead", find: " || b.ctx - a.ctx", replace: "" },
  { name: "rank-tie-breadth", find: " || b.breadth - a.breadth", replace: "" },
  { name: "rank-tie-figures", find: " || b.figures - a.figures", replace: "" },
  { name: "rank-tie-file-order", find: " || a.index - b.index;", replace: ";" },
  { name: "rank-view-needs-two", find: "(view ? exactHits(r.hs) >= 2 :", replace: "(view ? exactHits(r.hs) >= 1 :" },
  { name: "alternatives-1", find: "const MAX_ALTERNATIVES = 2;", replace: "const MAX_ALTERNATIVES = 1;" },
  { name: "alternatives-3", find: "const MAX_ALTERNATIVES = 2;", replace: "const MAX_ALTERNATIVES = 3;" },
  // Question kinds.
  { name: "kind-hypothetical", find: "if (VIEW_WORDS.test(question) || HYPOTHETICAL.test(question)) return true;", replace: "if (VIEW_WORDS.test(question)) return true;" },
  { name: "kind-view-words", find: "if (VIEW_WORDS.test(question) || HYPOTHETICAL.test(question)) return true;", replace: "if (HYPOTHETICAL.test(question)) return true;" },
  { name: "kind-your-hard-part", find: "  if (YOUR_HARD_PART.test(question) && !failureStory) return true;\n", replace: "" },
  { name: "kind-hard-moment-title", find: "  if (YOUR_HARD_PART.test(question) && !failureStory) return true;", replace: "  if (YOUR_HARD_PART.test(question)) return true;" },
  { name: "kind-generic-fallback", find: "if (!stories[0] || view || !GENERIC_QUESTION.test(question)) return null;", replace: "return null;" },
  // Choosing the run of sentences.
  { name: "run-fits-first", find: "  if (a.fits !== b.fits) return a.fits;\n", replace: "" },
  { name: "run-result-priority", find: "  if (a.fits && a.endsOnResult !== b.endsOnResult) return a.endsOnResult;\n", replace: "" },
  { name: "run-longer-on-tie", find: " || (a.score === b.score && (a.sentences ?? a.run.length) > (b.sentences ?? b.run.length))", replace: "" },
  { name: "run-score-before-length", find: "  if (a.fits) return a.score > b.score ||", replace: "  if (a.fits) return (a.sentences ?? a.run.length) > (b.sentences ?? b.run.length) ||" },
  { name: "run-known-words", find: "  const aWords = a.words ?? countWords(a.run.join(\" \"));", replace: "  const aWords = countWords(a.run.join(\" \"));" },
  { name: "run-overrun-shorter", find: "  return aWords < bWords ||", replace: "  return aWords > bWords ||" },
  { name: "run-must-match", find: "    const firstEnd = anyMatch ? (nextMatch[start] ?? s.length) + 1 : start + 1;", replace: "    const firstEnd = start + 1;" },
  { name: "run-next-match", find: "nextMatch[i] = matches[i] ? i : (nextMatch[i + 1] ?? s.length);", replace: "nextMatch[i] = nextMatch[i + 1] ?? s.length;" },
  { name: "run-own-sum", find: "        ownWord: (ownSum[end] ?? 0) - (ownSum[start] ?? 0) > 0,", replace: "        ownWord: (ownSum[end] ?? 0) > 0," },
  { name: "run-word-sum", find: "      const words = (wordSum[end] ?? 0) - (wordSum[start] ?? 0);", replace: "      const words = wordSum[end] ?? 0;" },
  { name: "run-score-sum", find: "        score: (weightSum[end] ?? 0) - (weightSum[start] ?? 0),", replace: "        score: weightSum[end] ?? 0," },
  { name: "run-stop-when-over", find: "      if (!candidate.fits) break;\n", replace: "" },
  { name: "run-opens-alone", find: "  const canStart = s.map((text, i) => i === 0 || standsAlone(text));", replace: "  const canStart = s.map(() => true);" },
  { name: "run-match-weight", find: "return questionPoints * 10 +", replace: "return questionPoints * 1 +" },
  { name: "run-figure-bonus", find: " + (hasFigure ? 1 : 0);", replace: ";" },
  { name: "run-lead-context", find: "questionPoints * 10 + leadPoints +", replace: "questionPoints * 10 +" },
  { name: "run-max-sentences", find: "const MAX_SENTENCES = 4;", replace: "const MAX_SENTENCES = 3;" },
  // Warnings.
  { name: "weak-flag", find: "    weak: !chosen &&", replace: "    weak: false &&" },
  { name: "run-own-word-first", find: "  if (a.fits && Boolean(a.ownWord) !== Boolean(b.ownWord)) return Boolean(a.ownWord);\n", replace: "" },
  { name: "run-result-is-last", find: "endsOnResult: end === s.length,", replace: "endsOnResult: false," },
  // More parsing.
  { name: "parse-split-at-question-mark", find: "  const re = /[.!?]+", replace: "  const re = /[.!]+" },
  { name: "parse-split-at-exclamation", find: "  const re = /[.!?]+", replace: "  const re = /[.?]+" },
  // Question kinds, word by word.
  ...dropAlts("view", "  /\\b(?:style|philosophy", ["style", "philosophy", "approach to", "your approach", "weakness(?:es)?", "prioriti[sz]\\w*", "motivat\\w*", "to you", "describe you", "see yourself", "outside (?:of )?work"]),
  ...dropAlts("hard-part", "const HARD_PARTS", ["mistakes?", "failures?", "failed", "fail", "setbacks?", "regrets?", "conflicts?", "disagree\\w*", "culture", "values"]),
  ...dropAlts("you-did", "  /\\byour (?:", ["failed", "fail", "got (?:it|something) wrong", "messed up", "missed", "fell short", "disagreed"]),
  ...dropAlts("present", "const PRESENT_FRAME", ["do you", "will you", "are you", "is your", "are your", "you think", "you feel", "can you"]),
  ...dropAlts("hypothetical", "const HYPOTHETICAL", ["would", "could", "should"]),
  ...dropAlts("past", "const PAST_FRAME", ["have you", "has your", "had you", "did you", "a time", "an example", "tell us about", "walk us through"]),
  ...dropAlts("hard-title", "const HARD_MOMENT_TITLE", ["failed", "failure of", "mistakes?", "setbacks?", "went wrong", "lessons? learned", "what i learned"]),
  ...dropAlts("generic", "const GENERIC_QUESTION", ["achievement", "achievements", "accomplish\\w*", "proud", "proudest", "biggest", "impact\\w*", "success\\w*", "best work", "strongest", "most significant", "highlight"]),
  // Failure questions and failure-titled stories (round 18).
  { name: "failure-route", find: "  } else if (!view && fitting.length > 0) {", replace: "  } else if (false) {" },
  { name: "failure-unlocks-view", find: "  const failureStory = fitting.length > 0;", replace: "  const failureStory = false;" },
  { name: "failure-skips-hard-part", find: "    if (failureStory && FAILURE_WORD.test(word)) continue;\n", replace: "" },
  { name: "failure-needs-named-word", find: "  if (named.length === 0) return { titled, named, fitting: titled };", replace: "  return { titled, named, fitting: titled };" },
  { name: "failure-strip-phrases", find: '  const rest = question.replace(new RegExp(FAILURE_QUESTION.source, "gi"), " ");', replace: "  const rest = question;" },
  { name: "failure-frame", find: "  const named = [...contentWords(rest)].filter((w) => !FAILURE_FRAME.test(w) &&", replace: "  const named = [...contentWords(rest)].filter((w) => true &&" },
  { name: "failure-anything", find: " && !/^(?:something|anything|things?)$/i.test(w));", replace: ");" },
  { name: "failure-best-fit", find: "    first = scored.find((r) => fitting.includes(r.story));", replace: "    first = scored.slice().reverse().find((r) => fitting.includes(r.story));" },
  { name: "failure-word-needs-another", find: "(!FAILURE_WORD.test(word) || otherWords.some((o) => has(words, o)))", replace: "true" },
  ...dropAlts("failure-word", "const FAILURE_QUESTION", ["mistakes?", "failures?", "failed", "fail", "setbacks?", "regrets?", "you missed", "went wrong", "messed up", "fell short"]),
  ...dropAlts("failure-frame-word", "const FAILURE_FRAME", ["biggest", "faced?", "handled?", "learn(?:ed|t)?"]),
  // Markup that is not prose (round 19).
  // Rules a round-17 review could break without any test noticing.
  { name: "weak-chosen", find: "    weak: !chosen && (fallback !== false", replace: "    weak: (fallback !== false" },
  { name: "discount-min-stories", find: "  const common = (key: string) => stories.length >= 3 &&", replace: "  const common = (key: string) => stories.length >= 1 &&" },
  { name: "split-currency", find: '(?=[\\p{Lu}\\p{N}£$€"\'(])', replace: '(?=[\\p{Lu}\\p{N}"\'(])' },
  { name: "figures-tiebreak", find: " || b.figures - a.figures ||", replace: " ||" },
  { name: "figures-input", find: "figures: numbers(r.story), index: r.index,", replace: "figures: 0, index: r.index," },
  { name: "cmd-hard-moment-note", file: "command", find: '  if (answer.fallback === "hard-moment") out(io,', replace: "  if (false) out(io," },
  { name: "cmd-no-match-note", file: "command", find: "  if (answer.chosen && answer.storyMatched.length === 0) out(io,", replace: "  if (false) out(io," },
  // Rules a round-18 review could break without any test noticing.
  { name: "exact-long-form", find: "Math.min(variant.length, qw.length) >= 6", replace: "Math.min(variant.length, qw.length) >= 5" },
  { name: "plural-es", find: " || long === `${short}es`;", replace: ";" },
  { name: "deal-with-dealt", find: "/\\bdeal(?:ing|t)? with\\b/gi", replace: "/\\bdeal(?:ing)? with\\b/gi" },
  { name: "lead-needs-score", find: "          .filter((r) => r.ctx >= MIN_SCORE)", replace: "          .filter((r) => r.ctx >= 1)" },
  { name: "view-not-hard-for-approach", find: " && !/\\b(?:style|philosophy|approach)\\b/i.test(question)", replace: "" },
  { name: "cmd-weak-title-message", file: "command", find: "    out(io, titleOnly\n", replace: "    out(io, false\n" },
  { name: "cmd-extra-argument", file: "command", find: "  if (positionals.length) err(io,", replace: "  if (false) err(io," },
  { name: "your-hard-moment-never-matched", find: "  const ranked = yourHardMoment ? [] :", replace: "  const ranked = false ? [] :" },
  // The markdown reader, the story-bank parser and the opener rule (round 20).
  { name: "md-fence-close-length", file: "markdown", find: "      if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = null;", replace: "      if (mark) fence = null;" },
  { name: "md-atx", file: "markdown", find: "    const atx = ATX.exec(line);", replace: "    const atx = null as RegExpExecArray | null;" },
  { name: "md-atx-closing-hashes", file: "markdown", find: "(?:[ \\t]+#+)?[ \\t]*$/;", replace: "[ \\t]*$/;" },
  { name: "md-setext", file: "markdown", find: "    if (para.length === 0 && setext &&", replace: "    if (false && setext &&" },
  { name: "md-rule", file: "markdown", find: "    if (RULE.test(line)) {\n      flush();\n      blocks.push({ kind: \"break\" });", replace: "    if (false) {\n      flush();\n      blocks.push({ kind: \"break\" });" },
  { name: "md-definition", file: "markdown", find: " || DEFINITION.test(line) || (line.includes", replace: " || (line.includes" },
  { name: "md-table-pipe", file: "markdown", find: "    if (/^ {0,3}\\|/.test(line)) {", replace: "    if (false) {" },
  { name: "md-lazy-continuation", file: "markdown", find: "    if (skipping) continue;", replace: "    if (false) continue;" },
  { name: "md-clean-ansi", file: "markdown", find: "    .replace(/\\u001b\\[[0-9;?]*[ -/]*[@-~]/g, \"\")\n", replace: "\n" },
  { name: "md-clean-invisible", file: "markdown", find: "    .replace(/[\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2069\\uFEFF]/g, \"\")\n", replace: "\n" },
  { name: "md-clean-controls", file: "markdown", find: "    .replace(/[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F]/g, \"\");", replace: ";" },
  { name: "md-escape", file: "markdown", find: "    if (c === \"\\\\\" && i + 1 < text.length && PUNCT.test(text[i + 1] ?? \"\")) {", replace: "    if (false) {" },
  { name: "md-code-span", file: "markdown", find: "    if (c === \"`\") {", replace: "    if (false) {" },
  { name: "md-strike", file: "markdown", find: "    if (c === \"~\" && (text[i + 1] === \"~\" || ALPHA.test(text[i + 1] ?? \"\"))) {", replace: "    if (false) {" },
  { name: "md-strike-single-needs-letter", file: "markdown", find: " || ALPHA.test(text[i + 1] ?? \"\"))) {", replace: " || true)) {" },
  { name: "md-image", file: "markdown", find: "    if (c === \"!\" && text[i + 1] === \"[\") {", replace: "    if (false) {" },
  { name: "md-footnote-mark", file: "markdown", find: "      if (close > 0 && text[i + 1] === \"^\") {", replace: "      if (false) {" },
  { name: "md-link", file: "markdown", find: "      if (close > 0 && text[close + 1] === \"(\") {\n        const end = closingParen(memo, text, close + 1);\n        if (end > 0) {\n          out +=", replace: "      if (false) {\n        const end = closingParen(memo, text, close + 1);\n        if (end > 0) {\n          out +=" },
  { name: "md-link-nested-parens", file: "markdown", find: "    else if (c === \"(\") depth++;", replace: "" },
  { name: "md-autolink", file: "markdown", find: "      if (auto) {", replace: "      if (false) {" },
  { name: "md-entities", file: "markdown", find: "    if (c === \"&\") {", replace: "    if (false) {" },
  { name: "md-emphasis", file: "markdown", find: "      if (open || close) runs.push(", replace: "      if (false) runs.push(" },
  { name: "md-underscore-in-word", file: "markdown", find: "(c === \"*\" || !ALNUM.test(before))", replace: "true" },
  { name: "md-reach", file: "markdown", find: "const REACH = 1000;", replace: "const REACH = 1_000_000;" },
  { name: "md-missing-closer-fails-fast", file: "markdown", find: "  if (closer(memo, text, \"]\", open, open) < 0) return -1;\n", replace: "" },
  { name: "bank-h2-is-story", file: "bank", find: "      if (block.level === 2 && title) {", replace: "      if (block.level <= 6 && title) {" },
  { name: "bank-h1-ends-story", file: "bank", find: "      } else if (block.level <= 2) current = null;", replace: "      }" },
  { name: "bank-title-inline", file: "bank", find: "      const title = inlineText(block.text);", replace: "      const title = block.text;" },
  { name: "bank-exact-title-first", file: "bank", find: "  return stories.find((st) => foldForMatch(st.title) === wanted) ?? ", replace: "  return " },
  { name: "opens-alone-required", file: "draft", find: "  return OPENS_ALONE.test(text) && !REFERS_BACK", replace: "  return true && !REFERS_BACK" },
  { name: "opens-alone-dated", file: "draft", find: "|^(?:In|During|Since|From|By) ", replace: "|^(?:Zzz) " },
  { name: "opens-alone-quote-mark", file: "draft", find: ".replace(/^[“\"'‘(]+/, \"\");\n  return OPENS", replace: ";\n  return OPENS" },
  { name: "rb-IT-exception", file: "draft", find: "const text = sentence.replace(/\\bIT\\b/g, \"I.T.\")", replace: "const text = sentence" },
  ...dropEach("opens-alone", line("const OPENS_ALONE")),
  ...dropEach("rb-lean", line("  /\\b(?:also|then")),
  { name: "view-topic", find: "  if (parts.length > 0 && !VIEW_WORDS.test(question)", replace: "  if (false && !VIEW_WORDS.test(question)" },
  { name: "view-topic-not-hard", find: " || parts.some((p) => !TOPIC_PART.test(p));", replace: " || parts.length > 0;" },
  { name: "cmd-topic-message", file: "command", find: '  if (kind === "topic") return', replace: '  if (false) return' },
  { name: "cmd-failure-miss-message", file: "command", find: '  if (kind === "hard-moment" && failure?.titled.length && failure.fitting.length === 0) {', replace: "  if (false) {" },
  // Round 21: the reader keeps text a slip would hide; failure stories must mention every word the question names.
  { name: "run-shows-failure-matches", file: "draft", find: "  const matchedOn = fallback === false || fallback === \"hard-moment\";", replace: "  const matchedOn = fallback === false;" },
  { name: "failure-every-named-word", file: "question", find: "    return named.every((w) => words.some((t) => wordsMatch(w, t)));", replace: "    return named.some((w) => words.some((t) => wordsMatch(w, t)));" },
  { name: "failure-named-match", file: "question", find: "    return named.every((w) => words.some((t) => wordsMatch(w, t)));", replace: "    return true;" },
  { name: "md-br", file: "markdown", find: "    if (c === \"<\" && /^<br\\s*\\/?>/i.test(text.slice(i, i + 8))) {", replace: "    if (false) {" },
  { name: "md-wikilink", file: "markdown", find: "    if (c === \"[\" && text[i + 1] === \"[\") {", replace: "    if (false) {" },
  { name: "md-wikilink-alias", file: "markdown", find: "        out += inner.slice(inner.lastIndexOf(\"|\") + 1);", replace: "        out += inner;" },
  { name: "md-email", file: "markdown", find: "      if (email) {", replace: "      if (false) {" },
  { name: "md-fence", file: "markdown", find: "      if (closes(fenceMark, n)) fence = fenceMark;", replace: "      if (false) fence = fenceMark;" },
  { name: "md-fence-unclosed-ends-at-story", file: "markdown", find: "      else while (n + 1 < lines.length && !STORY_HEADING.test(lines[n + 1] ?? \"\")) n++;", replace: "      else while (n + 1 < lines.length) n++;" },
  { name: "md-fence-closer-length", file: "markdown", find: "  return (mark, after) => (longest[mark[0] ?? \"`\"]?.[after + 1] ?? 0) >= mark.length;", replace: "  return (mark, after) => (longest[mark[0] ?? \"`\"]?.[after + 1] ?? 0) > 0;" },
  { name: "md-setext-not-sentence", file: "markdown", find: " && !RULE.test(line) && !/[.!?][\"')\\]]?[ \\t]*$/.test(line)) {", replace: " && !RULE.test(line)) {" },
  { name: "md-quote", file: "markdown", find: "    if (QUOTE.test(line) || htmlBlock ||", replace: "    if (htmlBlock ||" },
  { name: "md-html-block-tag", file: "markdown", find: "    const htmlBlock = HTML_BLOCK_TAG.test(line) || (para.length === 0 && HTML_TAG_LINE.test(line));", replace: "    const htmlBlock = para.length === 0 && HTML_TAG_LINE.test(line);" },
  { name: "md-html-tag-line", file: "markdown", find: "    const htmlBlock = HTML_BLOCK_TAG.test(line) || (para.length === 0 && HTML_TAG_LINE.test(line));", replace: "    const htmlBlock = HTML_BLOCK_TAG.test(line);" },
  { name: "md-html-any-tag", file: "markdown", find: "    const htmlBlock = HTML_BLOCK_TAG.test(line) || (para.length === 0 && HTML_TAG_LINE.test(line));", replace: "    const htmlBlock = /^ {0,3}<\\/?[a-zA-Z]/.test(line);" },
  { name: "md-table-ends-without-pipe", file: "markdown", find: "    if (skipping === \"table\" && !line.includes(\"|\")) skipping = null;\n", replace: "" },
  { name: "bank-empty-stories", file: "bank", find: "    .filter((s) => s.sentences.length === 0)", replace: "    .filter(() => false)" },
  { name: "cmd-empty-note", file: "command", find: "  if (empty.length) err(io,", replace: "  if (false) err(io," },
  { name: "cmd-disagreement-message", file: "command", find: "  if (kind === \"hard-moment\" && !failure && stories.some(", replace: "  if (false && !failure && stories.some(" },
  { name: "cmd-failure-missing-words", file: "command", find: "      return `that asks about a failure involving ${quote(failure.named)}, and your story titled as a failure (\"${only.title}\") does not mention ${quote(missing)}.`;", replace: "      return `that asks about a failure involving ${quote(failure.named)}, and your story titled as a failure (\"${only.title}\") does not mention ${quote(failure.named)}.`;" },
  // Round 22: list items read as documents of their own, comments removed first, deep nesting capped.
  { name: "md-task-box", file: "markdown", find: "      const own = [line.slice(width).replace(TASK_BOX, \"\")];", replace: "      const own = [line.slice(width)];" },
  { name: "md-list-item", file: "markdown", find: "    if (startsItem) {", replace: "    if (false) {" },
  { name: "md-ordered-interrupt", file: "markdown", find: " && !(para.length > 0 && item[1] !== undefined && item[1] !== \"1\");", replace: ";" },
  { name: "md-nesting-cap", file: "markdown", find: " && depth < MAX_NESTING && ", replace: " && " },
  { name: "md-item-recurse", file: "markdown", find: "      blocks.push(...readLines(own, depth + 1));", replace: "      blocks.push({ kind: \"prose\", text: own.join(\"\\n\") });" },
  { name: "md-item-blank-then-indented", file: "markdown", find: "          if (j >= lines.length || indentOf(lines[j] ?? \"\") < width) break;", replace: "          break;" },
  { name: "md-item-indented-lines", file: "markdown", find: "        } else if (indentOf(l) >= width) {", replace: "        } else if (false) {" },
  { name: "md-item-lazy-lines", file: "markdown", find: "        } else if (text && !startsBlock(l) && !LIST_ITEM.test(l)) {", replace: "        } else if (false) {" },
  { name: "md-indented-code", file: "markdown", find: "    if (wasBlank && para.length === 0 && indentOf(line) >= 4) {", replace: "    if (false) {" },
  { name: "md-leading-tabs", file: "markdown", find: "    .map((l) => l.replace(/^[ \\t]+/, (lead) => lead.replace(/\\t/g, \"    \")));", replace: ";" },
  { name: "md-quote-ends-at-block", file: "markdown", find: "    if ((skipping === \"quote\" || skipping === \"definition\") && !QUOTE.test(line) && startsBlock(line)) skipping = null;\n", replace: "" },
  { name: "md-starts-block-list", file: "markdown", find: " || HTML_BLOCK_TAG.test(line) || listStart;", replace: " || HTML_BLOCK_TAG.test(line);" },
  { name: "md-starts-block-list-needs-text", file: "markdown", find: "  const listStart = item !== null && !BLANK.test(line.slice(item[0].length)) && (item[1] === undefined || item[1] === \"1\");", replace: "  const listStart = item !== null && (item[1] === undefined || item[1] === \"1\");" },
  { name: "md-starts-block-atx", file: "markdown", find: "  return BLANK.test(line) || ATX.test(line) || FENCE", replace: "  return BLANK.test(line) || FENCE" },
  // Round 23: one rule for where code ends, labels, definitions, bold lines, failure framing.
  { name: "md-table-delimiter", file: "markdown", find: " || (line.includes(\"|\") && TABLE_DELIMITER.test(next))) {", replace: ") {" },
  { name: "md-line-break", file: "markdown", find: "  const text = source.replace(/[ \\t]*\\\\?\\n/g, \" \");", replace: "  const text = source.replace(/\\n/g, \" \");" },
  { name: "md-bold-line", file: "markdown", find: "    if (para.length === 0 && BOLD_LINE.test(line)) {", replace: "    if (false) {" },
  { name: "md-bold-line-only-at-start", file: "markdown", find: "    if (para.length === 0 && BOLD_LINE.test(line)) {", replace: "    if (BOLD_LINE.test(line)) {" },
  { name: "md-definition-needs-address", file: "markdown", find: "|\\[[^\\]]+\\]:[ \\t]*(?:<[^>]*>|(?:[a-zA-Z][a-zA-Z0-9+.-]*:|\\/|\\.{1,2}\\/|#)\\S*)", replace: "|\\[[^\\]]+\\]:[ \\t]*\\S*" },
  { name: "md-h1-lowercase-is-prose", file: "markdown", find: " && !(atx[1] === \"#\" && para.length > 0 && /^\\p{Ll}/u.test(atx[2] ?? \"\"))) {", replace: ") {" },
  { name: "bank-plain-label", file: "bank", find: "    if (parts.length === 0 || STAR_LABEL.test(line) || PLAIN_LABEL.test(line)) parts.push(line);", replace: "    if (parts.length === 0 || STAR_LABEL.test(line)) parts.push(line);" },
  { name: "bank-plain-label-removed", file: "bank", find: "  const start = text.replace(STAR_LABEL, \"\").replace(PLAIN_LABEL, \"\");", replace: "  const start = text.replace(STAR_LABEL, \"\");" },
  { name: "bank-capital-after-label", file: "bank", find: "  const opened = start !== text ? capital(start) : start;", replace: "  const opened = start;" },
  { name: "bank-capital-after-sentence-label", file: "bank", find: "(_m, end: string, _mark: string, c?: string) => end + (c?.toUpperCase() ?? \"\"));", replace: "(_m, end: string, _mark: string, c?: string) => end + (c ?? \"\"));" },
  { name: "bank-star-label-after-sentence", file: "bank", find: "  return opened.replace(LABEL_THEN_LETTER,", replace: "  return opened.replace(/$^/," },
  { name: "bank-stop-inside-bracket", file: "bank", find: "/[.!?:][\"')\\]”’]*$/", replace: "/[.!?:]$/" },
  { name: "bank-colon-no-stop", file: "bank", find: "/[.!?:][\"')\\]”’]*$/", replace: "/[.!?][\"')\\]”’]*$/" },
  ...dropAlts("failure-frame-more", "const FAILURE_FRAME", ["fix(?:ed)?", "right", "correct(?:ed)?", "happened", "next", "afterwards?", "chang(?:e|ed)", "resolv(?:e|ed)"]),
  ...dropAlts("plain-label", "const PLAIN_LABEL", ["Context", "Results?", "What I did", "Situation"]),
  { name: "ending-ship", find: '"ure", "ures", "ship", "ships"]);', replace: '"ure", "ures"]);' },
  // Round 24: comments close only before the next opener, run past headings when closed; raw and details blocks; failure drafts.
  { name: "run-story-keeps-match", file: "draft", find: "  const anyMatch = !fallback || failureStory ? matches.some(Boolean) : false;", replace: "  const anyMatch = false;" },
  { name: "run-failure-story-keeps-match", file: "draft", find: "  const anyMatch = !fallback || failureStory ? matches.some(Boolean) : false;", replace: "  const anyMatch = !fallback ? matches.some(Boolean) : false;" },
  { name: "run-failure-story-from-start", file: "draft", find: "betterRun(candidate, best, failureStory)", replace: "betterRun(candidate, best)" },
  { name: "run-from-start-rule", file: "draft", find: "  if (fromStart && a.fits && Boolean(a.opensStory) !== Boolean(b.opensStory)) return Boolean(a.opensStory);\n", replace: "" },
  { name: "md-comments-pass", file: "markdown", find: "  return readLines(withoutComments(prepare(markdown)).lines, 0);", replace: "  return readLines(prepare(markdown), 0);" },
  { name: "md-comment-unclosed-ends-at-story", file: "markdown", find: "    if (comment && !comment.closed && STORY_HEADING.test(line)) comment = null;\n", replace: "" },
  { name: "md-comment-closed-past-headings", file: "markdown", find: "    if (comment && !comment.closed && STORY_HEADING.test(line)) comment = null;", replace: "    if (comment && STORY_HEADING.test(line)) comment = null;" },
  { name: "md-comment-no-nesting", file: "markdown", find: "      const closed = end !== undefined && (reopen === undefined || end < reopen);", replace: "      const closed = end !== undefined;" },
  { name: "md-comment-closes", file: "markdown", find: "      const closed = end !== undefined && (reopen === undefined || end < reopen);", replace: "      const closed = false;" },
  { name: "md-comment-code-span", file: "markdown", find: "      if (tick >= 0 && tick < first.at) {", replace: "      if (false) {" },
  { name: "md-comment-obsidian", file: "markdown", find: "  [\"%%\", \"%%\"],\n", replace: "" },
  { name: "md-comment-ends-inside-line", file: "markdown", find: "        i = end + comment.close.length;\n        comment = null;", replace: "        i = line.length;\n        comment = null;" },
  { name: "md-comment-fence-is-code", file: "markdown", find: "      if (mark) {\n        fence = { mark, closed: closes(mark, n) };", replace: "      if (false) {\n        fence = { mark, closed: closes(mark, n) };" },
  { name: "md-comment-fence-closes", file: "markdown", find: "        if (fence.closed && mark && mark[0] === fence.mark[0] && mark.length >= fence.mark.length) fence = null;", replace: "        if (mark) fence = null;" },
  { name: "md-comment-fence-unclosed-ends", file: "markdown", find: "      if (!fence.closed && STORY_HEADING.test(line)) fence = null;", replace: "      if (false) fence = null;" },
  { name: "md-comment-hidden-titles", file: "markdown", find: "      if (title) hidden.push(title);", replace: "      if (false) hidden.push(title);" },
  { name: "md-comment-unclosed-titles", file: "markdown", find: "      if (!closed && !unclosed.includes(story)) unclosed.push(story);", replace: "      if (false) unclosed.push(story);" },
  { name: "md-raw-block", file: "markdown", find: "    if (raw) {\n      flush();", replace: "    if (false) {\n      flush();" },
  { name: "md-raw-block-unclosed-ends", file: "markdown", find: "        if (k > n && STORY_HEADING.test(lines[k] ?? \"\")) {", replace: "        if (false) {" },
  { name: "md-stray-fence-mark", file: "markdown", find: "        if (ticks < 3) out += fence;", replace: "        out += fence;" },
  { name: "cmd-hidden-note", file: "command", find: "  if (notes.hidden.length) err(io,", replace: "  if (false) err(io," },
  { name: "cmd-unclosed-note", file: "command", find: "  if (notes.unclosed.length) err(io,", replace: "  if (false) err(io," },
  ...dropAlts("raw-tag", "const RAW_BLOCK", ["pre", "script", "style", "textarea", "details"]),
  ...dropAlts("failure-frame-where", "const FAILURE_FRAME", ["career", "job", "professional(?:ly)?", "role"]),
  { name: "rb-lean:same", find: "|instead|too|same)\\b/i,", replace: "|instead|too)\\b/i," },
  // The command's own guards.
  { name: "cmd-question-cap", file: "command", find: "  if (question.length > MAX_QUESTION_CHARS)", replace: "  if (false)" },
  { name: "cmd-bank-cap", file: "command", find: "    if (statSync(bankPath).size > MAX_BANK_BYTES)", replace: "    if (false)" },
  { name: "cmd-left-out-line", file: "command", find: "  if (leftOut.length) out(io,", replace: "  if (false) out(io," },
];

/** A copy of the repository without .git and node_modules, which is linked rather than copied. */
function makeWorkspace(): string {
  const dir = mkdtempSync(join(tmpdir(), "scout-mutants-"));
  cpSync(REPO, dir, { recursive: true, filter: (src) => !/[\\/](?:\.git|node_modules)(?:[\\/]|$)/.test(src.slice(REPO.length - 1)) });
  symlinkSync(join(REPO, "node_modules"), join(dir, "node_modules"), "dir");
  return dir;
}

let WORK = "";
/** True when the command passes. A command that runs past three minutes is stopped and counts as a failure. */
function run(cmd: string, args: string[]): boolean {
  return spawnSync(cmd, args, { cwd: WORK, stdio: "ignore", timeout: 180_000 }).status === 0;
}

const { values } = parseArgs({ options: { list: { type: "boolean" }, only: { type: "string" } } });
const chosen = MUTANTS.filter((m) => !values.only || m.name.startsWith(values.only));

for (const m of chosen) {
  const count = occurrences(sources[fileOf(m)], m.find);
  if (count !== 1) throw new Error(`mutant ${m.name}: its text occurs ${count} times in ${PATHS[fileOf(m)]}, not once`);
}
if (values.list) {
  for (const m of chosen) console.log(m.name);
  process.exit(0);
}

const survivors: string[] = [];
WORK = makeWorkspace();
/** The unit tests and eval splits that a mutant must make fail. */
const failingCheck = (): string | undefined =>
  !run("npx", ["vitest", "run", "tests/draft/answer.test.ts", "tests/cli/answer.test.ts"])
    ? "unit tests"
    : ["test", "fresh", "dev"].find((split) => !run("node", ["evals/answers/run.ts", "--split", split]));
try {
  // Without a passing baseline every mutant would look caught, so stop.
  const broken = failingCheck();
  if (broken) {
    console.error(`The unmutated code already fails (${broken.includes(" ") ? broken : `${broken} split`}); fix that first.`);
    process.exitCode = 1;
  }
  for (const m of broken ? [] : chosen) {
    const key = fileOf(m);
    writeFileSync(join(WORK, PATHS[key]), sources[key].replace(m.find, m.replace));
    const caughtBy = failingCheck();
    console.log(`${caughtBy ? "caught  " : "SURVIVED"}  ${m.name}${caughtBy ? `  (${caughtBy.includes(" ") ? caughtBy : `${caughtBy} split`})` : ""}`);
    if (!caughtBy) survivors.push(m.name);
    writeFileSync(join(WORK, PATHS[key]), sources[key]);
  }
} finally {
  rmSync(WORK, { recursive: true, force: true });
}
if (process.exitCode !== 1) console.log(`\n${chosen.length - survivors.length} of ${chosen.length} mutants caught.`);
if (survivors.length) {
  console.log(`Survived: ${survivors.join(", ")}`);
  process.exitCode = 1;
}
