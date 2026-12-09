// STUB owned by builder "draft". Drafts and copy checks. Deterministic templates; nothing is ever sent.
import type { Pipeline } from "../config/schema.ts";
import type { CopyCheckResult, Draft, Lead } from "../types.ts";

/** Copy checks: word limit, no em dashes, banned hype words, no unfilled {placeholders}, no exclamation pile-ups. */
export function copyChecks(_text: string, _opts: { maxWords: number; bannedWords: string[] }): CopyCheckResult[] {
  throw new Error("not implemented yet");
}

export function draftFor(_lead: Lead, _pipeline: Pipeline, _kind: Draft["kind"], _now: Date): Draft {
  throw new Error("not implemented yet");
}

export function followUpDraft(_lead: Lead, _quietDays: number, _nudge: number, _pipeline: Pipeline, _now: Date): Draft {
  throw new Error("not implemented yet");
}
