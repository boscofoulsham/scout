// scout answer: draft an answer to an application question from your own story bank. Nothing is sent.
// The draft is extractive (see src/draft/answer.ts). Lead text only helps pick stories; it is never copied.
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { ConfigError } from "../config/load.ts";
import { draftAnswer } from "../draft/answer.ts";
import { findLead } from "../pipeline/index.ts";
import type { Lead } from "../types.ts";
import { singleLine, stripControls } from "../util/text.ts";
import { COMMON_OPTIONS, EXIT_FAIL, EXIT_OK, UsageError, err, openSession, out, parseFlags, type Command } from "./shared.ts";

export const ANSWER_HELP = `Usage: scout answer --pipeline <file> --question "..." [options]

Draft an answer to an application question from the story bank named by the pipeline's
story_bank key. The draft is 2 to 4 sentences copied from the 1 or 2 stories that best match
the question. Every number must appear in the story bank, and the usual copy checks run.
Nothing is invented and nothing is sent.

Options:
  --pipeline <file>   The pipeline (required)
  --question <text>   The application question (required)
  --lead <id>         A lead whose title and description help pick the stories
  --state <dir>       State folder (default .scout), used to find the lead
  --help              Show this help
`;

const MAX_BANK_BYTES = 200_000;
const MAX_QUESTION_CHARS = 2_000;

export const answerCommand: Command = async (args, ctx) => {
  const { io } = ctx;
  const { values, positionals } = parseFlags(args, {
    ...COMMON_OPTIONS, pipeline: { type: "string" }, question: { type: "string" }, lead: { type: "string" }, state: { type: "string" },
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

  let query = question;
  if (values.lead) {
    let lead: Lead;
    try {
      lead = findLead(store.loadLeads(pipeline.name), values.lead);
    } catch (e) {
      err(io, `scout: ${singleLine((e as Error).message)}`);
      return EXIT_FAIL;
    }
    query = `${question} ${lead.title} ${lead.description}`;
    out(io, `Lead: ${singleLine(lead.company)}: ${singleLine(lead.title)} (${singleLine(lead.id)})`);
  }
  const answer = draftAnswer(bank, query, { maxWords: pipeline.drafts.max_words, bannedWords: pipeline.drafts.banned_words });
  if (!answer) {
    err(io, "scout answer: no story in your story bank shares a word with that question, so there is nothing honest to draft.");
    return EXIT_FAIL;
  }
  out(io, "Draft:");
  for (const line of stripControls(answer.text).split("\n")) out(io, `  | ${line}`);
  out(io);
  out(io, `Stories used: ${answer.stories.join("; ")}`);
  out(io, "Checks:");
  for (const c of answer.checks) out(io, `  ${c.passed ? "pass" : "FAIL"}  ${c.id}: ${c.detail}`);
  out(io);
  out(io, "Copied from your story bank. Check it fits the question, then edit it. Nothing was sent.");
  return EXIT_OK;
};
