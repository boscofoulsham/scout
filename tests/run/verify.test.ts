import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { normalise } from "../../src/dedupe/index.ts";
import { verifyLeads } from "../../src/run/verify.ts";
import type { Lead, RawItem, RunContext } from "../../src/types.ts";
import { scriptedHttp, type HttpRoute } from "../../evals/scenarios/fakes.ts";

const NOW = "2026-12-09T07:00:00.000Z";
const fixture = (name: string): string => readFileSync(join(import.meta.dirname, "../fixtures/run", name), "utf8");

const POSTING = "https://quillfernrobotics.example/careers/jobs/5521-robotics-engineer";
const ATS_ID = "ashby:kestrel-health-demo:1b9c2e70";

function feedLead(over: Partial<RawItem> = {}, lastVerifiedAt?: string): Lead {
  const l = normalise(
    {
      sourceId: "jobs-feed",
      sourceType: "rss",
      url: POSTING,
      title: "Robotics Engineer",
      company: "Quillfern Robotics",
      location: "London",
      fetchedAt: "2026-12-01T07:00:00.000Z",
      ...over,
    },
    "jobs",
    "role",
  );
  return lastVerifiedAt ? { ...l, lastVerifiedAt } : l;
}

function atsLead(): Lead {
  return normalise(
    {
      sourceId: "kestrel-ashby",
      sourceType: "ashby",
      externalId: "1b9c2e70",
      url: "https://jobs.ashbyhq.com/kestrel-health-demo/1b9c2e70",
      title: "Product Analyst",
      company: "Kestrel Health",
      fetchedAt: "2026-12-01T07:00:00.000Z",
    },
    "jobs",
    "role",
  );
}

function ctx(routes: Record<string, HttpRoute> = {}): RunContext & { http: ReturnType<typeof scriptedHttp>; lines: string[] } {
  const lines: string[] = [];
  return { now: () => new Date(NOW), http: scriptedHttp(routes), log: (l) => void lines.push(l), lines };
}

const none = new Set<string>();

async function verifyOne(lead: Lead, route: HttpRoute) {
  const c = ctx({ [lead.url]: route });
  const [r] = await verifyLeads([lead], { fetchedBoards: none, seenExternalKeys: none, ctx: c });
  return r;
}

describe("verifyLeads: ATS leads", () => {
  it("closes a posting missing from a board fetched this run, without an HTTP call", async () => {
    const c = ctx();
    const results = await verifyLeads([atsLead()], { fetchedBoards: new Set(["ashby:kestrel-health-demo"]), seenExternalKeys: none, ctx: c });
    expect(results).toEqual([{ leadId: ATS_ID, status: "closed", checkedAt: NOW, detail: "no longer listed on ashby:kestrel-health-demo" }]);
    expect(c.http.calls).toHaveLength(0);
  });

  it("keeps a posting that is listed this run open", async () => {
    const results = await verifyLeads([atsLead()], {
      fetchedBoards: new Set(["ashby:kestrel-health-demo"]),
      seenExternalKeys: new Set([ATS_ID]),
      ctx: ctx(),
    });
    expect(results[0]?.status).toBe("open");
  });

  it("trusts the board over a feed that still lists the role", async () => {
    const lead = atsLead();
    lead.sources.push({ sourceId: "jobs-feed", sourceType: "rss", url: "https://startupjobs.example/jobs/9", firstSeenAt: NOW, lastSeenAt: NOW });
    const feedId = normalise({ sourceId: "jobs-feed", sourceType: "rss", url: "https://startupjobs.example/jobs/9", title: "x", company: "y", fetchedAt: NOW }, "jobs", "role").id;
    const results = await verifyLeads([lead], { fetchedBoards: new Set(["ashby:kestrel-health-demo"]), seenExternalKeys: new Set([feedId]), ctx: ctx() });
    expect(results[0]?.status).toBe("closed");
  });

  it("leaves a posting alone when its board failed to fetch", async () => {
    const c = ctx();
    const results = await verifyLeads([atsLead()], { fetchedBoards: none, failedBoards: new Set(["ashby:kestrel-health-demo"]), seenExternalKeys: none, ctx: c });
    expect(results[0]?.status).toBe("open");
    expect(results[0]?.detail).toMatch(/could not be fetched/);
    expect(c.http.calls).toHaveLength(0);
  });

  it("checks the posting URL when its board was not fetched at all this run", async () => {
    const lead = atsLead();
    const r = await verifyOne(lead, { status: 404 });
    expect(r?.status).toBe("closed");
  });
});

