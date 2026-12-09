#!/usr/bin/env node
// scout's own eval suite. Runs the real extraction, scoring, dedupe and drafting code over the
// labelled fictional dataset in evals/data, plus the multi-run scenarios in evals/scenarios.
//
//   node evals/run.ts --split test            human-readable report, exit 1 if any gate fails
//   node evals/run.ts --split test --json     full results as JSON
//   node evals/run.ts --split test --metric fit_precision
//                                             one JSON line {metric, value, min, pass}; used by markscheme
//
// Gates live in evals/thresholds.json and were set before the first full run.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { loadPipeline } from "../src/config/load.ts";
import { copyChecks, draftFor } from "../src/draft/index.ts";
import { dedupe, normalise } from "../src/dedupe/index.ts";
import { extract } from "../src/extract/index.ts";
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

export interface Metrics {
  split: string;
  cases: number;
  fit_precision: number;
  fit_recall: number;
  label_accuracy: number;
  extraction_accuracy: number;
  extraction_by_field: Record<string, number>;
  dedupe_precision: number;
  dedupe_recall: number;
  copy_check_pass_rate: number;
  lookback_correctness: number;
  closed_role_detection: number;
  closed_role_false_closures: number;
  confusion: Record<string, Record<string, number>>;
  per_pipeline: Record<string, { cases: number; fit_precision: number; fit_recall: number; label_accuracy: number }>;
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

const ratio = (num: number, den: number): number => (den === 0 ? 1 : num / den);
const round = (x: number): number => Math.round(x * 1000) / 1000;

function sameValue(gold: unknown, got: unknown): boolean {
  if (gold === null || gold === undefined) return got === null || got === undefined;
  if (typeof gold === "number" && typeof got === "number") return Math.abs(gold - got) <= Math.abs(gold) * 0.001;
  if (typeof gold === "string" && typeof got === "string") return gold.toLowerCase() === got.toLowerCase();
  return gold === got;
}

/** Pairwise precision and recall of predicted clusters against gold duplicate groups. */
export function pairwise(goldGroup: (string | null)[], predicted: string[]): { precision: number; recall: number } {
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
  return { precision: ratio(tp, tp + fp), recall: ratio(tp, tp + fn) };
}

export async function evaluate(split: string): Promise<{ metrics: Metrics; results: CaseResult[] }> {
  const results: CaseResult[] = [];
  const fieldHits: Record<string, { ok: number; n: number }> = {};
  for (const f of EXTRACTION_FIELDS) fieldHits[f] = { ok: 0, n: 0 };
  let copyOk = 0;
  let copyN = 0;
  const pairStats = { precisionNum: 0, precisionDen: 0, recallNum: 0, recallDen: 0 };

  for (const name of PIPELINES) {
    const cases = loadCases(name, split);
    if (cases.length === 0) continue;
    const { pipeline } = loadPipeline(join(root, "examples", name, "pipeline.yml"));

    const leads: Lead[] = [];
    for (const c of cases) {
      const lead = normalise(c.item, pipeline.name, pipeline.kind);
      const extraction: Extraction = extract(lead.description, { title: lead.title, location: lead.location });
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
    const { precision, recall } = pairwise(
      cases.map((c) => c.gold.dupGroup),
      landed,
    );
    // Weight per-pipeline pairwise scores by case count.
    pairStats.precisionNum += precision * cases.length;
    pairStats.precisionDen += cases.length;
    pairStats.recallNum += recall * cases.length;
    pairStats.recallDen += cases.length;
  }

  const confusion: Metrics["confusion"] = {};
  for (const g of LABELS) confusion[g] = Object.fromEntries(LABELS.map((p) => [p, 0]));
  for (const r of results) confusion[r.gold]![r.predicted]!++;

  const fitStats = (rs: CaseResult[]) => {
    const tp = rs.filter((r) => r.gold === "fit" && r.predicted === "fit").length;
    return {
      cases: rs.length,
      fit_precision: round(ratio(tp, rs.filter((r) => r.predicted === "fit").length)),
      fit_recall: round(ratio(tp, rs.filter((r) => r.gold === "fit").length)),
      label_accuracy: round(ratio(rs.filter((r) => r.gold === r.predicted).length, rs.length)),
    };
  };

  const scen = await runScenarios();
  const all = fitStats(results);
  const byField = Object.fromEntries(EXTRACTION_FIELDS.map((f) => [f, round(ratio(fieldHits[f]!.ok, fieldHits[f]!.n))]));
  const totalOk = Object.values(fieldHits).reduce((a, h) => a + h.ok, 0);
  const totalN = Object.values(fieldHits).reduce((a, h) => a + h.n, 0);

  const metrics: Metrics = {
    split,
    cases: results.length,
    fit_precision: all.fit_precision,
    fit_recall: all.fit_recall,
    label_accuracy: all.label_accuracy,
    extraction_accuracy: round(ratio(totalOk, totalN)),
    extraction_by_field: byField,
    dedupe_precision: round(ratio(pairStats.precisionNum, pairStats.precisionDen)),
    dedupe_recall: round(ratio(pairStats.recallNum, pairStats.recallDen)),
    copy_check_pass_rate: round(ratio(copyOk, copyN)),
    lookback_correctness: round(ratio(scen.lookback.passed, scen.lookback.total)),
    closed_role_detection: round(ratio(scen.closedRole.passed, scen.closedRole.total)),
    closed_role_false_closures: scen.closedRole.falseClosures,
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

export function loadGates(): Record<string, Gate> {
  return JSON.parse(readFileSync(join(here, "thresholds.json"), "utf8")) as Record<string, Gate>;
}

export function checkGate(metrics: Metrics, name: string, gate: Gate): { value: number; pass: boolean } {
  const value = (metrics as unknown as Record<string, number>)[name];
  if (typeof value !== "number") throw new Error(`unknown metric ${name}`);
  const pass = (gate.min === undefined || value >= gate.min) && (gate.max === undefined || value <= gate.max);
  return { value, pass };
}

function report(metrics: Metrics, results: CaseResult[], gates: Record<string, Gate>): string {
  const lines: string[] = [];
  lines.push(`scout eval, split "${metrics.split}", ${metrics.cases} labelled leads across ${PIPELINES.length} pipelines`);
  lines.push("");
  for (const [name, gate] of Object.entries(gates)) {
    const { value, pass } = checkGate(metrics, name, gate);
    const bound = gate.min !== undefined ? `>= ${gate.min}` : `<= ${gate.max}`;
    lines.push(`${pass ? "PASS" : "FAIL"}  ${name.padEnd(28)} ${String(value).padStart(6)}  (gate ${bound})`);
  }
  lines.push("", "Extraction accuracy by field:");
  for (const [f, v] of Object.entries(metrics.extraction_by_field)) lines.push(`  ${f.padEnd(18)} ${v}`);
  lines.push("", "Per pipeline (fit precision / fit recall / label accuracy):");
  for (const [p, s] of Object.entries(metrics.per_pipeline)) {
    lines.push(`  ${p.padEnd(16)} n=${String(s.cases).padStart(3)}  ${s.fit_precision} / ${s.fit_recall} / ${s.label_accuracy}`);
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
      save: { type: "boolean", default: false },
    },
  });
  const split = values.split ?? "test";
  if (!["dev", "test"].includes(split)) {
    console.error('--split must be "dev" or "test"');
    return 2;
  }
  const gates = loadGates();
  const { metrics, results } = await evaluate(split);

  if (values.metric) {
    const gate = gates[values.metric];
    if (!gate) {
      console.error(`no gate for ${values.metric} in evals/thresholds.json`);
      return 2;
    }
    const { value, pass } = checkGate(metrics, values.metric, gate);
    console.log(JSON.stringify({ metric: values.metric, value, ...gate, pass }));
    return pass ? 0 : 1;
  }
  if (values.save) {
    mkdirSync(join(here, "results"), { recursive: true });
    writeFileSync(join(here, "results", `${split}.json`), JSON.stringify({ metrics, results }, null, 2) + "\n");
  }
  console.log(values.json ? JSON.stringify({ metrics, results }, null, 2) : report(metrics, results, gates));
  const allPass = Object.entries(gates).every(([n, g]) => checkGate(metrics, n, g).pass);
  return allPass ? 0 : 1;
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

