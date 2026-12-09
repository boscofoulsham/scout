import type { Lead } from "../../../src/types.ts";

/** A fictional lead with sensible defaults; override what the test cares about. */
export function makeLead(overrides: Partial<Lead> = {}): Lead {
  return {
    id: "ashby:kestrel-health-demo:4411",
    pipeline: "jobs-demo",
    kind: "role",
    title: "Product Analyst",
    company: "Kestrel Health",
    companyKey: "kestrel health",
    url: "https://jobs.example/kestrel/4411",
    description: "Analyse product data.",
    firstSeenAt: "2026-12-01T09:00:00.000Z",
    lastSeenAt: "2026-12-08T09:00:00.000Z",
    status: "open",
    sources: [],
    stage: "found",
    stageHistory: [{ stage: "found", at: "2026-12-01T09:00:00.000Z" }],
    drafts: [],
    ...overrides,
  };
}
