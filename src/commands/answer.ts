// scout answer: draft an answer to an application question from your own story bank. Nothing is sent.
// The draft is extractive (see src/draft/answer.ts). Lead text only helps pick stories; it is never copied.
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { ConfigError } from "../config/load.ts";
import { commentNotes, draftAnswer, failureFit, findStory, readStories, type Story, viewKind } from "../draft/answer.ts";
import { findLead } from "../pipeline/index.ts";
import type { Lead } from "../types.ts";
import { singleLine } from "../util/text.ts";
import { COMMON_OPTIONS, EXIT_FAIL, EXIT_OK, UsageError, err, openSession, out, parseFlags, type Command } from "./shared.ts";

const YOURS_TO_WRITE = 'scout only copies what you wrote, so this one is yours to write. If one of your stories does answer it, name it with --story "<title>".';

/** Why there is no draft, in one sentence. */
function noDraftReason(question: string, stories: Story[]): string {
  const kind = viewKind(question, stories);
  const failure = failureFit(question, stories);
  if (kind === "hard-moment" && failure?.titled.length && failure.fitting.length === 0) {
    const quote = (ws: string[]) => ws.map((w) => `"${w}"`).join(", ");
    const only = failure.titled.length === 1 ? failure.titled[0] : undefined;
    if (only) {
      const missing = failure.named.filter((w) => !failureFit(`a mistake ${w}`, [only])?.fitting.length);
      return `that asks about a failure involving ${quote(failure.named)}, and your story titled as a failure ("${only.title}") does not mention ${quote(missing)}.`;
    }
    return `that asks about a failure involving ${quote(failure.named)}, and none of your stories titled as a failure mentions all of them.`;
  }
  if (kind === "hard-moment" && !failure && stories.some((st) => failureFit("a mistake", [st])?.titled.length)) {
    return "that asks about a disagreement, a conflict or a difficult person, and scout never drafts those: only a failure, mistake or setback, from a story titled as one.";
  }
  if (kind === "hard-moment") {
    return 'that asks about a hard moment (a mistake, a failure, a disagreement or a difficult person), and no story in your bank is about one. For a failure, mistake or setback, a story whose title says so (for example "Failed product launch") is used.';
  }
  if (kind === "topic") return "that asks about culture or values, and no story in your bank mentions them.";
  if (kind === "view") return "that reads as a practical question, a view, a habit or a plan rather than something you did, and no story contains two of its words.";
  return "no story in your story bank shares a word (or a related word) with that question, so there is nothing honest to draft.";
}

