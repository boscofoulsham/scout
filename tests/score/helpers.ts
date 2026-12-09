// Builders for score tests: fictional leads and criteria parsed through the real schema, so
// defaults (soft: false, thresholds) are the ones a pipeline file would get.

import { CriteriaSchema, type Criteria } from "../../src/config/schema.ts";
import type { Lead, ModelClient } from "../../src/types.ts";

export function makeLead(over: Partial<Lead> = {}): Lead {
  return {
    id: "ashby:kestrel-health-demo:4411",
    pipeline: "jobs",
    kind: "role",
    title: "Product Analyst",
    company: "Kestrel Health",
    companyKey: "kestrel health",
    companyDomain: "kestrelhealth.example",
    location: "London",
    url: "https://jobs.ashbyhq.com/kestrel-health-demo/4411",
    description: "Kestrel Health is a seed-stage startup. Salary £55,000 - £65,000 plus equity. Hybrid, 2 days a week in the office.",
    firstSeenAt: "2026-12-01T08:00:00Z",
    lastSeenAt: "2026-12-09T08:00:00Z",
    status: "open",
    sources: [
      {
        sourceId: "kestrel-ashby",
        sourceType: "ashby",
        url: "https://jobs.ashbyhq.com/kestrel-health-demo/4411",
        externalId: "4411",
        firstSeenAt: "2026-12-01T08:00:00Z",
        lastSeenAt: "2026-12-09T08:00:00Z",
      },
    ],
    stage: "found",
    stageHistory: [],
    drafts: [],
    ...over,
  };
}

export function criteria(input: unknown): Criteria {
  return CriteriaSchema.parse(input);
}

/** A model that returns canned replies in order and records every prompt it was sent. */
export function fakeModel(...replies: (string | Error)[]): ModelClient & { prompts: { prompt: string; system?: string }[] } {
  const prompts: { prompt: string; system?: string }[] = [];
  return {
    model: "fake-model",
    prompts,
    async complete(prompt, opts) {
      prompts.push({ prompt, system: opts?.system });
      const next = replies.shift();
      if (next === undefined) throw new Error("fake model has no more replies");
      if (next instanceof Error) throw next;
      return next;
    },
  };
}
