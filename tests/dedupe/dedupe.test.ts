import { describe, expect, it } from "vitest";
import {
  canonicalId,
  companyKey,
  dedupe,
  leadAliases,
  locationBucket,
  normalise,
  normaliseUrl,
  sameOpportunity,
  titleKey,
} from "../../src/dedupe/index.ts";
import type { Lead, RawItem } from "../../src/types.ts";

const T0 = "2026-12-08T07:00:00.000Z";
const T1 = "2026-12-09T07:00:00.000Z";
const UUID = "1b9c2e70-4d1a-4f0e-9a51-6c3d2e1f0a11";
const ASHBY_URL = `https://jobs.ashbyhq.com/kestrel-health-demo/${UUID}`;

function raw(over: Partial<RawItem> = {}): RawItem {
  return {
    sourceId: "kestrel-ashby",
    sourceType: "ashby",
    externalId: UUID,
    url: ASHBY_URL,
    title: "Product Analyst",
    company: "Kestrel Health",
    location: "London, UK",
    description: "Work on product analytics.",
    fetchedAt: T0,
    ...over,
  };
}

function feedItem(over: Partial<RawItem> = {}): RawItem {
  return {
    sourceId: "jobs-feed",
    sourceType: "rss",
    url: "https://www.startupjobs.example/jobs/88123",
    title: "Product Analyst - London",
    company: "Kestrel Health Ltd",
    location: "London",
    description: "Short blurb.",
    fetchedAt: T0,
    ...over,
  };
}

const lead = (r: RawItem): Lead => normalise(r, "jobs", "role");

describe("companyKey", () => {
  it("prefers the registrable part of the domain without its TLD", () => {
    expect(companyKey("Kestrel", "kestrelhealth.example")).toBe("kestrelhealth");
    expect(companyKey("Anything", "https://www.careers.quillfern-robotics.example/jobs")).toBe("quillfernrobotics");
    expect(companyKey("Anything", "quillfernrobotics.co.uk")).toBe("quillfernrobotics");
  });

  it("folds the name and drops trailing legal suffixes", () => {
    expect(companyKey("Kestrel Health Ltd.")).toBe("kestrelhealth");
    expect(companyKey("KESTREL HEALTH LIMITED")).toBe("kestrelhealth");
    expect(companyKey("Tallowmere Freight Group plc")).toBe("tallowmerefreight");
    expect(companyKey("Brackenly B.V.")).toBe("brackenly");
    expect(companyKey("Café Lumière Quillon SAS")).toBe("cafelumierequillon");
  });

  it("keeps a suffix word when it is the whole name", () => {
    expect(companyKey("Labs")).toBe("labs");
    expect(companyKey("Group Inc")).toBe("group");
  });

  it("falls back to the name when the domain is blank", () => {
    expect(companyKey("Quillfern Robotics", "  ")).toBe("quillfernrobotics");
  });
});

describe("normaliseUrl and canonicalId", () => {
  it("drops scheme, www, default port, fragment, trailing slash and tracking parameters, and sorts the rest", () => {
    const a = normaliseUrl("https://www.Startupjobs.example:443/jobs/88123/?utm_source=x&b=2&a=1&gh_src=z&ref=feed#apply");
    const b = normaliseUrl("http://startupjobs.example/jobs/88123?a=1&b=2&lever-source=y&source=email");
    expect(a).toBe("startupjobs.example/jobs/88123?a=1&b=2");
    expect(b).toBe(a);
  });

  it("keeps meaningful parameters such as gh_jid", () => {
    expect(normaliseUrl("https://kestrelhealth.example/careers?gh_jid=4011")).toBe("kestrelhealth.example/careers?gh_jid=4011");
  });

  it("gives ATS postings an <ats>:<board>:<id> id", () => {
    expect(canonicalId(raw())).toBe(`ashby:kestrel-health-demo:${UUID}`);
  });

  it("gives the same id to a posting fetched through the watchlist and through a direct ATS source", () => {
    expect(canonicalId(raw({ sourceId: "watchlist", sourceType: "watchlist" }))).toBe(canonicalId(raw()));
  });

  it("uses the host as the board when the posting URL is on the company's own site", () => {
    const r = raw({ sourceType: "greenhouse", externalId: "4011", url: "https://kestrelhealth.example/careers?gh_jid=4011" });
    expect(canonicalId(r)).toBe("greenhouse:kestrelhealth.example:4011");
  });

  it("ignores an ATS domain that only appears in the path", () => {
    const r = raw({ sourceType: "watchlist", url: "https://kestrelhealth.example/go/jobs.lever.co/other-demo/1" });
    expect(canonicalId(r)).toMatch(/^url:[0-9a-f]{16}$/);
  });

  it("hashes the normalised URL for items without an ATS id", () => {
    const a = canonicalId(feedItem({ url: "https://www.startupjobs.example/jobs/88123?utm_campaign=z" }));
    const b = canonicalId(feedItem({ url: "https://startupjobs.example/jobs/88123/" }));
    expect(a).toMatch(/^url:[0-9a-f]{16}$/);
    expect(a).toBe(b);
  });

  it("does not let an externalId from a non-ATS source pose as an ATS id", () => {
    expect(canonicalId(feedItem({ externalId: "guid-1" }))).toMatch(/^url:/);
  });

  it("never gives two items without a URL the same id by accident", () => {
    const a = canonicalId(feedItem({ url: "", title: "Product Analyst" }));
    const b = canonicalId(feedItem({ url: "", title: "Data Analyst" }));
    expect(a).toMatch(/^item:/);
    expect(a).not.toBe(b);
  });

  it("identifies signal leads by company", () => {
    expect(canonicalId(feedItem({ sourceType: "signal", company: "Quillfern Robotics Ltd" }))).toBe("company:quillfernrobotics");
  });
});

