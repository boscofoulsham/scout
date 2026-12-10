// Mutation testing for `scout answer`: break one rule of src/draft/answer.ts at a time and check that a unit test
// or an eval gate notices. A mutant that nothing notices means a rule the README relies on is unguarded.
//
//   node evals/answers/mutants.ts            every mutant (about ten minutes)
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
  ...dropEach("rb-opener", line("  /^(?:then|")),
  { name: "rb-the", find: "  /^the\\b/i,\n", replace: "" },
  { name: "rb-also", find: "  /\\balso\\b/i,\n", replace: "" },
  ...dropAlts("rb-time", "  /^(?:(?:[\\w-]+ ){0,2}", [
    "(?:[\\w-]+ ){0,2}(?:days?|weeks?|months?|years?|quarters?|terms?) later",
    "after (?:[\\w-]+ ){0,2}(?:days?|weeks?|months?|years?|quarters?|terms?)",
    "within (?:a |the )?(?:days?|weeks?|months?|a year|the year)",
    "in the (?:first|second|third|next|following|same) (?:days?|weeks?|months?|years?|quarters?|terms?)",
    "by the (?:summer|spring|autumn|winter|end of)",
  ]),
  ...dropEach("rb-connective", line("  /^(?:however|")),
  { name: "rb-IT-exception", find: 'const text = sentence.replace(/\\bIT\\b/g, "I.T.");', replace: "const text = sentence;" },
  // Parsing.
  { name: "parse-star-label-colon-outside", find: "(?::\\1|\\1:)", replace: "(?::\\1)" },
  { name: "parse-star-label-line-starts-block", find: "    } else if (STAR_LABEL.test(line)) {", replace: "    } else if (false && STAR_LABEL.test(line)) {" },
  { name: "parse-numbered-items", find: "const LIST_ITEM = /^(?:[-*+]|\\d{1,3}[.)])\\s+/;", replace: "const LIST_ITEM = /^(?:[-*+])\\s+/;" },
  { name: "parse-single-initial", find: " || /^\\p{L}$/u.test(lastWord)", replace: "" },
  { name: "parse-split-before-markdown", find: "(?=[*_`]*[\\p{Lu}", replace: "(?=[\\p{Lu}" },
  ...line('  "e.g i.e vs').trim().replace(/^"|"\.split.*$/g, "").split(" ").map((a) => ({
    name: `parse-abbrev:${a}`,
    find: line('  "e.g i.e vs'),
    replace: line('  "e.g i.e vs').replace(new RegExp(`(^|\\s|")${a.replace(".", "\\.")}(?=\\s|")`), "$1"),
  })),
  { name: "emphasis-code", find: '    .replace(/`([^`\\n]+)`/g, "$1")\n', replace: "" },
  { name: "emphasis-bold", find: '    .replace(/(\\*\\*|__)(?=\\S)(.+?)(?<=\\S)\\1/g, "$2")\n', replace: "" },
  { name: "emphasis-star", find: '    .replace(/(?<![\\p{L}\\p{N}*])\\*(?=\\S)(.+?)(?<=\\S)\\*(?![\\p{L}\\p{N}*])/gu, "$1")\n', replace: "" },
  { name: "emphasis-underscore", find: '    .replace(/(?<![\\p{L}\\p{N}_])_(?=\\S)(.+?)(?<=\\S)_(?![\\p{L}\\p{N}_])/gu, "$1");', replace: ";" },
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
  { name: "run-story-keeps-match", find: "  const anyMatch = !fallback ? matches.some(Boolean) : false;", replace: "  const anyMatch = !chosen && !fallback ? matches.some(Boolean) : false;" },
  { name: "run-result-is-last", find: "endsOnResult: end === s.length,", replace: "endsOnResult: false," },
  // More parsing.
  { name: "parse-plus-bullets", find: "const LIST_ITEM = /^(?:[-*+]|", replace: "const LIST_ITEM = /^(?:[-*]|" },
  { name: "parse-star-bullets", find: "const LIST_ITEM = /^(?:[-*+]|", replace: "const LIST_ITEM = /^(?:[-+]|" },
  { name: "parse-split-at-question-mark", find: "  const re = /[.!?]+", replace: "  const re = /[.!]+" },
  { name: "parse-split-at-exclamation", find: "  const re = /[.!?]+", replace: "  const re = /[.?]+" },
  // Question kinds, word by word.
  ...dropAlts("view", "  /\\b(?:style|philosophy", ["style", "philosophy", "approach to", "your approach", "weakness(?:es)?", "prioriti[sz]\\w*", "motivat\\w*", "to you", "describe you", "see yourself", "outside (?:of )?work"]),
  ...dropAlts("hard-part", "const HARD_PARTS", ["mistakes?", "failures?", "failed", "fail", "setbacks?", "regrets?", "conflicts?", "disagree\\w*", "missed", "culture", "values"]),
  ...dropAlts("you-did", "  /\\byour (?:", ["failed", "fail", "got (?:it|something) wrong", "messed up", "missed", "fell short", "disagreed"]),
  ...dropAlts("present", "const PRESENT_FRAME", ["do you", "will you", "are you", "is your", "are your", "you think", "you feel", "can you"]),
  ...dropAlts("hypothetical", "const HYPOTHETICAL", ["would", "could", "should"]),
  ...dropAlts("past", "const PAST_FRAME", ["have you", "has your", "had you", "did you", "a time", "an example", "tell us about", "walk us through"]),
  ...dropAlts("hard-title", "const HARD_MOMENT_TITLE", ["failed", "failure of", "mistakes?", "setbacks?", "went wrong", "lessons? learned", "what i learned"]),
  ...dropAlts("generic", "const GENERIC_QUESTION", ["achievement", "achievements", "accomplish\\w*", "proud", "proudest", "biggest", "impact\\w*", "success\\w*", "best work", "strongest", "most significant", "highlight"]),
  // Failure questions and failure-titled stories (round 18).
  { name: "failure-route", find: "  } else if (!view && fitting.length > 0) {", replace: "  } else if (false) {" },
  { name: "failure-unlocks-view", find: "  const failureStory = fitting.length > 0;", replace: "  const failureStory = false;" },
  { name: "failure-skips-hard-part", find: "    if (failureStory && FAILURE_QUESTION.test(word)) continue;\n", replace: "" },
  { name: "failure-needs-named-word", find: "  if (named.length === 0) return { titled, named, fitting: titled };", replace: "  return { titled, named, fitting: titled };" },
  { name: "failure-named-match", find: "    return named.some((w) => words.some((t) => wordsMatch(w, t)));", replace: "    return true;" },
  { name: "failure-strip-phrases", find: '  const rest = question.replace(new RegExp(FAILURE_QUESTION.source, "gi"), " ");', replace: "  const rest = question;" },
  { name: "failure-frame", find: "  const named = [...contentWords(rest)].filter((w) => !FAILURE_FRAME.test(w) &&", replace: "  const named = [...contentWords(rest)].filter((w) => true &&" },
  { name: "failure-anything", find: " && !/^(?:something|anything|things?)$/i.test(w));", replace: ");" },
  { name: "failure-best-fit", find: "    first = scored.find((r) => fitting.includes(r.story));", replace: "    first = scored.slice().reverse().find((r) => fitting.includes(r.story));" },
  { name: "failure-word-needs-another", find: "(!FAILURE_WORD.test(word) || otherWords.some((o) => has(words, o)))", replace: "true" },
  ...dropAlts("failure-word", "const FAILURE_QUESTION", ["mistakes?", "failures?", "failed", "fail", "setbacks?", "regrets?", "missed", "went wrong", "messed up", "fell short"]),
  ...dropAlts("failure-frame-word", "const FAILURE_FRAME", ["biggest", "faced?", "handled?", "learn(?:ed|t)?"]),
  { name: "cmd-failure-miss-message", file: "command", find: "    if (kind === \"hard-moment\" && failure && failureTitle && failure.fitting.length === 0) {", replace: "    if (false) {" },
  // Markup that is not prose (round 19).
  { name: "bank-html-comments", find: '  const text = markdown.replace(/<!--[\\s\\S]*?(?:-->|$)/g, "");', replace: "  const text = markdown;" },
  { name: "bank-fences", find: "    if (fenceMark) {\n      fence = fenceMark;\n      continue;\n    }\n", replace: "" },
  { name: "bank-fence-close", find: "fenceMark.length >= fence.length) fence = null;", replace: "true) fence = null;" },
  { name: "bank-not-prose", find: 'last.lines.push(NOT_PROSE.test(line) ? "" : line);', replace: "last.lines.push(line);" },
  { name: "bank-not-prose:quote", find: "const NOT_PROSE = /^\\s*(?:>|", replace: "const NOT_PROSE = /^\\s*(?:" },
  { name: "bank-not-prose:table", find: "(?:>|\\||\\[", replace: "(?:>|\\[" },
  { name: "bank-not-prose:definition", find: "|\\[[^\\]]+\\]:\\s|(?:[-*_]", replace: "|(?:[-*_]" },
  { name: "bank-not-prose:rule", find: "|(?:[-*_]\\s*){3,}$)/;", replace: ")/;" },
  { name: "bank-markup-each-line", find: "    const line = stripMarkup(raw.trim());", replace: "    const line = raw.trim();" },
  { name: "bank-markup-list-item", find: '      block = stripMarkup(line.replace(LIST_ITEM, ""));', replace: '      block = line.replace(LIST_ITEM, "");' },
  ...[
    ['image', '    .replace(/!\\[[^\\]]*\\]\\([^)]*\\)/g, "")\n'],
    ['image-ref', '    .replace(/!\\[[^\\]]*\\]\\[[^\\]]*\\]/g, "")\n'],
    ['footnote', '    .replace(/\\[\\^[^\\]]+\\]/g, "")\n'],
    ['link', '    .replace(/\\[([^\\]]+)\\]\\([^)]*\\)/g, "$1")\n'],
    ['link-ref', '    .replace(/\\[([^\\]]+)\\]\\[[^\\]]*\\]/g, "$1")\n'],
    ['autolink', '    .replace(/<(https?:\\/\\/[^>\\s]+)>/g, "$1")\n'],
    ['strike', '    .replace(/~~(?=\\S)[^~]*?(?<=\\S)~~/g, "")\n'],
    ['html-tag', '    .replace(/<\\/?[a-z][a-z0-9-]*(?:\\s[^<>]*)?\\/?>/gi, "")\n'],
  ].map(([n, f]) => ({ name: `bank-markup:${n}`, find: f ?? "", replace: "" })),
  { name: "bank-markup:task-box", find: '    .replace(/^\\[[ xX]\\]\\s+/, "");', replace: ";" },
  // Rules a round-17 review could break without any test noticing.
  { name: "parse-subheading", find: "    else if (last && !/^#{1,6}\\s/.test(line)) last", replace: "    else if (last) last" },
  { name: "weak-chosen", find: "    weak: !chosen && (fallback !== false", replace: "    weak: (fallback !== false" },
  { name: "discount-min-stories", find: "  const common = (key: string) => stories.length >= 3 &&", replace: "  const common = (key: string) => stories.length >= 1 &&" },
  { name: "split-currency", find: '(?=[*_`]*[\\p{Lu}\\p{N}£$€"\'(])', replace: '(?=[*_`]*[\\p{Lu}\\p{N}"\'(])' },
  { name: "list-item-digits", find: "const LIST_ITEM = /^(?:[-*+]|\\d{1,3}[.)])\\s+/;", replace: "const LIST_ITEM = /^(?:[-*+]|\\d[.)])\\s+/;" },
  { name: "figures-tiebreak", find: " || b.figures - a.figures ||", replace: " ||" },
  { name: "figures-input", find: "figures: numbers(r.story), index: r.index,", replace: "figures: 0, index: r.index," },
  { name: "cmd-strip-controls", file: "command", find: "stripControls(answer.text).split", replace: "answer.text.split" },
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
  // The command's own guards.
  { name: "cmd-question-cap", file: "command", find: "  if (question.length > MAX_QUESTION_CHARS)", replace: "  if (false)" },
  { name: "cmd-bank-cap", file: "command", find: "    if (statSync(bankPath).size > MAX_BANK_BYTES)", replace: "    if (false)" },
  { name: "cmd-title-single-line", file: "command", find: "`Story used: ${singleLine(answer.story)}", replace: "`Story used: ${answer.story}" },
  { name: "cmd-alternative-single-line", file: "command", find: "  - ${singleLine(a.title)} (matched on", replace: "  - ${a.title} (matched on" },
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
try {
  for (const m of chosen) {
    const key = fileOf(m);
    writeFileSync(join(WORK, PATHS[key]), sources[key].replace(m.find, m.replace));
    const caughtBy = !run("npx", ["vitest", "run", "tests/draft/answer.test.ts", "tests/cli/answer.test.ts"])
      ? "unit tests"
      : ["test", "fresh", "dev"].find((split) => !run("node", ["evals/answers/run.ts", "--split", split]));
    console.log(`${caughtBy ? "caught  " : "SURVIVED"}  ${m.name}${caughtBy ? `  (${caughtBy.includes(" ") ? caughtBy : `${caughtBy} split`})` : ""}`);
    if (!caughtBy) survivors.push(m.name);
    writeFileSync(join(WORK, PATHS[key]), sources[key]);
  }
} finally {
  rmSync(WORK, { recursive: true, force: true });
}
console.log(`\n${chosen.length - survivors.length} of ${chosen.length} mutants caught.`);
if (survivors.length) {
  console.log(`Survived: ${survivors.join(", ")}`);
  process.exitCode = 1;
}
