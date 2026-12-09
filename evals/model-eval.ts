#!/usr/bin/env node
// Measures what the optional model adjustment adds on top of the rules, on the held-out test split.
// Needs ANTHROPIC_API_KEY; without it, it prints "skipped" and exits 0 (skipped is never a pass).
// Runs in CI only on demand (.github/workflows/model-eval.yml), because it costs money.
//
//   node evals/model-eval.ts [--split test] [--model claude-haiku-5-5]

import { join } from "node:path";
import { parseArgs } from "node:util";
import { loadPipeline } from "../src/config/load.ts";
import { normalise } from "../src/dedupe/index.ts";
import { extract } from "../src/extract/index.ts";
import { liveHttp } from "../src/http/index.ts";
import { modelFromEnv } from "../src/model/index.ts";
import { scoreLead, scoreWithModel } from "../src/score/index.ts";
import type { Classification } from "../src/types.ts";
import { loadCases, PIPELINES } from "./run.ts";

interface Row {
  case: string;
  gold: Classification;
  rules: Classification;
  model: Classification;
  adjust: number;
}

function stats(rows: Row[], pick: (r: Row) => Classification) {
  const tp = rows.filter((r) => r.gold === "fit" && pick(r) === "fit").length;
  const predicted = rows.filter((r) => pick(r) === "fit").length;
  const actual = rows.filter((r) => r.gold === "fit").length;
  const round = (x: number) => Math.round(x * 1000) / 1000;
  return {
    fit_precision: round(predicted ? tp / predicted : 1),
    fit_recall: round(actual ? tp / actual : 1),
    label_accuracy: round(rows.filter((r) => r.gold === pick(r)).length / rows.length),
  };
}

async function main(): Promise<number> {
  const { values } = parseArgs({ options: { split: { type: "string", default: "test" }, model: { type: "string", default: "claude-haiku-5-5" } } });
  const model = modelFromEnv(process.env, liveHttp({ perHostIntervalMs: 200, timeoutMs: 60_000 }), values.model);
  if (!model) {
    console.log("model eval skipped: ANTHROPIC_API_KEY is not set");
    return 0;
  }
  const root = join(import.meta.dirname, "..");
  const rows: Row[] = [];
  let failures = 0;
  for (const name of PIPELINES) {
    const { pipeline } = loadPipeline(join(root, "examples", name, "pipeline.yml"));
    const criteria = { ...pipeline.criteria, model: { enabled: true, model: model.model, max_adjust: 15 } };
    for (const c of loadCases(name, values.split ?? "test")) {
      const lead = normalise(c.item, pipeline.name, pipeline.kind);
      lead.extraction = extract(lead.description, { title: lead.title, location: lead.location });
      const rules = scoreLead(lead, criteria);
      const adjusted = await scoreWithModel(lead, criteria, rules, model);
      if (adjusted.method !== "rules+model" && rules.classification !== "reject") failures++;
      rows.push({ case: c.case, gold: c.gold.label, rules: rules.classification, model: adjusted.classification, adjust: adjusted.value - rules.value });
    }
  }
  const before = stats(rows, (r) => r.rules);
  const after = stats(rows, (r) => r.model);
  const lines = [
    `model ${model.model}, split ${values.split}, ${rows.length} cases, ${failures} model calls failed or unparsable`,
    `rules only:   fit precision ${before.fit_precision}, fit recall ${before.fit_recall}, label accuracy ${before.label_accuracy}`,
    `rules+model:  fit precision ${after.fit_precision}, fit recall ${after.fit_recall}, label accuracy ${after.label_accuracy}`,
    `labels changed by the model: ${rows.filter((r) => r.rules !== r.model).map((r) => `${r.case} ${r.rules}->${r.model} (gold ${r.gold})`).join("; ") || "none"}`,
  ];
  const annotate = process.env.GITHUB_ACTIONS === "true";
  for (const l of lines) console.log(annotate ? `::notice title=model eval::${l}` : l);
  return 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    console.error(err);
    process.exitCode = 2;
  },
);
