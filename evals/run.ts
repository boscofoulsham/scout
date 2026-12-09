#!/usr/bin/env node
// scout's own eval suite. Runs the real extraction, scoring, dedupe and drafting code over the
// labelled fictional dataset in evals/data, plus the multi-run scenarios in evals/scenarios.
//
//   node evals/run.ts --split test            human-readable report, exit 1 if any gate or floor fails
//   node evals/run.ts --split test --json     full results as JSON
//   node evals/run.ts --split test --metric fit_precision
//                                             one JSON line {metric, value, min, pass} for its gate; used by markscheme
//   node evals/run.ts --split test --floor fit_precision
//                                             the same for its regression floor
//
// Two sets of bounds. Gates (evals/thresholds.json) were set before the first full run and are never
// moved. Regression floors (evals/floors.json) sit a little below the scores the code has reached on
// both splits, so a change that loses ground fails CI even while it still clears the gates. A metric
// with nothing to measure (a zero denominator) is null, shown as "n/a", and fails any bound on it.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { loadPipeline } from "../src/config/load.ts";
import { copyChecks, draftFor } from "../src/draft/index.ts";
import { dedupe, normalise } from "../src/dedupe/index.ts";
import { extract } from "../src/extract/index.ts";
import { extractionText } from "../src/run/index.ts";
import { scoreLead } from "../src/score/index.ts";
import {
  EXTRACTION_FIELDS,
  type Classification,
  type Extraction,
  type ExtractionField,
  type Lead,
  type RawItem,
} from "../src/types.ts";
import { runScenarios } from "./scenarios/run-scenarios.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

export const PIPELINES = ["jobs", "sales-prospects", "fundraising", "partnerships"] as const;
const LABELS: Classification[] = ["fit", "stretch", "near-miss", "reject"];

export interface Case {
  case: string;
  item: RawItem;
  gold: {
    label: Classification;
    reason: string;
    fields: Record<ExtractionField, string | number | boolean | null>;
    dupGroup: string | null;
  };
}

export interface CaseResult {
  case: string;
  pipeline: string;
  gold: Classification;
  predicted: Classification;
  summary: string;
  fieldErrors: { field: ExtractionField; gold: unknown; got: unknown }[];
}

/** A ratio, or null when its denominator is 0 and there was nothing to measure. */
export type Ratio = number | null;

export interface Metrics {
  split: string;
  cases: number;
  fit_precision: Ratio;
  fit_recall: Ratio;
  label_accuracy: Ratio;
  extraction_accuracy: Ratio;
  extraction_by_field: Record<string, Ratio>;
  dedupe_precision: Ratio;
  dedupe_recall: Ratio;
  copy_check_pass_rate: Ratio;
  lookback_correctness: Ratio;
  closed_role_detection: Ratio;
  closed_role_false_closures: number;
  /** Share of the cross-source scenarios (one role from several sources) that end as one lead. */
  cross_source_dedupe: Ratio;
  confusion: Record<string, Record<string, number>>;
  per_pipeline: Record<string, { cases: number; fit_precision: Ratio; fit_recall: Ratio; label_accuracy: Ratio }>;
}

export function loadCases(pipeline: string, split: string): Case[] {
  const file = join(here, "data", pipeline, `${split}.jsonl`);
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l, i) => {
      try {
        return JSON.parse(l) as Case;
      } catch {
        throw new Error(`${file}:${i + 1} is not valid JSON`);
      }
    });
}

/** num / den rounded to three places, or null when den is 0: an empty set is not a perfect score. */
export function ratio(num: number, den: number): Ratio {
  return den === 0 ? null : Math.round((num / den) * 1000) / 1000;
}

function sameValue(gold: unknown, got: unknown): boolean {
  if (gold === null || gold === undefined) return got === null || got === undefined;
  if (typeof gold === "number" && typeof got === "number") return Math.abs(gold - got) <= Math.abs(gold) * 0.001;
  if (typeof gold === "string" && typeof got === "string") return gold.toLowerCase() === got.toLowerCase();
  return gold === got;
}

export interface PairCounts {
  tp: number;
  fp: number;
  fn: number;
}

