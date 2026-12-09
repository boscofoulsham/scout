// STUB owned by builder "memory". Pipeline stages and follow-ups.
import type { Pipeline } from "../config/schema.ts";
import type { Lead, Stage } from "../types.ts";

/** Returns a copy of the lead with the new stage appended to its history. Throws on a stage not in the pipeline. */
export function setStage(_lead: Lead, _stage: Stage, _at: string, _allowed: readonly Stage[], _note?: string): Lead {
  throw new Error("not implemented yet");
}

export interface DueFollowUp {
  lead: Lead;
  quietDays: number;
  /** 1 for the first nudge, 2 for the second. */
  nudge: number;
}

/** Leads in a follow-up stage whose last stage change or nudge is at least after_days old, up to max_nudges. */
export function dueFollowUps(_leads: Lead[], _rules: Pipeline["follow_up"], _now: Date): DueFollowUp[] {
  throw new Error("not implemented yet");
}