describe("verifyLeads: URL checks", () => {
  it("closes on 404 and 410", async () => {
    expect((await verifyOne(feedLead(), { status: 404 }))?.status).toBe("closed");
    expect((await verifyOne(feedLead(), { status: 410 }))?.detail).toBe("posting page returned HTTP 410");
  });

  it("closes a page that says applications are closed", async () => {
    const r = await verifyOne(feedLead(), { body: fixture("posting-closed.html") });
    expect(r).toMatchObject({ status: "closed", detail: 'posting page says "no longer accepting applications"' });
  });

  it("keeps a live page open, ignoring phrases inside scripts", async () => {
    expect((await verifyOne(feedLead(), { body: fixture("posting-live.html") }))?.status).toBe("open");
  });

  it("closes a redirect to a careers listing that no longer shows the role", async () => {
    const r = await verifyOne(feedLead(), { url: "https://quillfernrobotics.example/careers", body: fixture("careers-listing.html") });
    expect(r?.status).toBe("closed");
    expect(r?.detail).toMatch(/redirects to https:\/\/quillfernrobotics\.example\/careers/);
  });

  it("keeps a redirect to a listing that still shows the role open", async () => {
    const body = fixture("careers-listing.html").replace("Operations Manager", "Robotics Engineer");
    expect((await verifyOne(feedLead(), { url: "https://quillfernrobotics.example/careers", body }))?.status).toBe("open");
  });

  it("does not treat a redirect to another posting page as a listing", async () => {
    const r = await verifyOne(feedLead(), { url: "https://quillfernrobotics.example/careers/jobs/7788", body: fixture("careers-listing.html") });
    expect(r?.status).toBe("open");
  });

  it("leaves the status unchanged on network errors and server errors", async () => {
    const err = await verifyOne(feedLead(), { error: "socket hang up" });
    expect(err).toMatchObject({ status: "open", detail: "check failed (socket hang up); status unchanged" });
    expect((await verifyOne(feedLead(), { status: 503 }))?.status).toBe("open");
    expect((await verifyOne(feedLead(), { status: 429 }))?.status).toBe("open");
  });

  it("skips the HTTP check for leads a source listed this run", async () => {
    const lead = feedLead();
    const c = ctx();
    const results = await verifyLeads([lead], { fetchedBoards: none, seenExternalKeys: new Set([lead.id]), ctx: c });
    expect(results[0]?.status).toBe("open");
    expect(c.http.calls).toHaveLength(0);
  });

  it("ignores leads that are not open", async () => {
    const results = await verifyLeads([{ ...feedLead(), status: "closed" }], { fetchedBoards: none, seenExternalKeys: none, ctx: ctx() });
    expect(results).toEqual([]);
  });

  it("caps HTTP checks per run, oldest verification first, and logs the rest", async () => {
    const leads = [
      feedLead({ url: "https://quillfernrobotics.example/careers/jobs/1001" }, "2026-12-08T07:00:00.000Z"),
      feedLead({ url: "https://quillfernrobotics.example/careers/jobs/1002" }),
      feedLead({ url: "https://quillfernrobotics.example/careers/jobs/1003" }, "2026-12-01T07:00:00.000Z"),
    ];
    const c = ctx(Object.fromEntries(leads.map((l) => [l.url, { body: fixture("posting-live.html") }])));
    const results = await verifyLeads(leads, { fetchedBoards: none, seenExternalKeys: none, ctx: c, maxHttpChecks: 2 });
    expect(c.http.calls.map((r) => r.url)).toEqual([
      "https://quillfernrobotics.example/careers/jobs/1002",
      "https://quillfernrobotics.example/careers/jobs/1003",
    ]);
    expect(results).toHaveLength(2);
    expect(c.lines).toEqual(["verify: checked 2 of 3 posting URLs; the rest wait for the next run"]);
  });
});