export const ANSWER_HELP = `Usage: scout answer --pipeline <file> --question "..." [options]

Draft an answer to an application question from the story bank named by the pipeline's
story_bank key (a markdown file with one "## heading" per story). The draft is
consecutive sentences copied word for word from the one story that best matches the
question: as many as fit the pipeline's word limit, always including one that matches.
Among the runs that fit, it prefers one holding the question's own words (not only
related words), then one ending on the story's last sentence (usually its result), so
at a tight limit the result can be left out to keep the question's own words.
If the matching sentence, with any sentence before it that it leans on ("It cut..."), is
over the limit, it is still drafted and the word-limit check says FAIL. A sentence is
never cut at "e.g.", "Dr." or "Ltd.", so one may run on. When nothing fits, the
shortest run that still contains a match is drafted. STAR labels such as
"**Situation:**" are dropped, like list markers, and a full stop is added to a sentence
that lacks one. Links keep their text. Quotes ("> ..."), tables, code blocks, images,
footnotes and struck-through text are never copied. Private notes come out first:
comments (<!-- --> and %% %%) wherever they run, even a whole story, and <details> and
<pre> blocks up to their closing tag. A comment that never closes runs to the next story,
and a note says which.

Matching is on shared words, plus short lists of related words (cost and saving, data and
model, teams and handoffs). It is not a reading of meaning. A question that shares nothing
with any story gets no draft. So does a question that asks for a view, habit or plan
rather than something you did ("your leadership style", "How do you...", "Why do you
want...", "What would you...", "your biggest weakness"), unless a story contains two
of its words. So does a question about your own hard moments ("a time you failed", "a
time you disagreed"). A failure, mistake or setback question is answered from a story
whose title says it is one ("Failed launch"), if that story mentions everything else the
question names ("a mistake with a customer" needs customers in it; words about what came
after, such as "fixed" or "what happened", and about where, such as "career", need not
appear). The draft starts at the story's first sentence where it can, so the failure is told.
A word like "failure" or "culture" counts as a story's topic, not a trick, when one of
your stories uses it (for a failure word, along with another of the question's words). A general question such as "your biggest achievement" uses the
story that best fits --lead, or else the first story in the file, so put your
strongest one first.

It is a suggestion. The output names the words that matched, says when only one did (or
only the story's title), and lists up to two other stories that also matched;
--story "<title>" drafts from the one you choose. Exit code 0 means a draft was
printed, 1 means no draft (or a lead was not found), 2 means a bad option (such as an
unknown --story) or a story bank that cannot be read.

Nothing is invented: every sentence is your own, and the usual copy checks run on the
result. Nothing is sent.

Options:
  --pipeline <file>   The pipeline (required)
  --question <text>   The application question (required)
  --story <title>     Draft from this story (its title, or the start of it) instead of
                      the best match; the question still picks which sentences
  --lead <id>         A lead whose title and description break ties between stories that
                      match the question, or pick one for a general question. It never
                      overrides the question's own words.
  --state <dir>       State folder (default .scout), used to find the lead
  --help              Show this help
`;

const MAX_BANK_BYTES = 200_000;
const MAX_QUESTION_CHARS = 2_000;

