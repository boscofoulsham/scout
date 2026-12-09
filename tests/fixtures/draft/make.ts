// Builders for fictional pipelines and leads, shared by the draft, digest and notify tests.
import { PipelineSchema } from "../../../src/config/schema.ts";
import type { Pipeline } from "../../../src/config/schema.ts";
import type { Lead, Score, Signal } from "../../../src/types.ts";

export function makePipeline(overrides: Record<string, unknown> = {}): Pipeline {
  return PipelineSchema.parse({
    version: 1,
    name: "jobs-demo",
    kind: "role",
    profile: {
      summary: "Data analyst with three years in health tech and a bias for plain dashboards. I also write SQL for fun.",
      name: "Sam Sample",
      sign_off: "Thanks, Sam",
    },
    sources: [{ id: "kestrel-ashby", type: "ashby", board: "kestrel-health-demo", company: "Kestrel Health" }],
    criteria: {
      prefer: [
        { id: "health", weight: 30, description: "Health tech product", when: { field: "text", any: ["health"] } },
        { id: "remote", weight: 20, description: "Remote friendly.", when: { field: "text", any: ["remote"] } },
      ],
    },
    ...overrides,
  });
}

export function makeScore(over: Partial<Score> = {}): Score {
  return {
    value: 82,
    classification: "fit",
    summary: "fit: matches health and remote",
    method: "rules",
    rules: [
      { ruleId: "health", kind: "prefer", matched: true, points: 30, reason: 'text mentions "health"' },
      { ruleId: "remote", kind: "prefer", matched: true, points: 20, reason: 'text mentions "remote"' },
    ],
    ...over,
  };
}

export function makeLead(over: Partial<Lead> = {}): Lead {
  return {
    id: "ashby:kestrel-health-demo:4411",
    pipeline: "jobs-demo",
    kind: "role",
    title: "Product Analyst",
    company: "Kestrel Health",
    companyKey: "kestrel health",
    url: "https://jobs.kestrelhealth.example/roles/4411",
    description: "Analyse product data for a remote health tech team.",
    postedAt: "2026-12-07T09:00:00Z",
    firstSeenAt: "2026-12-09T06:00:00Z",
    lastSeenAt: "2026-12-09T06:00:00Z",
    status: "open",
    sources: [],
    score: makeScore(),
    stage: "found",
    stageHistory: [{ stage: "found", at: "2026-12-09T06:00:00Z" }],
    drafts: [],
    ...over,
  };
}

export function makeSignal(over: Partial<Signal> = {}): Signal {
  return {
    id: "sig-1",
    kind: "funding",
    company: "Larkspur Labs",
    headline: "Larkspur Labs raises 4m seed round",
    url: "https://news.example/larkspur",
    sourceId: "funding-rss",
    at: "2026-12-05T08:00:00Z",
    details: { round: "seed", amount: 4_000_000, currency: "GBP" },
    ...over,
  };
}

export function makeWarmLead(over: Partial<Lead> = {}): Lead {
  return makeLead({
    id: "signal:larkspur-labs",
    kind: "company",
    title: "Larkspur Labs",
    company: "Larkspur Labs",
    companyKey: "larkspur labs",
    url: "https://news.example/larkspur",
    score: undefined,
    signal: makeSignal(),
    ...over,
  });
}
