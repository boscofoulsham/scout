// Mutation testing for `scout answer`: break one rule of src/draft/answer.ts at a time and check that a unit test
// or an eval gate notices. A mutant that nothing notices means a rule the README relies on is unguarded.
//
//   node evals/answers/mutants.ts            every mutant (about ten minutes)
//   node evals/answers/mutants.ts --list     list the mutants without running them
//   node evals/answers/mutants.ts --only rb  run the mutants whose name starts with "rb"
//
// The source file is always restored, even if a run fails part-way.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const FILE = new URL("../../src/draft/answer.ts", import.meta.url);
const ROOT = new URL("../../", import.meta.url);

interface Mutant {
  name: string;
  /** Exact text in the source, which must occur exactly once. */
  find: string;
  replace: string;
}

const source = readFileSync(FILE, "utf8");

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

const line = (start: string): string => {
  const found = source.split("\n").find((l) => l.startsWith(start));
  if (!found) throw new Error(`no line starting with ${start}`);
  return found;
};

const relatedLines = source.split("\n").filter((l) => /^ {2}\["[a-z]+", /.test(l));

const MUTANTS: Mutant[] = [
  // Sentences that may point back cannot open a draft mid-story.
  ...dropEach("rb-pronoun", line("  /\\b(?:it|its|this")),
  ...dropEach("rb-opener", line("  /^(?:then|")),
  ...dropEach("rb-the", line("  /^the (?:new|")),
  { name: "rb-also", find: "  /\\balso\\b/i,\n", replace: "" },
  { name: "rb-time-phrases", find: "  /^(?:(?:a|one|two|three|four|five|six|seven|eight|nine|ten|twelve|\\d+|a few|several) (?:days?", replace: "  /^(?:(?:zzz) (?:days?" },
  { name: "rb-IT-exception", find: 'const text = sentence.replace(/\\bIT\\b/g, "I.T.");', replace: "const text = sentence;" },
  // Parsing.
  { name: "parse-star-label-colon-outside", find: "(?::\\1|\\1:)", replace: "(?::\\1)" },
  { name: "parse-star-label-line-starts-block", find: "    } else if (STAR_LABEL.test(line)) {", replace: "    } else if (false && STAR_LABEL.test(line)) {" },
  { name: "parse-numbered-items", find: "const LIST_ITEM = /^(?:[-*+]|\\d{1,3}[.)])\\s+/;", replace: "const LIST_ITEM = /^(?:[-*+])\\s+/;" },
  { name: "parse-single-initial", find: " || /^\\p{L}$/u.test(lastWord)", replace: "" },
  { name: "parse-split-before-markdown", find: "(?=[*_`]*[\\p{Lu}", replace: "(?=[\\p{Lu}" },
  ...["e.g", "i.e", "dr", "ltd", "etc", "u.k"].map((a) => ({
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
  { name: "kind-your-hard-part", find: "  if (YOUR_HARD_PART.test(question) && !hasHardMomentStory(stories)) return true;\n", replace: "" },
  { name: "kind-hard-moment-title", find: "  if (YOUR_HARD_PART.test(question) && !hasHardMomentStory(stories)) return true;", replace: "  if (YOUR_HARD_PART.test(question)) return true;" },
  { name: "kind-generic-fallback", find: "if (!stories[0] || view || !GENERIC_QUESTION.test(question)) return null;", replace: "return null;" },
  // Choosing the run of sentences.
  { name: "run-fits-first", find: "  if (a.fits !== b.fits) return a.fits;\n", replace: "" },
  { name: "run-result-priority", find: "  if (a.fits && a.endsOnResult !== b.endsOnResult) return a.endsOnResult;\n", replace: "" },
  { name: "run-longer-on-tie", find: " || (a.score === b.score && a.run.length > b.run.length)", replace: "" },
  { name: "run-score-before-length", find: "  if (a.fits) return a.score > b.score ||", replace: "  if (a.fits) return a.run.length > b.run.length ||" },
  { name: "run-overrun-shorter", find: "  return aWords < bWords ||", replace: "  return aWords > bWords ||" },
  { name: "run-must-match", find: "      if (anyMatch && !matches.slice(start, end).some(Boolean)) continue;\n", replace: "" },
  { name: "run-opens-alone", find: "    if (start > 0 && !standsAlone(s[start] ?? \"\")) continue;\n", replace: "" },
  { name: "run-match-weight", find: "return questionPoints * 10 +", replace: "return questionPoints * 1 +" },
  { name: "run-figure-bonus", find: " + (hasFigure ? 1 : 0);", replace: ";" },
  { name: "run-lead-context", find: "questionPoints * 10 + leadPoints +", replace: "questionPoints * 10 +" },
  { name: "run-max-sentences", find: "const MAX_SENTENCES = 4;", replace: "const MAX_SENTENCES = 3;" },
  // Warnings.
  { name: "weak-flag", find: "    weak: !chosen &&", replace: "    weak: false &&" },
];

function run(cmd: string, args: string[]): boolean {
  return spawnSync(cmd, args, { cwd: ROOT, stdio: "ignore" }).status === 0;
}

const { values } = parseArgs({ options: { list: { type: "boolean" }, only: { type: "string" } } });
const chosen = MUTANTS.filter((m) => !values.only || m.name.startsWith(values.only));

for (const m of chosen) {
  const count = source.split(m.find).length - 1;
  if (count !== 1) throw new Error(`mutant ${m.name}: its text occurs ${count} times, not once`);
}
if (values.list) {
  for (const m of chosen) console.log(m.name);
  process.exit(0);
}

const survivors: string[] = [];
try {
  for (const m of chosen) {
    writeFileSync(FILE, source.replace(m.find, m.replace));
    const caughtBy = !run("npx", ["vitest", "run", "tests/draft/answer.test.ts", "tests/cli/answer.test.ts"])
      ? "unit tests"
      : ["test", "fresh", "dev"].find((split) => !run("node", ["evals/answers/run.ts", "--split", split]));
    console.log(`${caughtBy ? "caught  " : "SURVIVED"}  ${m.name}${caughtBy ? `  (${caughtBy.includes(" ") ? caughtBy : `${caughtBy} split`})` : ""}`);
    if (!caughtBy) survivors.push(m.name);
  }
} finally {
  writeFileSync(FILE, source);
}
console.log(`\n${chosen.length - survivors.length} of ${chosen.length} mutants caught.`);
if (survivors.length) {
  console.log(`Survived: ${survivors.join(", ")}`);
  process.exitCode = 1;
}
