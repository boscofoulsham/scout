// STUB owned by builder "learn". Outcome analytics and criteria tuning.
import type { Pipeline } from "../config/schema.ts";
import type { Lead, SeenEntry } from "../types.ts";

export interface RateRow {
  dimension: "source" | "roleType" | "companyStage" | "outreachStyle" | "classification";
  value: string;
  n: number;
  replied: number;
  interview: number;
  offer: number;
  /** Wilson 95% interval for the reply rate. */
  replyRateCi: [number, number];
  smallSample: boolean;
}

export interface InsightsReport {
  pipeline: string;
  totalActedOn: number;
  rows: RateRow[];
  warnings: string[];
}

export function insights(_leads: Lead[], _pipeline: string): InsightsReport {
  throw new Error("not implemented yet");
}

export function renderInsights(_report: InsightsReport): string {
  throw new Error("not implemented yet");
}

export interface TuneProposal {
  changes: { kind: "add-exclude" | "add-prefer" | "raise-threshold" | "lower-threshold" | "drop-rule"; detail: string; evidence: string }[];
  /** Unified diff against the pipeline YAML file. Empty when there is nothing to propose. */
  diff: string;
}

export function tune(_leads: Lead[], _seen: SeenEntry[], _pipeline: Pipeline, _yamlText: string, _file: string): TuneProposal {
  throw new Error("not implemented yet");
}
