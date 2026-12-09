import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parsePipeline } from "../../src/config/load.ts";
import type { Classification, Draft, Lead, RuleResult, SeenEntry, Stage } from "../../src/types.ts";

export const FIXTURE_YAML = readFileSync(join(import.meta.dirname, "..", "fixtures", "learn", "jobs-demo.yml"), "utf8");
export const pipeline = parsePipeline(FIXTURE_YAML, "jobs-demo.yml");

let counter = 0;

export interface LeadOptions {
  title?: string;
  stages?: Stage[];
  sourceType?: string;
  extraSourceTypes?: string[];
  classification?: Classification;
  failedMust?: string;
  companyStage?: string;
  draftWords?: number;
  kind?: Lead["kind"];
}

/** Builds a lead whose history walks through the given stages in order. */
export function lead(o: LeadOptions = {}): Lead {
  counter++;
  const stages: Stage[] = o.stages ?? ["found"];
  const at = (i: number) => `2026-11-${String(10 + i).padStart(2, "0")}T09:00:00.000Z`;
  const rules: RuleResult[] = o.failedMust ? [{ ruleId: o.failedMust, kind: "must", matched: false, points: 0, reason: "failed" }] : [];
  const drafts: Draft[] =
    o.draftWords === undefined
      ? []
      : [{ kind: "outreach", text: "word ".repeat(o.draftWords).trim(), wordCount: o.draftWords, checks: [], createdAt: "2026-11-10T09:00:00.000Z" }];
  const sourceTypes = [o.sourceType ?? "ashby", ...(o.extraSourceTypes ?? [])];
  return {
    id: `lead-${counter}`,
    pipeline: "jobs-demo",
    kind: o.kind ?? "role",
    title: o.title ?? "Product Analyst",
    company: "Kestrel Health",
    companyKey: "kestrel health",
    url: `https://kestrelhealth.example/${counter}`,
    description: "",
    firstSeenAt: at(0),
    lastSeenAt: at(0),
    status: "open",
    sources: sourceTypes.map((sourceType) => ({ sourceId: `${sourceType}-1`, sourceType, url: `https://kestrelhealth.example/${counter}`, firstSeenAt: at(0), lastSeenAt: at(0) })),
    stage: stages[stages.length - 1] ?? "found",
    stageHistory: stages.map((stage, i) => ({ stage, at: at(i) })),
    drafts,
    ...(o.classification ? { score: { value: 60, classification: o.classification, summary: "s", rules, method: "rules" as const } } : {}),
    ...(o.companyStage
      ? {
          extraction: {
            companyStage: { value: o.companyStage, evidence: "e" },
          } as unknown as Lead["extraction"],
        }
      : {}),
  };
}

export const seen = (leadId: string, outcome: SeenEntry["outcome"], at = "2026-11-20T00:00:00.000Z"): SeenEntry => ({ leadId, aliases: [], outcome, at });