describe("normalise", () => {
  it("builds a found, open lead with one source and a stage history", () => {
    const l = lead(raw({ companyDomain: "KestrelHealth.example", title: "  Product   Analyst " }));
    expect(l).toMatchObject({
      id: `ashby:kestrel-health-demo:${UUID}`,
      pipeline: "jobs",
      kind: "role",
      title: "Product Analyst",
      companyKey: "kestrelhealth",
      companyDomain: "kestrelhealth.example",
      status: "open",
      stage: "found",
      stageHistory: [{ stage: "found", at: T0 }],
      drafts: [],
      firstSeenAt: T0,
      lastSeenAt: T0,
    });
    expect(l.sources).toEqual([
      { sourceId: "kestrel-ashby", sourceType: "ashby", url: ASHBY_URL, externalId: UUID, firstSeenAt: T0, lastSeenAt: T0 },
    ]);
  });

  it("caps very long text from a source", () => {
    const l = lead(feedItem({ title: "Analyst ".repeat(200), description: "x".repeat(60_000) }));
    expect(l.title.length).toBeLessThanOrEqual(300);
    expect(l.description.length).toBe(50_000);
  });
});

describe("title and location keys", () => {
  it("strips gender tags, place-only parentheses and a trailing location", () => {
    expect(titleKey("Product Analyst (m/f/d) - London", "London")).toBe("product analyst");
    expect(titleKey("Product Analyst (Remote)")).toBe("product analyst");
    expect(titleKey("Product analyst, London or Remote")).toBe("product analyst");
    expect(titleKey("Backend Engineer | Berlin")).toBe("backend engineer");
  });

  it("keeps trailing segments that are part of the role", () => {
    expect(titleKey("Product Manager - Payments")).toBe("product manager payments");
    expect(titleKey("Engineer in Test")).toBe("engineer in test");
  });

  it("folds abbreviations and keeps seniority words", () => {
    expect(titleKey("Sr. Strategy & Ops Mgr")).toBe("senior strategy and operations manager");
    expect(titleKey("Jnr Data Analyst")).toBe("junior data analyst");
  });

  it("buckets locations by first place or remote", () => {
    expect(locationBucket("London, UK")).toBe("london");
    expect(locationBucket("Hybrid - Berlin")).toBe("berlin");
    expect(locationBucket("Remote (UK)")).toBe("remote");
    expect(locationBucket(undefined)).toBe("");
  });
});

describe("sameOpportunity", () => {
  it("matches the same role with different decoration", () => {
    expect(sameOpportunity(lead(raw()), lead(feedItem()))).toBe(true);
  });

  it("never matches senior with junior, even when the rest of a long title agrees", () => {
    const a = lead(feedItem({ title: "Senior Data Platform Engineer Payments Risk Ledger Team Core" }));
    const b = lead(feedItem({ title: "Junior Data Platform Engineer Payments Risk Ledger Team Core", url: "https://startupjobs.example/2" }));
    expect(sameOpportunity(a, b)).toBe(false);
  });

  it("matches titles with token Jaccard of at least 0.8", () => {
    const a = lead(feedItem({ title: "Growth Marketing Manager Consumer Products" }));
    const b = lead(feedItem({ title: "Growth Marketing Manager Consumer Products Europe", url: "https://startupjobs.example/2" }));
    const c = lead(feedItem({ title: "Growth Marketing Manager", url: "https://startupjobs.example/3" }));
    expect(sameOpportunity(a, b)).toBe(true);
    expect(sameOpportunity(a, c)).toBe(false);
  });

  it("needs compatible locations", () => {
    expect(sameOpportunity(lead(raw()), lead(feedItem({ title: "Product Analyst", location: "Berlin" })))).toBe(false);
    expect(sameOpportunity(lead(raw()), lead(feedItem({ title: "Product Analyst", location: undefined })))).toBe(true);
    expect(sameOpportunity(lead(raw({ location: "London or Remote" })), lead(feedItem({ location: "Remote" })))).toBe(true);
  });

  it("does not match different companies or an empty company key", () => {
    expect(sameOpportunity(lead(raw()), lead(feedItem({ company: "Quillfern Robotics" })))).toBe(false);
    expect(sameOpportunity(lead(feedItem({ company: "!!" })), lead(feedItem({ company: "??", url: "https://x.example/2" })))).toBe(false);
  });
});