/**
 * Pair counts of predicted clusters against gold duplicate groups: a pair is a true positive when both
 * put the two items together. Counts rather than ratios, so pipelines can be pooled.
 */
export function pairCounts(goldGroup: (string | null)[], predicted: string[]): PairCounts {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  for (let i = 0; i < goldGroup.length; i++) {
    for (let j = i + 1; j < goldGroup.length; j++) {
      const g = goldGroup[i] !== null && goldGroup[i] === goldGroup[j];
      const p = predicted[i] === predicted[j];
      if (g && p) tp++;
      else if (p) fp++;
      else if (g) fn++;
    }
  }
  return { tp, fp, fn };
}

/** Micro-averaged pairwise precision and recall: TP, FP and FN summed over every pipeline first. */
export function pooledPairwise(counts: PairCounts[]): { precision: Ratio; recall: Ratio } {
  const sum = counts.reduce((a, c) => ({ tp: a.tp + c.tp, fp: a.fp + c.fp, fn: a.fn + c.fn }), { tp: 0, fp: 0, fn: 0 });
  return { precision: ratio(sum.tp, sum.tp + sum.fp), recall: ratio(sum.tp, sum.tp + sum.fn) };
}

export async function evaluate(split: string): Promise<{ metrics: Metrics; results: CaseResult[] }> {
  const results: CaseResult[] = [];
  const fieldHits: Record<string, { ok: number; n: number }> = {};
  for (const f of EXTRACTION_FIELDS) fieldHits[f] = { ok: 0, n: 0 };
  let copyOk = 0;
  let copyN = 0;
  const pairs: PairCounts[] = [];

  for (const name of PIPELINES) {
    const cases = loadCases(name, split);
    if (cases.length === 0) continue;
    const { pipeline } = loadPipeline(join(root, "examples", name, "pipeline.yml"));

    const leads: Lead[] = [];
    for (const c of cases) {
      const lead = normalise(c.item, pipeline.name, pipeline.kind);
      // The same text the run extracts from, so the eval measures what production does.
      const extraction: Extraction = extract(extractionText(lead), { title: lead.title, location: lead.location });
      lead.extraction = extraction;
      const score = scoreLead(lead, pipeline.criteria);
      lead.score = score;
      leads.push(lead);

      const fieldErrors: CaseResult["fieldErrors"] = [];
      for (const f of EXTRACTION_FIELDS) {
        const gold = c.gold.fields[f];
        const got = extraction[f].value;
        fieldHits[f]!.n++;
        if (sameValue(gold, got)) fieldHits[f]!.ok++;
        else fieldErrors.push({ field: f, gold, got });
      }
      results.push({
        case: c.case,
        pipeline: name,
        gold: c.gold.label,
        predicted: score.classification,
        summary: score.summary,
        fieldErrors,
      });

      if (c.gold.label === "fit" && pipeline.drafts.enabled) {
        const draft = draftFor(lead, pipeline, pipeline.kind === "role" ? "application-note" : "outreach", new Date("2026-12-09T08:00:00Z"));
        const checks = copyChecks(draft.text, { maxWords: pipeline.drafts.max_words, bannedWords: pipeline.drafts.banned_words });
        copyN++;
        if (checks.every((k) => k.passed)) copyOk++;
      }
    }

    // Dedupe: feed each normalised lead in on its own, as separate runs would, and see where it lands.
    let known: Lead[] = [];
    const landed: string[] = [];
    for (const lead of leads) {
      const r = dedupe([{ ...lead, score: undefined }], known);
      known = r.leads;
      const mine = lead.sources[0]!;
      const home = known.find((k) => k.sources.some((s) => s.url === mine.url && s.sourceId === mine.sourceId));
      landed.push(home ? home.id : lead.id);
    }
    pairs.push(
      pairCounts(
        cases.map((c) => c.gold.dupGroup),
        landed,
      ),
    );
  }

  const confusion: Metrics["confusion"] = {};
  for (const g of LABELS) confusion[g] = Object.fromEntries(LABELS.map((p) => [p, 0]));
  for (const r of results) confusion[r.gold]![r.predicted]!++;

  const fitStats = (rs: CaseResult[]) => {
    const tp = rs.filter((r) => r.gold === "fit" && r.predicted === "fit").length;
    return {
      cases: rs.length,
      fit_precision: ratio(tp, rs.filter((r) => r.predicted === "fit").length),
      fit_recall: ratio(tp, rs.filter((r) => r.gold === "fit").length),
      label_accuracy: ratio(rs.filter((r) => r.gold === r.predicted).length, rs.length),
    };
  };

  const scen = await runScenarios();
  const all = fitStats(results);
  const byField = Object.fromEntries(EXTRACTION_FIELDS.map((f) => [f, ratio(fieldHits[f]!.ok, fieldHits[f]!.n)]));
  const dedupeScores = pooledPairwise(pairs);
  const totalOk = Object.values(fieldHits).reduce((a, h) => a + h.ok, 0);
  const totalN = Object.values(fieldHits).reduce((a, h) => a + h.n, 0);

  const metrics: Metrics = {
    split,
    cases: results.length,
    fit_precision: all.fit_precision,
    fit_recall: all.fit_recall,
    label_accuracy: all.label_accuracy,
    extraction_accuracy: ratio(totalOk, totalN),
    extraction_by_field: byField,
    dedupe_precision: dedupeScores.precision,
    dedupe_recall: dedupeScores.recall,
    copy_check_pass_rate: ratio(copyOk, copyN),
    lookback_correctness: ratio(scen.lookback.passed, scen.lookback.total),
    closed_role_detection: ratio(scen.closedRole.passed, scen.closedRole.total),
    closed_role_false_closures: scen.closedRole.falseClosures,
    cross_source_dedupe: ratio(scen.crossSourceDedupe.passed, scen.crossSourceDedupe.total),
    confusion,
    per_pipeline: Object.fromEntries(
      PIPELINES.map((p) => [p, fitStats(results.filter((r) => r.pipeline === p))]),
    ),
  };
  return { metrics, results };
}

