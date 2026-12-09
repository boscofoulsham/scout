// Outcome analytics: which sources, role types, company stages and outreach styles get replies.
// Plain counts and Wilson intervals. It never claims a winner the data cannot support.

import type { Lead, Stage } from "../types.ts";
import { intervalsOverlap, wilson } from "./stats.ts";

export type Dimension = "source" | "roleType" | "companyStage" | "outreachStyle" | "classification";

export interface RateRow {
  dimension: Dimension;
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

export const SMALL_SAMPLE_BELOW = 10;
export const TOO_FEW_OUTCOMES_BELOW = 20;

const APPLIED_OR_LATER: readonly Stage[] = ["applied", "replied", "interview", "offer"];
const REPLIED_OR_LATER: readonly Stage[] = ["replied", "interview", "offer"];
const INTERVIEW_OR_LATER: readonly Stage[] = ["interview", "offer"];
const DIMENSIONS: readonly Dimension[] = ["source", "roleType", "companyStage", "outreachStyle", "classification"];

/** Every stage a lead has ever been in, including the current one. */
function reached(lead: Lead): Set<Stage> {
  const stages = new Set<Stage>(lead.stageHistory.map((e) => e.stage));
  stages.add(lead.stage);
  return stages;
}

function hasAny(stages: Set<Stage>, wanted: readonly Stage[]): boolean {
  return wanted.some((s) => stages.has(s));
}

/** Role types in priority order: the first pattern that matches the title wins. */
const ROLE_PATTERNS: [string, RegExp][] = [
  ["founders-associate", /\b(founders?['’]?s?|founder'?s office)\s+associate\b|\bchief of staff\b/],
  ["analyst", /\banalysts?\b/],
  ["engineer", /\b(engineers?|engineering|developers?)\b/],
  ["product", /\bproduct\b/],
  ["operations", /\b(operations?|ops)\b/],
  ["strategy", /\bstrateg(y|ist|ic)\b/],
  ["sales", /\b(sales|account executive|business development)\b/],
  ["marketing", /\b(marketing|growth)\b/],
  ["design", /\bdesign(er|ers)?\b/],
];

export function classifyRoleType(title: string): string {
  const lower = title.toLowerCase();
  for (const [name, pattern] of ROLE_PATTERNS) if (pattern.test(lower)) return name;
  return "other";
}

export function outreachStyle(lead: Lead): string {
  const drafts = lead.drafts.filter((d) => d.kind === "outreach" || d.kind === "application-note");
  if (drafts.length === 0) return "no draft";
  const latest = drafts.reduce((a, b) => (b.createdAt >= a.createdAt ? b : a));
  if (latest.wordCount <= 60) return "short";
  if (latest.wordCount <= 120) return "medium";
  return "long";
}

function dimensionValue(lead: Lead, dimension: Dimension): string {
  switch (dimension) {
    case "source":
      // First source only, so a lead reported by three feeds is not counted three times.
      return lead.sources[0]?.sourceType ?? "unknown";
    case "roleType":
      return classifyRoleType(lead.title);
    case "companyStage":
      return lead.extraction?.companyStage.value ?? "unknown";
    case "outreachStyle":
      return outreachStyle(lead);
    case "classification":
      return lead.score?.classification ?? "unscored";
  }
}

function buildRow(dimension: Dimension, value: string, group: Lead[]): RateRow {
  const stages = group.map(reached);
  const replied = stages.filter((s) => hasAny(s, REPLIED_OR_LATER)).length;
  return {
    dimension,
    value,
    n: group.length,
    replied,
    interview: stages.filter((s) => hasAny(s, INTERVIEW_OR_LATER)).length,
    offer: stages.filter((s) => s.has("offer")).length,
    replyRateCi: wilson(replied, group.length),
    smallSample: group.length < SMALL_SAMPLE_BELOW,
  };
}

function rateOf(row: RateRow): number {
  return row.n === 0 ? 0 : row.replied / row.n;
}

function rankRows(a: RateRow, b: RateRow): number {
  return rateOf(b) - rateOf(a) || b.n - a.n || a.value.localeCompare(b.value);
}

export function insights(leads: Lead[], pipeline: string): InsightsReport {
  const own = leads.filter((l) => l.pipeline === pipeline);
  // Jobs count from "applied". Other kinds have no application step, so being approved is the act.
  const acted = own.filter((l) => hasAny(reached(l), l.kind === "role" ? APPLIED_OR_LATER : ["approved", ...APPLIED_OR_LATER]));

  const rows: RateRow[] = [];
  const warnings: string[] = [];
  if (acted.length === 0) {
    warnings.push("no acted-on leads yet: nothing to compare");
  } else if (acted.length < TOO_FEW_OUTCOMES_BELOW) {
    warnings.push(`only ${acted.length} acted-on lead${acted.length === 1 ? "" : "s"}: too few outcomes to trust differences yet`);
  }
  if (acted.length > 0) {
    warnings.push("source: each lead is counted once, under the source type of its first source, so leads reported by several sources are not double counted");
  }

  for (const dimension of DIMENSIONS) {
    // For company, investor and partner pipelines the title is an organisation name, not a role.
    if (dimension === "roleType" && acted.some((l) => l.kind !== "role")) continue;
    const groups = new Map<string, Lead[]>();
    for (const lead of acted) {
      const value = dimensionValue(lead, dimension);
      groups.set(value, [...(groups.get(value) ?? []), lead]);
    }
    const dimRows = [...groups].map(([value, group]) => buildRow(dimension, value, group)).sort(rankRows);
    rows.push(...dimRows);
    const [first, second] = dimRows;
    if (first && second && intervalsOverlap(first.replyRateCi, second.replyRateCi)) {
      warnings.push(`${dimension}: no reliable difference between ${first.value} and ${second.value} (reply rate intervals overlap)`);
    }
  }
  return { pipeline, totalActedOn: acted.length, rows, warnings };
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;

const DIMENSION_TITLES: Record<Dimension, string> = {
  source: "By source type",
  roleType: "By role type",
  companyStage: "By company stage",
  outreachStyle: "By outreach style",
  classification: "By classification",
};

export function renderInsights(report: InsightsReport): string {
  const lines = [`Insights for ${report.pipeline}`, `Leads acted on: ${report.totalActedOn}`];
  for (const dimension of DIMENSIONS) {
    const rows = report.rows.filter((r) => r.dimension === dimension);
    if (rows.length === 0) continue;
    const width = Math.max(5, ...rows.map((r) => r.value.length));
    lines.push("", DIMENSION_TITLES[dimension]);
    lines.push(`  ${"value".padEnd(width)}  ${"n".padStart(3)}  ${"replied".padStart(7)}  ${"interview".padStart(9)}  ${"offer".padStart(5)}  reply rate (95% interval)`);
    for (const r of rows) {
      const rate = `${pct(rateOf(r))} (${pct(r.replyRateCi[0])} to ${pct(r.replyRateCi[1])})`;
      lines.push(
        `  ${r.value.padEnd(width)}  ${String(r.n).padStart(3)}  ${String(r.replied).padStart(7)}  ${String(r.interview).padStart(9)}  ${String(r.offer).padStart(5)}  ${rate}${r.smallSample ? "  small sample" : ""}`,
      );
    }
  }
  if (report.rows.length === 0) lines.push("", "Nothing has reached the applied stage yet, so there is nothing to compare.");
  if (report.warnings.length > 0) {
    lines.push("", "Warnings");
    for (const w of report.warnings) lines.push(`  - ${w}`);
  }
  return lines.join("\n") + "\n";
}