export const answerCommand: Command = async (args, ctx) => {
  const { io } = ctx;
  const { values, positionals } = parseFlags(args, {
    ...COMMON_OPTIONS, pipeline: { type: "string" }, question: { type: "string" }, lead: { type: "string" }, state: { type: "string" }, story: { type: "string" },
  });
  if (values.help) {
    io.stdout(ANSWER_HELP);
    return EXIT_OK;
  }
  if (positionals.length) err(io, `scout: ignoring extra argument "${positionals[0]}"`);
  const question = values.question?.trim();
  if (!question) throw new UsageError("needs --question \"...\"");
  if (question.length > MAX_QUESTION_CHARS) throw new UsageError(`--question is longer than ${MAX_QUESTION_CHARS} characters`);

  const { loaded, store } = openSession(ctx, values.pipeline, values.state);
  const { pipeline } = loaded;
  if (!pipeline.story_bank) throw new ConfigError(`${values.pipeline} has no story_bank. Add story_bank: <path to a markdown file> to the pipeline.`);
  const bankPath = resolve(loaded.dir, pipeline.story_bank);
  let bank: string;
  try {
    if (statSync(bankPath).size > MAX_BANK_BYTES) throw new ConfigError(`story bank ${pipeline.story_bank} is larger than ${MAX_BANK_BYTES} bytes`);
    bank = readFileSync(bankPath, "utf8");
  } catch (e) {
    if (e instanceof ConfigError) throw e;
    throw new ConfigError(`cannot read story bank ${pipeline.story_bank}`);
  }

  // The bank is read once: stories with nothing to draft from are named, the rest are drafted from.
  const all = readStories(bank);
  const stories = all.filter((s) => s.sentences.length > 0);
  const empty = all.filter((s) => s.sentences.length === 0).map((s) => s.title);
  const notes = commentNotes(bank);
  const names = (titles: string[]) => titles.map((t) => `"${t || "(before the first story)"}"`).join(", ");
  if (notes.hidden.length) err(io, `scout answer: note: ${names(notes.hidden)} ${notes.hidden.length === 1 ? "is" : "are"} inside a comment (<!-- -->), so left out.`);
  if (notes.unclosed.length) err(io, `scout answer: note: a comment in ${names(notes.unclosed)} never closes, so the rest of ${notes.unclosed.length === 1 ? "that story is" : "those stories are"} left out. Add the closing "-->" (or "%%").`);
  if (empty.length) err(io, `scout answer: note: ${empty.map((t) => `"${t}"`).join(", ")} ${empty.length === 1 ? "has" : "have"} no text scout can draft from: everything under it is markup scout leaves out (code, quotes, tables, HTML, comments or definitions), or it is empty.`);
  if (stories.length === 0) {
    throw new ConfigError(`story bank ${pipeline.story_bank} has no stories. Start each story with a "## heading" line and put its sentences under it.`);
  }

  let context = "";
  if (values.lead) {
    let lead: Lead;
    try {
      lead = findLead(store.loadLeads(pipeline.name), values.lead);
    } catch (e) {
      err(io, `scout: ${singleLine((e as Error).message)}`);
      return EXIT_FAIL;
    }
    context = `${lead.title} ${lead.description}`;
    out(io, `Lead: ${singleLine(lead.company)}: ${singleLine(lead.title)} (${singleLine(lead.id)})`);
  }
  if (values.story !== undefined && !findStory(stories, values.story)) {
    const said = values.story.trim() ? `no story titled "${singleLine(values.story)}"` : "--story needs a title";
    throw new UsageError(`${said}. Stories: ${stories.map((s) => `"${s.title}"`).join(", ")}`);
  }
  const answer = draftAnswer(stories, question, { maxWords: pipeline.drafts.max_words, bannedWords: pipeline.drafts.banned_words, story: values.story?.trim() }, context);
  if (!answer) {
    err(io, `scout answer: ${noDraftReason(question, stories)} ${YOURS_TO_WRITE}`);
    return EXIT_FAIL;
  }
  out(io, "Draft:");
  // The draft holds no control characters: the bank reader removes them before anything is drafted.
  for (const line of answer.text.split("\n")) out(io, `  | ${line}`);
  out(io);
  // Titles and matched words come from the bank reader, which has already removed control characters.
  out(io, `Story used: ${answer.story}${answer.chosen ? " (chosen with --story)" : ""}`);
  if (answer.matched.length) out(io, `Matched on: ${answer.matched.join(", ")}`);
  const leftOut = answer.storyMatched.filter((m) => !answer.matched.some((d) => d.split(" ")[0] === m.split(" ")[0]));
  if (leftOut.length) out(io, `The story also matched on ${leftOut.join(", ")}, in sentences the draft leaves out (it keeps to the word limit and prefers to end on the story's result).`);
  const titleOnly = answer.matched.length > 0 && answer.matched.every((m) => m.endsWith("(title)"));
  if (answer.weak && !answer.fallback) {
    // A draft always holds a matching sentence when the story has one, so a weak pick that is not title-only is one
    // that matched on a single word.
    out(io, titleOnly
      ? "Only the story's title matched; none of its sentences use the question's words, so check this is the story you mean."
      : "Only one word of the question matched this story, so check it is the one you mean.");
  }
  if (answer.alternatives.length) {
    out(io, "Other stories that matched:");
    for (const a of answer.alternatives) out(io, `  - ${a.title} (matched on ${a.matched.join(", ") || "its title"})`);
    out(io, '  To draft from one of them, add --story "<title>".');
  }
  if (answer.fallback === "lead") out(io, "The question is a general one with no words to match, so this is the story that best fits the lead.");
  if (answer.fallback === "first-story") out(io, "The question is a general one with no words to match, so this is the first story in your bank.");
  if (answer.fallback === "hard-moment") out(io, "The question asks about a failure, mistake or setback, so this is the story you titled as one.");
  if (answer.chosen && answer.storyMatched.length === 0) out(io, "No sentence of this story shares a word with the question, so the draft is the start of the story that fits.");
  out(io, "Checks:");
  for (const c of answer.checks) out(io, `  ${c.passed ? "pass" : "FAIL"}  ${c.id}: ${c.detail}`);
  out(io);
  out(io, "Copied from your story bank. Check it fits the question, then edit it. Nothing was sent.");
  return EXIT_OK;
};