export interface Gate {
  min?: number;
  max?: number;
}

/** Which file a bound comes from: a pre-registered gate or a regression floor. */
export type BoundKind = "gate" | "floor";
const BOUND_FILES: Record<BoundKind, string> = { gate: "thresholds.json", floor: "floors.json" };

export function loadBounds(kind: BoundKind): Record<string, Gate> {
  return JSON.parse(readFileSync(join(here, BOUND_FILES[kind]), "utf8")) as Record<string, Gate>;
}

/** What a gate's line says besides its key, where the key alone would mislead. */
export const GATE_DESCRIPTIONS: Record<string, string> = {
  // Fit drafts come from the pipeline's own template and are checked against that pipeline's own
  // copy rules, so this catches a broken template, not weak writing.
  copy_check_pass_rate: "template sanity check (drafts pass their own copy rules)",
};

export interface GateResult {
  value: Ratio;
  pass: boolean;
  /** Why a gate failed without a value to compare. */
  reason?: string;
}

/** A bounded metric with nothing to measure fails: a bound nobody can check must not read as passed. */
export function checkGate(metrics: Metrics, name: string, gate: Gate, kind: BoundKind = "gate"): GateResult {
  if (!Object.hasOwn(metrics, name)) throw new Error(`unknown metric ${name}`);
  const value = (metrics as unknown as Record<string, unknown>)[name];
  if (value === null) return { value: null, pass: false, reason: `${name} is not applicable on this split (nothing to measure), so its ${kind} cannot pass` };
  if (typeof value !== "number") throw new Error(`metric ${name} is not a number`);
  const pass = (gate.min === undefined || value >= gate.min) && (gate.max === undefined || value <= gate.max);
  return { value, pass };
}

const shown = (v: Ratio): string => (v === null ? "n/a" : String(v));

export type Bounds = Record<BoundKind, Record<string, Gate>>;

/** Whether every gate and every floor passes. */
export function allBoundsPass(metrics: Metrics, bounds: Bounds): boolean {
  return (Object.keys(bounds) as BoundKind[]).every((kind) => Object.entries(bounds[kind]).every(([n, g]) => checkGate(metrics, n, g, kind).pass));
}

