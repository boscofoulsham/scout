// The command table: name, one-line summary and handler.
import { answerCommand } from "./answer.ts";
import { digestCommand } from "./digest.ts";
import { followupsCommand } from "./followups.ts";
import { initCommand } from "./init.ts";
import { approveCommand, rejectCommand, stageCommand } from "./leads.ts";
import { insightsCommand, tuneCommand } from "./learn.ts";
import { mcpCommand } from "./mcp.ts";
import { runCommand } from "./run.ts";
import type { Command } from "./shared.ts";
import { validateCommand } from "./validate.ts";
import { watchlistCommand } from "./watchlist.ts";

export const COMMANDS: { name: string; summary: string; run: Command }[] = [
  { name: "init", summary: "write a starter pipeline, workflow and .gitignore", run: initCommand },
  { name: "validate", summary: "check a pipeline file and summarise it", run: validateCommand },
  { name: "run", summary: "run a pipeline and write today's digest", run: runCommand },
  { name: "digest", summary: "print the latest digest", run: digestCommand },
  { name: "approve", summary: "approve a lead", run: approveCommand },
  { name: "reject", summary: "reject a lead, with a reason", run: rejectCommand },
  { name: "stage", summary: "record a stage change (applied, replied, ...)", run: stageCommand },
  { name: "followups", summary: "list due follow-ups with drafts", run: followupsCommand },
  { name: "answer", summary: "draft an application answer from your story bank", run: answerCommand },
  { name: "watchlist", summary: "list, approve, reject or discover companies", run: watchlistCommand },
  { name: "insights", summary: "what led to replies, with sample sizes", run: insightsCommand },
  { name: "tune", summary: "propose criteria changes as a diff", run: tuneCommand },
  { name: "mcp", summary: "serve pipelines to an agent over MCP", run: mcpCommand },
];