describe("dedupe", () => {
  it("adds unknown leads and reports them as new", () => {
    const out = dedupe([lead(raw())], []);
    expect(out.leads).toHaveLength(1);
    expect(out.newIds).toEqual([`ashby:kestrel-health-demo:${UUID}`]);
    expect(out.mergedCount).toBe(0);
  });

  it("merges the same posting seen again without counting it as a merge", () => {
    const existing = [lead(raw())];
    const out = dedupe([lead(raw({ fetchedAt: T1 }))], existing);
    expect(out.leads).toHaveLength(1);
    expect(out.newIds).toEqual([]);
    expect(out.mergedCount).toBe(0);
    expect(out.leads[0]?.lastSeenAt).toBe(T1);
    expect(out.leads[0]?.sources[0]?.lastSeenAt).toBe(T1);
  });

  it("merges a feed entry linking to the ATS posting by URL, whatever its title", () => {
    const out = dedupe([lead(raw()), lead(feedItem({ url: `${ASHBY_URL}?utm_source=feed`, title: "Analytics role" }))], []);
    expect(out.leads).toHaveLength(1);
    expect(out.mergedCount).toBe(1);
  });

  it("merges fuzzily and keeps the earliest first seen, latest last seen, ATS url and longest description", () => {
    const existing = lead(feedItem({ description: "A much longer description of the analytics role and the team." }));
    existing.score = { value: 80, classification: "fit", summary: "fit", rules: [], method: "rules" };
    existing.stage = "applied";
    existing.stageHistory.push({ stage: "applied", at: T0 });
    const incoming = lead(raw({ fetchedAt: T1, description: "Short." }));
    const out = dedupe([incoming], [existing]);
    expect(out.leads).toHaveLength(1);
    const merged = out.leads[0] as Lead;
    expect(merged.id).toBe(existing.id);
    expect(merged.url).toBe(ASHBY_URL);
    expect(merged.description).toBe(existing.description);
    expect(merged.firstSeenAt).toBe(T0);
    expect(merged.lastSeenAt).toBe(T1);
    expect(merged.stage).toBe("applied");
    expect(merged.score?.classification).toBe("fit");
    expect(merged.sources.map((s) => s.sourceId)).toEqual(["jobs-feed", "kestrel-ashby"]);
    expect(out.mergedCount).toBe(1);
    expect(leadAliases(merged)).toContain(`ashby:kestrel-health-demo:${UUID}`);
  });

  it("unions sources by source id and normalised URL", () => {
    const a = lead(feedItem());
    const b = lead(feedItem({ url: "https://startupjobs.example/jobs/88123?utm_medium=rss", fetchedAt: T1 }));
    const out = dedupe([b], [a]);
    expect(out.leads[0]?.sources).toHaveLength(1);
    expect(out.mergedCount).toBe(0);
  });

  it("never merges two posting ids from the same board", () => {
    const first = lead(raw({ title: "Customer Success Manager" }));
    const second = lead(raw({ title: "Customer Success Manager", externalId: "2c8d3f81", url: "https://jobs.ashbyhq.com/kestrel-health-demo/2c8d3f81" }));
    const out = dedupe([first, second], []);
    expect(out.leads).toHaveLength(2);
    expect(out.newIds).toHaveLength(2);
  });

  it("merges leads arriving in the same batch from different sources", () => {
    const out = dedupe([lead(raw()), lead(feedItem()), lead(feedItem({ sourceId: "import", sourceType: "csv", url: "https://recruiter.example/4471", title: "Product analyst, London" }))], []);
    expect(out.leads).toHaveLength(1);
    expect(out.leads[0]?.sources).toHaveLength(3);
    expect(out.newIds).toHaveLength(1);
    expect(out.mergedCount).toBe(2);
  });

  it("does not mutate its inputs", () => {
    const existing = [lead(feedItem())];
    const snapshot = structuredClone(existing);
    dedupe([lead(raw({ fetchedAt: T1 }))], existing);
    expect(existing).toEqual(snapshot);
  });
});
