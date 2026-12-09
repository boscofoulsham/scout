// Outcome analytics and criteria tuning. Deterministic statistics only: no model, no network.
export { insights, renderInsights, classifyRoleType, outreachStyle } from "./insights.ts";
export type { Dimension, InsightsReport, RateRow } from "./insights.ts";
export { tune, humanDecision } from "./tune.ts";
export type { ChangeKind, TuneChange, TuneProposal } from "./tune.ts";
export { wilson, intervalsOverlap } from "./stats.ts";
export { unifiedDiff } from "./diff.ts";