function boundLines(metrics: Metrics, kind: BoundKind, bounds: Record<string, Gate>, notes: string[]): string[] {
  return Object.entries(bounds).map(([name, gate]) => {
    const { value, pass, reason } = checkGate(metrics, name, gate, kind);
    const bound = gate.min !== undefined ? `>= ${gate.min}` : `<= ${gate.max}`;
    const description = kind === "gate" ? GATE_DESCRIPTIONS[name] : undefined;
    if (reason) notes.push(`  ${reason}`);
    return `${pass ? "PASS" : "FAIL"}  ${name.padEnd(28)} ${shown(value).padStart(6)}  (${kind} ${bound})${description ? `  ${description}` : ""}`;
  });
}

function report(metrics: Metrics, results: CaseResult[], bounds: Bounds): string {
  const lines: string[] = [];
  lines.push(`scout eval, split "${metrics.split}", ${metrics.cases} labelled leads across ${PIPELINES.length} pipelines`);
  const notes: string[] = [];
  lines.push("", "Gates, set before the first full run (evals/thresholds.json):");
  lines.push(...boundLines(metrics, "gate", bounds.gate, notes));
  lines.push("", "Regression floors, just below the scores reached (evals/floors.json):");
  lines.push(...boundLines(metrics, "floor", bounds.floor, notes));
  if (notes.length) lines.push("", "Bounds with nothing to measure:", ...notes);
  lines.push("", "Extraction accuracy by field:");
  for (const [f, v] of Object.entries(metrics.extraction_by_field)) lines.push(`  ${f.padEnd(18)} ${shown(v)}`);
  lines.push("", "Per pipeline (fit precision / fit recall / label accuracy):");
  for (const [p, s] of Object.entries(metrics.per_pipeline)) {
    lines.push(`  ${p.padEnd(16)} n=${String(s.cases).padStart(3)}  ${shown(s.fit_precision)} / ${shown(s.fit_recall)} / ${shown(s.label_accuracy)}`);
  }
  lines.push("", "Confusion (rows gold, columns predicted):", `  ${"".padEnd(10)}${LABELS.map((l) => l.padStart(10)).join("")}`);
  for (const g of LABELS) lines.push(`  ${g.padEnd(10)}${LABELS.map((p) => String(metrics.confusion[g]![p]).padStart(10)).join("")}`);
  const wrong = results.filter((r) => r.gold !== r.predicted);
  if (wrong.length) {
    lines.push("", `Misclassified (${wrong.length}):`);
    for (const r of wrong.slice(0, 40)) lines.push(`  ${r.case}: gold ${r.gold}, got ${r.summary}`);
  }
  return lines.join("\n");
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      split: { type: "string", default: "test" },
      json: { type: "boolean", default: false },
      metric: { type: "string" },
      floor: { type: "string" },
      save: { type: "boolean", default: false },
    },
  });
  const split = values.split ?? "test";
  if (!["dev", "test"].includes(split)) {
    console.error('--split must be "dev" or "test"');
    return 2;
  }
  if (values.metric && values.floor) {
    console.error("give --metric or --floor, not both");
    return 2;
  }
  const bounds: Bounds = { gate: loadBounds("gate"), floor: loadBounds("floor") };
  const { metrics, results } = await evaluate(split);

  const one: [BoundKind, string] | undefined = values.metric ? ["gate", values.metric] : values.floor ? ["floor", values.floor] : undefined;
  if (one) {
    const [kind, metric] = one;
    const gate = bounds[kind][metric];
    if (!gate) {
      console.error(`no ${kind} for ${metric} in evals/${BOUND_FILES[kind]}`);
      return 2;
    }
    const { value, pass, reason } = checkGate(metrics, metric, gate, kind);
    console.log(JSON.stringify({ metric, kind, value, ...gate, pass, ...(reason ? { reason } : {}) }));
    if (reason) console.error(reason);
    return pass ? 0 : 1;
  }
  if (values.save) {
    mkdirSync(join(here, "results"), { recursive: true });
    writeFileSync(join(here, "results", `${split}.json`), JSON.stringify({ metrics, results }, null, 2) + "\n");
  }
  console.log(values.json ? JSON.stringify({ metrics, results }, null, 2) : report(metrics, results, bounds));
  return allBoundsPass(metrics, bounds) ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (err: unknown) => {
      console.error((err as Error).stack ?? String(err));
      process.exitCode = 2;
    },
  );
}

