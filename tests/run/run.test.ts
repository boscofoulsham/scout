import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fileStore } from "../../src/memory/index.ts";
import { parseSeenMarkdown } from "../../src/memory/markdown.ts";
import { seenFromDecision, setStage } from "../../src/pipeline/index.ts";
import { boardAuthority, computeSince, runPipelineWith, type RunModules } from "../../src/run/index.ts";
import { ATS_ENDPOINTS } from "../../src/sources/ats/endpoints.ts";
import { renderAtsResponse } from "../../src/sources/ats/render.ts";
import { MAX_POSTINGS } from "../../src/sources/ats/shared.ts";
import { buildSource } from "../../src/sources/index.ts";
import { syncWatchlist } from "../../src/watchlist/index.ts";
import type { Classification, Lead, ModelClient, RunRecord, RunState, Signal, Store } from "../../src/types.ts";
import { createFakes, loadedPipeline, memoryStore, scriptedHttp, type HttpRoute, type RunScript, type SourceScript } from "../fixtures/run/fakes.ts";

const DAY = 86_400_000;
const T0 = "2026-12-06T07:00:00.000Z";
const T1 = "2026-12-07T07:00:00.000Z";
const T2 = "2026-12-08T07:00:00.000Z";

const ASHBY = { id: "kestrel-ashby", type: "ashby", board: "kestrel-health-demo", company: "Kestrel Health" };
const FEED = { id: "jobs-feed", type: "rss", url: "https://feeds.example/jobs.xml" };
const FUNDING = { id: "funding", type: "funding-rss", url: "https://news.example/funding.xml" };

type Item = NonNullable<SourceScript["items"]>[number];

function posting(id: string, title = "Product Analyst"): Item {
  return { externalId: id, url: `https://jobs.ashbyhq.com/kestrel-health-demo/${id}`, title, company: "Kestrel Health", location: "London" };
}

function feedEntry(url: string, title = "Product Analyst - London", company = "Kestrel Health Ltd"): Item {
  return { url, title, company, location: "London" };
}

type MemoryStore = ReturnType<typeof memoryStore>;

/** Drives several runs against one store (in memory unless given), with per-test module overrides. */
function harness<S extends Store = MemoryStore>(
  config: Record<string, unknown>,
  opts: { classify?: (l: Lead) => Classification; modules?: Partial<RunModules>; store?: S } = {},
) {
  const loaded = loadedPipeline(config);
  // S defaults to the in-memory store, which is what is built when no store is given.
  const store = opts.store ?? (memoryStore() as unknown as S);
  const fakes = createFakes(opts.classify);
  const modules: RunModules = { ...fakes.modules, ...opts.modules };
  const lines: string[] = [];
  return {
    store,
    fakes,
    modules,
    lines,
    name: loaded.pipeline.name,
    loaded,
    run(script: RunScript, http: Record<string, HttpRoute> = {}, model?: ModelClient | null) {
      fakes.setRun(script);
      const ctx = { now: () => new Date(script.at), http: scriptedHttp(http), log: (l: string) => void lines.push(l) };
      return runPipelineWith(loaded, { ctx, store, model }, modules);
    },
    leads: (): Lead[] => store.loadLeads(loaded.pipeline.name),
    runs: (): RunRecord[] => store.loadRunState(loaded.pipeline.name).runs,
  };
}

describe("computeSince", () => {
  const now = new Date(T2);
  const rec = (startedAt: string, status: RunRecord["status"]): RunRecord => ({ runId: startedAt, pipeline: "p", startedAt, status, since: startedAt });

  it("uses first_run_days when nothing has completed", () => {
    expect(computeSince({ pipeline: "p", runs: [] }, now, 7).getTime()).toBe(now.getTime() - 7 * DAY);
    expect(computeSince({ pipeline: "p", runs: [rec(T1, "failed"), rec(T0, "running")] }, now, 3).getTime()).toBe(now.getTime() - 3 * DAY);
  });

  it("uses the start of the latest completed run", () => {
    const state: RunState = { pipeline: "p", lastCompletedRunStartedAt: T0, runs: [rec(T0, "completed"), rec(T1, "failed")] };
    expect(computeSince(state, now, 7).toISOString()).toBe(T0);
  });

  it("takes the later of the stored pointer and the run records", () => {
    const state: RunState = { pipeline: "p", lastCompletedRunStartedAt: T0, runs: [rec(T1, "completed")] };
    expect(computeSince(state, now, 7).toISOString()).toBe(T1);
  });

  it("ignores starts in the future and unreadable dates", () => {
    const state: RunState = { pipeline: "p", lastCompletedRunStartedAt: "2027-01-01T00:00:00Z", runs: [rec("garbage", "completed"), rec(T0, "completed")] };
    expect(computeSince(state, now, 7).toISOString()).toBe(T0);
  });
});

describe("runPipelineWith: lookback and run records", () => {
  it("first run looks back first_run_days and records running, then completed", async () => {
    const h = harness({ sources: [FEED], lookback: { first_run_days: 10 } });
    const states: string[] = [];
    const save = h.store.saveRunState.bind(h.store);
    h.store.saveRunState = (p, s) => {
      states.push(s.runs.at(-1)?.status ?? "none");
      save(p, s);
    };
    const summary = await h.run({ at: T2 });
    expect(h.fakes.sinceBySource.get("jobs-feed")).toBe(new Date(Date.parse(T2) - 10 * DAY).toISOString());
    expect(states).toEqual(["running", "completed"]);
    expect(summary.run).toMatchObject({ status: "completed", startedAt: T2, finishedAt: T2, since: "2026-11-28T07:00:00.000Z" });
    expect(h.store.loadRunState(h.name).lastCompletedRunStartedAt).toBe(T2);
  });

  it("a failed run is recorded with its error, rethrown, and does not move the lookback", async () => {
    const h = harness({ sources: [FEED] });
    await h.run({ at: T0 });
    await expect(h.run({ at: T1, crash: true })).rejects.toThrow("simulated crash");
    expect(h.runs().at(-1)).toMatchObject({ status: "failed", startedAt: T1, error: "simulated crash while building the digest" });
    expect(h.store.loadRunState(h.name).lastCompletedRunStartedAt).toBe(T0);
  });

  it("after a skipped day (T0 completed, T1 failed) the run at T2 fetches since T0", async () => {
    const h = harness({ sources: [FEED] });
    await h.run({ at: T0 });
    await h.run({ at: T1, crash: true }).catch(() => undefined);
    const summary = await h.run({ at: T2 });
    expect(h.fakes.sinceBySource.get("jobs-feed")).toBe(T0);
    expect(summary.run.since).toBe(T0);
    expect(h.runs().map((r) => r.status)).toEqual(["completed", "failed", "completed"]);
  });

  it("gives runs started at the same instant distinct ids", async () => {
    const h = harness({ sources: [FEED] });
    await h.run({ at: T0 });
    await h.run({ at: T0 });
    const ids = h.runs().map((r) => r.runId);
    expect(new Set(ids).size).toBe(2);
  });

  it("keeps the original error when recording the failure also fails", async () => {
    const h = harness({ sources: [FEED] });
    let calls = 0;
    const save = h.store.saveRunState.bind(h.store);
    h.store.saveRunState = (p, s) => {
      if (++calls > 1) throw new Error("disk full");
      save(p, s);
    };
    await expect(h.run({ at: T0, crash: true })).rejects.toThrow("simulated crash");
    expect(h.lines.some((l) => l.includes("could not record the failed run: disk full"))).toBe(true);
  });
});

describe("runPipelineWith: dedupe, seen list and closures", () => {
  it("turns the same posting from two sources into one lead with two sources", async () => {
    const h = harness({ sources: [ASHBY, FEED] });
    const summary = await h.run({
      at: T0,
      fetch: { "kestrel-ashby": { items: [posting("4411")] }, "jobs-feed": { items: [feedEntry("https://startupjobs.example/jobs/9")] } },
    });
    const leads = h.leads();
    expect(leads).toHaveLength(1);
    expect(leads[0]?.sources.map((s) => s.sourceId).sort()).toEqual(["jobs-feed", "kestrel-ashby"]);
    expect(summary.newLeadIds).toEqual(["ashby:kestrel-health-demo:4411"]);
    expect(summary.digest.counts).toMatchObject({ fetched: 2, new: 1, merged: 1, fit: 1 });
  });

  it("does not surface a lead again once surfaced, even when leads.json lost it", async () => {
    const h = harness({ sources: [ASHBY] });
    const first = await h.run({ at: T0, fetch: { "kestrel-ashby": { items: [posting("4411")] } } });
    expect(first.newLeadIds).toHaveLength(1);
    expect(h.store.loadSeen(h.name)).toMatchObject([
      { leadId: "ashby:kestrel-health-demo:4411", aliases: [expect.stringMatching(/^url:/)], outcome: "surfaced", at: T0 },
    ]);

    h.store.saveLeads(h.name, []);
    const second = await h.run({ at: T1, fetch: { "kestrel-ashby": { items: [posting("4411")] } } });
    expect(second.newLeadIds).toEqual([]);
    expect(second.digest.counts).toMatchObject({ new: 0, duplicatesSkipped: 1 });
    expect(h.leads()).toHaveLength(1);
  });

  it("does not surface a feed entry that points at an already surfaced posting", async () => {
    const h = harness({ sources: [ASHBY, FEED] });
    await h.run({ at: T0, fetch: { "kestrel-ashby": { items: [posting("4411")] } } });
    h.store.saveLeads(h.name, []);
    const second = await h.run({
      at: T1,
      fetch: { "jobs-feed": { items: [feedEntry("https://jobs.ashbyhq.com/kestrel-health-demo/4411?utm_source=feed", "Analyst")] } },
    });
    expect(second.newLeadIds).toEqual([]);
  });

  it("closes a posting missing from a board fetched successfully, with the date", async () => {
    const h = harness({ sources: [ASHBY] });
    await h.run({ at: T0, fetch: { "kestrel-ashby": { items: [posting("4411"), posting("4412", "Product Designer")] } } });
    const summary = await h.run({ at: T1, fetch: { "kestrel-ashby": { items: [posting("4412", "Product Designer")] } } });
    expect(summary.closedLeadIds).toEqual(["ashby:kestrel-health-demo:4411"]);
    expect(summary.digest.closed).toEqual([{ leadId: "ashby:kestrel-health-demo:4411", title: "Product Analyst", company: "Kestrel Health", closedAt: T1 }]);
    const closed = h.leads().find((l) => l.id === "ashby:kestrel-health-demo:4411");
    expect(closed).toMatchObject({ status: "closed", closedAt: T1, lastVerifiedAt: T1 });
    expect(summary.digest.counts.closed).toBe(1);
  });

  it("does not close anything when the board fetch fails", async () => {
    const h = harness({ sources: [ASHBY] });
    await h.run({ at: T0, fetch: { "kestrel-ashby": { items: [posting("4411")] } } });
    const summary = await h.run({ at: T1, fetch: { "kestrel-ashby": { warnings: ["kestrel-ashby: HTTP 502"] } } });
    expect(summary.closedLeadIds).toEqual([]);
    expect(h.leads()[0]?.status).toBe("open");
    expect(summary.warnings).toEqual(["kestrel-ashby: HTTP 502"]);
    expect(summary.digest.warnings).toEqual(["kestrel-ashby: HTTP 502"]);
    // The caller prints the summary's warnings; logging them here too printed each one twice.
    expect(h.lines.some((l) => l.includes("HTTP 502"))).toBe(false);
  });

  it("does not close a posting missing from a board that was read only in part", async () => {
    const h = harness({ sources: [ASHBY] });
    await h.run({ at: T0, fetch: { "kestrel-ashby": { items: [posting("4411"), posting("4412", "Product Designer")] } } });
    const summary = await h.run({ at: T1, fetch: { "kestrel-ashby": { items: [posting("4412", "Product Designer")], partial: true } } });
    expect(summary.closedLeadIds).toEqual([]);
    expect(h.leads().map((l) => l.status)).toEqual(["open", "open"]);
  });

  it("keeps a lead beyond the posting cap open when the real adapter truncates its board", async () => {
    const h = harness({ sources: [ASHBY] }, { modules: { buildSource } });
    const board = (ids: string[]) => ({
      [ATS_ENDPOINTS.ashby.listUrl("kestrel-health-demo")]: {
        body: renderAtsResponse("ashby", "kestrel-health-demo", ids.map((id) => ({ ...posting(id), sourceId: "kestrel-ashby", sourceType: "ashby", fetchedAt: T0 }))),
      },
    });
    await h.run({ at: T0 }, board(["4411", "4412"]));
    // The second run's board is over the cap, and 4411 sits past it.
    const filler = Array.from({ length: MAX_POSTINGS - 1 }, (_, i) => String(10_000 + i));
    const summary = await h.run({ at: T1 }, board(["4412", ...filler, "4411"]));
    expect(summary.closedLeadIds).toEqual([]);
    expect(h.leads().find((l) => l.id === "ashby:kestrel-health-demo:4411")?.status).toBe("open");
    expect(summary.warnings).toEqual([
      `kestrel-ashby: ashby board kestrel-health-demo lists more than ${MAX_POSTINGS} postings; read the first ${MAX_POSTINGS}; postings missing from it are not treated as closed this run`,
    ]);
    // The same board read in full does close the missing posting.
    const third = await h.run({ at: T2 }, board(["4412"]));
    expect(third.closedLeadIds).toContain("ashby:kestrel-health-demo:4411");
    // Five thousand new postings in one run take a couple of seconds; the default timeout is too tight under coverage.
  }, 60_000);

  it.each([
    ["a configured board", { sources: [{ id: "harbour-tt", type: "teamtailor", board: "harbourlight-demo", company: "Harbourlight" }] }],
    ["a watchlist company", { sources: [{ id: "harbour-tt", type: "watchlist" }], watchlist: [{ name: "Harbourlight", ats: "teamtailor", board: "harbourlight-demo" }] }],
  ])("keeps a lead open when the Teamtailor page that would list it fails, for %s", async (_label, config) => {
    const board = "harbourlight-demo";
    // The real watchlist sync, so a watchlist company reaches the real adapter with its board.
    const h = harness(config, { modules: { buildSource, syncWatchlist } });
    const endpoint = ATS_ENDPOINTS.teamtailor;
    const items = (from: number, count: number) =>
      Array.from({ length: count }, (_, i) => ({
        sourceId: "harbour-tt", sourceType: "teamtailor", externalId: `tt-${from + i}`, url: `https://${board}.teamtailor.com/jobs/${from + i}`,
        title: `Role ${from + i}`, company: "Harbourlight", fetchedAt: T0,
      }));
    const page = (from: number, count: number) => ({ body: renderAtsResponse("teamtailor", board, items(from, count)) });
    const nextPage = endpoint.paging?.pageUrl(board, 100) ?? "";
    await h.run({ at: T0 }, { [endpoint.listUrl(board)]: page(1, 100), [nextPage]: page(101, 5) });
    expect(h.leads()).toHaveLength(105);
    const summary = await h.run({ at: T1 }, { [endpoint.listUrl(board)]: page(1, 100), [nextPage]: { status: 503 } });
    expect(summary.closedLeadIds).toEqual([]);
    expect(h.leads().every((l) => l.status === "open")).toBe(true);
    expect(summary.warnings).toHaveLength(1);
    expect(summary.warnings[0]).toContain("page at offset 100 failed");
  });

  it("treats a board as able to close leads only when it was read in full, cleanly, with postings", () => {
    const item = { sourceId: "s", sourceType: "ashby", url: "https://jobs.ashbyhq.com/x-demo/1", title: "Analyst", company: "X", fetchedAt: T0 };
    expect(boardAuthority({ items: [item], signals: [], warnings: [] })).toBe("authoritative");
    expect(boardAuthority({ items: [item], signals: [], warnings: [], partial: true })).toBe("failed");
    expect(boardAuthority({ items: [item], signals: [], warnings: ["x-demo: HTTP 500"] })).toBe("failed");
    expect(boardAuthority({ items: [], signals: [], warnings: [] })).toBe("empty");
  });

  it("closes feed leads by URL check and leaves them open on a network error", async () => {
    const h = harness({ sources: [FEED] });
    const a = "https://startupjobs.example/jobs/101";
    const b = "https://startupjobs.example/jobs/102";
    await h.run({ at: T0, fetch: { "jobs-feed": { items: [feedEntry(a, "Data Engineer"), feedEntry(b, "Sales Lead")] } } });
    const summary = await h.run({ at: T1 }, { [a]: { status: 404 }, [b]: { error: "ETIMEDOUT" } });
    expect(summary.closedLeadIds).toHaveLength(1);
    expect(h.leads().map((l) => [l.title, l.status]).sort()).toEqual([
      ["Data Engineer", "closed"],
      ["Sales Lead", "open"],
    ]);
  });

  it("passes maxHttpChecks through to verification", async () => {
    const loaded = loadedPipeline({ sources: [FEED] });
    const store = memoryStore();
    const fakes = createFakes();
    const urls = ["https://startupjobs.example/jobs/201", "https://startupjobs.example/jobs/202", "https://startupjobs.example/jobs/203"];
    fakes.setRun({ at: T0, fetch: { "jobs-feed": { items: urls.map((u, i) => feedEntry(u, `Role ${i}`)) } } });
    await runPipelineWith(loaded, { ctx: { now: () => new Date(T0), http: scriptedHttp({}), log: () => {} }, store }, fakes.modules);
    fakes.setRun({ at: T1 });
    const http = scriptedHttp(Object.fromEntries(urls.map((u) => [u, { status: 200, body: "<p>Role</p>" }])));
    await runPipelineWith(loaded, { ctx: { now: () => new Date(T1), http, log: () => {} }, store, maxHttpChecks: 1 }, fakes.modules);
    expect(http.calls).toHaveLength(1);
  });

  it("reopens a closed posting its board lists again", async () => {
    const h = harness({ sources: [ASHBY] });
    await h.run({ at: T0, fetch: { "kestrel-ashby": { items: [posting("4411"), posting("4412", "Designer")] } } });
    await h.run({ at: T1, fetch: { "kestrel-ashby": { items: [posting("4412", "Designer")] } } });
    const third = await h.run({ at: T2, fetch: { "kestrel-ashby": { items: [posting("4411"), posting("4412", "Designer")] } } });
    expect(h.leads().every((l) => l.status === "open" && l.closedAt === undefined)).toBe(true);
    expect(third.newLeadIds).toEqual([]);
  });

  it("works through watchlist companies one board at a time", async () => {
    const h = harness({
      sources: [{ id: "watchlist", type: "watchlist" }],
      watchlist: [
        { name: "Kestrel Health", ats: "ashby", board: "kestrel-health-demo" },
        { name: "Tallowmere Freight", ats: "lever", board: "tallowmere-freight-demo" },
      ],
    });
    const tallowmere: Item = { externalId: "77", url: "https://jobs.lever.co/tallowmere-freight-demo/77", title: "Ops Associate", company: "Tallowmere Freight" };
    await h.run({ at: T0, fetch: { "watchlist/Kestrel Health": { items: [posting("4411"), posting("4412", "X")] }, "watchlist/Tallowmere Freight": { items: [tallowmere] } } });
    const summary = await h.run({
      at: T1,
      fetch: { "watchlist/Kestrel Health": { items: [posting("4412", "X")] }, "watchlist/Tallowmere Freight": { warnings: ["lever: HTTP 500"] } },
    });
    expect(summary.closedLeadIds).toEqual(["ashby:kestrel-health-demo:4411"]);
    expect(h.leads().find((l) => l.id === "lever:tallowmere-freight-demo:77")?.status).toBe("open");
    expect(h.store.loadWatchlist(h.name).map((c) => c.lastPolledAt)).toEqual([T1, T1]);
  });
});

describe("runPipelineWith: scoring, drafts, seen outcomes and counts", () => {
  const classify = (l: Lead): Classification =>
    l.title.includes("Designer") ? "near-miss" : l.title.includes("Sales") ? "reject" : l.title.includes("Engineer") ? "stretch" : "fit";

  it("records seen outcomes and drafts for the configured classes", async () => {
    const h = harness({ sources: [ASHBY], drafts: { for: ["fit", "stretch"] } }, { classify });
    const summary = await h.run({
      at: T0,
      fetch: { "kestrel-ashby": { items: [posting("1"), posting("2", "Product Designer"), posting("3", "Sales Rep"), posting("4", "Data Engineer")] } },
    });
    const seen = h.store.loadSeen(h.name);
    expect(seen.map((e) => [e.leadId.split(":")[2], e.outcome, e.reason])).toEqual([
      ["1", "surfaced", undefined],
      ["2", "near-miss", "near-miss: scripted"],
      ["3", "logged", "reject: scripted"],
      ["4", "surfaced", undefined],
    ]);
    const drafts = Object.fromEntries(h.leads().map((l) => [l.title, l.drafts.map((d) => d.kind)]));
    expect(drafts).toEqual({ "Product Analyst": ["application-note"], "Product Designer": [], "Sales Rep": [], "Data Engineer": ["application-note"] });
    expect(summary.digest.counts).toMatchObject({ new: 4, fit: 1, stretch: 1, nearMiss: 1, reject: 1 });
    expect(h.leads().every((l) => l.extraction !== undefined && l.score !== undefined)).toBe(true);
  });

  it("writes no drafts when drafts are disabled", async () => {
    const h = harness({ sources: [ASHBY], drafts: { enabled: false } });
    await h.run({ at: T0, fetch: { "kestrel-ashby": { items: [posting("1")] } } });
    expect(h.leads()[0]?.drafts).toEqual([]);
  });

  it("keeps the scores of known leads", async () => {
    let calls = 0;
    const h = harness({ sources: [ASHBY] });
    h.modules.scoreLead = (lead, criteria) => (calls++, h.fakes.modules.scoreLead(lead, criteria));
    await h.run({ at: T0, fetch: { "kestrel-ashby": { items: [posting("1")] } } });
    await h.run({ at: T1, fetch: { "kestrel-ashby": { items: [posting("1")] } } });
    expect(calls).toBe(1);
  });

  it("uses the model when enabled and configured, and keeps the rules score when it fails", async () => {
    const model: ModelClient = { model: "test", complete: async () => "" };
    const ok = harness({ sources: [ASHBY], criteria: { model: { enabled: true } } });
    await ok.run({ at: T0, fetch: { "kestrel-ashby": { items: [posting("1")] } } }, {}, model);
    expect(ok.leads()[0]?.score?.method).toBe("rules+model");

    const failing = harness(
      { sources: [ASHBY], criteria: { model: { enabled: true } } },
      { modules: { scoreWithModel: async () => Promise.reject(new Error("HTTP 529")) } },
    );
    const summary = await failing.run({ at: T0, fetch: { "kestrel-ashby": { items: [posting("1")] } } }, {}, model);
    expect(failing.leads()[0]?.score?.method).toBe("rules");
    expect(summary.warnings).toEqual(["model scoring failed for ashby:kestrel-health-demo:1 (HTTP 529); kept the rules score"]);
  });

  it("logs that model scoring was skipped when no model is configured", async () => {
    const h = harness({ sources: [ASHBY], criteria: { model: { enabled: true } } });
    await h.run({ at: T0, fetch: { "kestrel-ashby": { items: [posting("1")] } } });
    expect(h.lines).toContain("scenario: model scoring is enabled but no model is configured; skipped");
    expect(h.leads()[0]?.score?.method).toBe("rules");
  });

  it("turns a throwing source and items without a URL into warnings", async () => {
    const h = harness({ sources: [ASHBY, FEED] });
    h.modules.buildSource = (cfg, deps) =>
      cfg.id === "jobs-feed"
        ? { id: cfg.id, type: cfg.type, fetch: () => Promise.reject(new Error("boom")) }
        : h.fakes.modules.buildSource(cfg, deps);
    const summary = await h.run({ at: T0, fetch: { "kestrel-ashby": { items: [posting("1"), { ...posting("2"), url: " " }] } } });
    expect(summary.warnings).toEqual(["jobs-feed: boom", "kestrel-ashby: skipped an item with no URL"]);
    expect(summary.digest.counts.warnings).toBe(2);
    expect(h.leads()).toHaveLength(1);
  });

  it("adds follow-up drafts for leads that have gone quiet", async () => {
    const h = harness(
      { sources: [ASHBY] },
      { modules: { dueFollowUps: (leads) => leads.filter((l) => l.stage === "applied").map((lead) => ({ lead, quietDays: 9, nudge: 1 })) } },
    );
    await h.run({ at: T0, fetch: { "kestrel-ashby": { items: [posting("1")] } } });
    const applied = h.leads().map((l) => ({ ...l, stage: "applied" as const }));
    h.store.saveLeads(h.name, applied);
    const summary = await h.run({ at: T1, fetch: { "kestrel-ashby": { items: [posting("1")] } } });
    expect(summary.digest.followUps).toEqual([
      { leadId: "ashby:kestrel-health-demo:1", title: "Product Analyst", company: "Kestrel Health", stage: "applied", quietDays: 9, draft: "Nudge 1 for Product Analyst" },
    ]);
    expect(h.leads()[0]?.drafts.map((d) => d.kind)).toEqual(["application-note", "follow-up"]);
  });
});

describe("runPipelineWith: signals", () => {
  const signal = (company: string, domain?: string): Signal => ({
    id: `sig-${company}`,
    kind: "funding",
    company,
    ...(domain ? { companyDomain: domain } : {}),
    headline: `${company} raises £4m seed`,
    url: "https://news.example/2026/12/roundup",
    sourceId: "funding",
    at: T0,
  });

  it("proposes signal companies for review and surfaces warm company leads with no open role", async () => {
    const h = harness({ sources: [ASHBY, FUNDING], drafts: { for: ["fit", "warm"] } });
    const summary = await h.run({
      at: T0,
      fetch: {
        "kestrel-ashby": { items: [posting("1")] },
        funding: { signals: [signal("Quillfern Robotics", "quillfernrobotics.example"), signal("Brackenly Analytics"), signal("Kestrel Health")] },
      },
    });
    const pending = h.store.loadWatchlist(h.name).filter((c) => c.status === "pending-review").map((c) => c.name);
    expect(pending).toEqual(["Quillfern Robotics", "Brackenly Analytics", "Kestrel Health"]);
    expect(summary.digest.pendingWatchlist).toHaveLength(3);

    const warm = h.leads().filter((l) => l.signal);
    // Both signals share one roundup URL; the company is what keeps them apart.
    expect(warm.map((l) => [l.id, l.kind, l.title, l.description])).toEqual([
      ["company:brackenlyanalytics", "company", "Brackenly Analytics", "Brackenly Analytics raises £4m seed"],
      ["company:quillfernrobotics", "company", "Quillfern Robotics", "Quillfern Robotics raises £4m seed"],
    ]);
    expect(summary.digest.warmNoRole.map((r) => r.leadId)).toEqual(["company:quillfernrobotics", "company:brackenlyanalytics"]);
    expect(warm.every((l) => l.drafts.length === 1 && l.drafts[0]?.kind === "outreach")).toBe(true);
  });

  it("makes no warm leads when warm_leads is off, and no proposals when auto_add is off", async () => {
    const h = harness({ sources: [FUNDING], signals: { warm_leads: false, auto_add: false } });
    await h.run({ at: T0, fetch: { funding: { signals: [signal("Quillfern Robotics")] } } });
    expect(h.leads()).toEqual([]);
    expect(h.store.loadWatchlist(h.name)).toEqual([]);
  });

  it("uses the pipeline kind for warm leads outside job searches", async () => {
    const h = harness({ kind: "investor", sources: [FUNDING] });
    await h.run({ at: T0, fetch: { funding: { signals: [signal("Quillfern Robotics")] } } });
    expect(h.leads()[0]?.kind).toBe("investor");
  });
});

describe("runPipelineWith: the seen list is the authority", () => {
  const ID = "ashby:kestrel-health-demo:4411";
  const OTHER = "ashby:kestrel-health-demo:4412";
  const both = { "kestrel-ashby": { items: [posting("4411"), posting("4412", "Product Designer")] } };

  it("surfaces a known lead again once its seen entry is removed, re-adds the entry and keeps its one draft", async () => {
    const h = harness({ sources: [ASHBY] });
    await h.run({ at: T0, fetch: both });
    h.store.forgetSeen(h.name, ID);

    const second = await h.run({ at: T1, fetch: both });
    expect(second.newLeadIds).toEqual([ID]);
    expect(second.digest.newFits.map((i) => i.leadId)).toEqual([ID]);
    expect(second.digest.counts).toMatchObject({ new: 0, known: 2, resurfaced: 1, fit: 1 });
    expect(h.store.loadSeen(h.name).find((e) => e.leadId === ID)).toMatchObject({ outcome: "surfaced", at: T1 });
    expect(h.leads().find((l) => l.id === ID)?.drafts.map((d) => d.kind)).toEqual(["application-note"]);
    expect(h.lines).toContain(`${ID}: not on the seen list, surfaced again`);

    const third = await h.run({ at: T2, fetch: both });
    expect(third.newLeadIds).toEqual([]);
  });

  it("surfaces a known lead again even when no source listed it this run", async () => {
    const h = harness({ sources: [FEED] });
    const url = "https://startupjobs.example/jobs/301";
    await h.run({ at: T0, fetch: { "jobs-feed": { items: [feedEntry(url)] } } });
    const [lead] = h.leads();
    h.store.forgetSeen(h.name, lead?.id ?? "");
    const second = await h.run({ at: T1 }, { [url]: { status: 200, body: "<p>Product Analyst</p>" } });
    expect(second.newLeadIds).toEqual([lead?.id]);
  });

  it("scores a resurfaced lead that was never scored, and leaves scored ones alone", async () => {
    const h = harness({ sources: [ASHBY] });
    let calls = 0;
    h.modules.scoreLead = (lead, criteria) => (calls++, h.fakes.modules.scoreLead(lead, criteria));
    await h.run({ at: T0, fetch: both });
    expect(calls).toBe(2);
    h.store.saveLeads(h.name, h.leads().map((l) => (l.id === ID ? { ...l, score: undefined, extraction: undefined } : l)));
    h.store.forgetSeen(h.name, ID);
    h.store.forgetSeen(h.name, OTHER);
    await h.run({ at: T1, fetch: both });
    expect(calls).toBe(3);
    expect(h.leads().every((l) => l.score !== undefined && l.extraction !== undefined)).toBe(true);
  });

  it.each([
    ["approved", "approved"],
    ["rejected", "rejected"],
    ["applied", "applied"],
  ] as const)("never resurfaces a lead the human %s, even with its seen entry gone", async (_label, stage) => {
    const h = harness({ sources: [ASHBY] });
    await h.run({ at: T0, fetch: both });
    h.store.saveLeads(
      h.name,
      h.leads().map((l) => (l.id === ID ? { ...l, stage, stageHistory: [...l.stageHistory, { stage, at: T0 }] } : l)),
    );
    h.store.forgetSeen(h.name, ID);
    const second = await h.run({ at: T1, fetch: both });
    expect(second.newLeadIds).toEqual([]);
  });

  it("never resurfaces a lead moved back to found after a decision", async () => {
    const h = harness({ sources: [ASHBY] });
    await h.run({ at: T0, fetch: both });
    h.store.saveLeads(
      h.name,
      h.leads().map((l) =>
        l.id === ID ? { ...l, stageHistory: [...l.stageHistory, { stage: "approved" as const, at: T0 }, { stage: "found" as const, at: T0 }] } : l,
      ),
    );
    h.store.forgetSeen(h.name, ID);
    expect((await h.run({ at: T1, fetch: both })).newLeadIds).toEqual([]);
  });

  it("does not resurface a lead that closed this run or was already closed", async () => {
    const h = harness({ sources: [ASHBY] });
    await h.run({ at: T0, fetch: both });
    h.store.forgetSeen(h.name, ID);
    // 4411 is missing from a board that answered, so it closes rather than resurfacing.
    const second = await h.run({ at: T1, fetch: { "kestrel-ashby": { items: [posting("4412", "Product Designer")] } } });
    expect(second.closedLeadIds).toEqual([ID]);
    expect(second.newLeadIds).toEqual([]);
    const third = await h.run({ at: T2, fetch: { "kestrel-ashby": { items: [posting("4412", "Product Designer")] } } });
    expect(third.newLeadIds).toEqual([]);
  });

  it("does not resurface a lead still covered by another entry's alias", async () => {
    const h = harness({ sources: [ASHBY] });
    await h.run({ at: T0, fetch: both });
    const urlAlias = h.store.loadSeen(h.name).find((e) => e.leadId === ID)?.aliases[0] ?? "";
    h.store.forgetSeen(h.name, ID);
    h.store.addSeen(h.name, [{ leadId: "hand-written", aliases: [urlAlias], outcome: "logged", at: T0 }]);
    expect((await h.run({ at: T1, fetch: both })).newLeadIds).toEqual([]);
  });
});

describe("runPipelineWith: warm leads", () => {
  const funding = (company: string): Signal => ({
    id: `sig-${company}`,
    kind: "funding",
    company,
    headline: `${company} raises £4m seed`,
    url: `https://news.example/2026/12/${company.toLowerCase().replace(/\s+/g, "-")}`,
    sourceId: "funding",
    at: T0,
  });

  it("drafts outreach for a warm company the role criteria reject, and counts it only as warm", async () => {
    const h = harness({ sources: [ASHBY, FUNDING], drafts: { for: ["fit", "warm"] } }, { classify: (l) => (l.signal ? "reject" : "fit") });
    const summary = await h.run({
      at: T0,
      fetch: { "kestrel-ashby": { items: [posting("1")] }, funding: { signals: [funding("Marram Maps")] } },
    });
    const warm = h.leads().find((l) => l.signal);
    expect(warm).toMatchObject({ title: "Marram Maps", description: "Marram Maps raises £4m seed" });
    expect(warm?.drafts.map((d) => d.kind)).toEqual(["outreach"]);
    expect(summary.digest.warmNoRole.map((r) => r.leadId)).toEqual(["company:marrammaps"]);
    expect(summary.digest.counts).toMatchObject({ fetched: 1, new: 1, fit: 1, reject: 0, nearMiss: 0, warmNoRole: 1 });
    expect(h.store.loadSeen(h.name).find((e) => e.leadId === "company:marrammaps")).toMatchObject({ outcome: "surfaced" });
    expect(h.store.loadSeen(h.name).find((e) => e.leadId === "company:marrammaps")?.reason).toBeUndefined();
  });

  it("drafts nothing for warm companies when warm is not in drafts.for", async () => {
    const h = harness({ sources: [FUNDING], drafts: { for: ["fit"] } });
    await h.run({ at: T0, fetch: { funding: { signals: [funding("Marram Maps")] } } });
    expect(h.leads()[0]?.drafts).toEqual([]);
  });
});

describe("runPipelineWith: verification spares settled leads", () => {
  it.each(["rejected", "withdrawn"] as const)("does not URL-check a %s lead", async (stage) => {
    const h = harness({ sources: [FEED] });
    const a = "https://startupjobs.example/jobs/401";
    const b = "https://startupjobs.example/jobs/402";
    await h.run({ at: T0, fetch: { "jobs-feed": { items: [feedEntry(a, "Data Engineer"), feedEntry(b, "Sales Lead")] } } });
    h.store.saveLeads(h.name, h.leads().map((l) => (l.url === a ? { ...l, stage, stageHistory: [...l.stageHistory, { stage, at: T0 }] } : l)));
    // a would 404 if checked; any check, even a failed one, would also move its lastVerifiedAt to T1.
    const summary = await h.run({ at: T1 }, { [a]: { status: 404 }, [b]: { status: 200, body: "<p>Sales Lead</p>" } });
    expect(summary.closedLeadIds).toEqual([]);
    const byUrl = Object.fromEntries(h.leads().map((l) => [l.url, [l.status, l.lastVerifiedAt]]));
    expect(byUrl).toEqual({ [a]: ["open", T0], [b]: ["open", T1] });
  });
});

describe("runPipelineWith: counts add up", () => {
  const sum = (c: Record<string, number>) => (c.new ?? 0) + (c.merged ?? 0) + (c.known ?? 0) + (c.duplicatesSkipped ?? 0) + (c.skipped ?? 0);

  it("splits every fetched item into new, merged, known, on the seen list or skipped", async () => {
    const h = harness({ sources: [ASHBY, FEED] });
    const first = await h.run({ at: T0, fetch: { "kestrel-ashby": { items: [posting("1"), posting("2", "Data Engineer")] } } });
    expect(first.digest.counts).toMatchObject({ fetched: 2, new: 2, merged: 0, known: 0, duplicatesSkipped: 0, skipped: 0 });
    expect(sum(first.digest.counts)).toBe(2);

    // A rerun: the same two postings again, one of them also through the feed (a new source), a brand
    // new posting, a posting already on the seen list from an earlier life, and an item with no URL.
    h.store.addSeen(h.name, [{ leadId: "ashby:kestrel-health-demo:9", aliases: [], outcome: "rejected", at: T0 }]);
    const second = await h.run({
      at: T1,
      fetch: {
        "kestrel-ashby": { items: [posting("1"), posting("2", "Data Engineer"), posting("3", "Product Designer"), posting("9", "Sales Rep"), { ...posting("10"), url: "" }] },
        "jobs-feed": { items: [feedEntry("https://jobs.ashbyhq.com/kestrel-health-demo/1?utm_source=feed")] },
      },
    });
    expect(second.digest.counts).toMatchObject({ fetched: 6, new: 1, merged: 1, known: 2, duplicatesSkipped: 1, skipped: 1, resurfaced: 0 });
    expect(sum(second.digest.counts)).toBe(second.digest.counts.fetched);
  });

  it("counts a rerun of the same items as already known", async () => {
    const h = harness({ sources: [ASHBY] });
    const items = { "kestrel-ashby": { items: [posting("1"), posting("2", "Data Engineer"), posting("3", "Designer")] } };
    await h.run({ at: T0, fetch: items });
    const again = await h.run({ at: T1, fetch: items });
    expect(again.digest.counts).toMatchObject({ fetched: 3, new: 0, merged: 0, known: 3, duplicatesSkipped: 0 });
  });
});

describe("runPipelineWith: hand-written seen lines", () => {
  it("hides a lead matching a line written with a title and company but no id, before the lead exists", async () => {
    const h = harness({ sources: [ASHBY] });
    h.store.addSeen(h.name, parseSeenMarkdown("- [stated] rejected: product analyst at KESTREL HEALTH\n", "2026-12-01"));
    const first = await h.run({ at: T0, fetch: { "kestrel-ashby": { items: [posting("1"), posting("2", "Data Engineer")] } } });
    expect(first.newLeadIds).toEqual(["ashby:kestrel-health-demo:2"]);
    expect(first.digest.counts).toMatchObject({ fetched: 2, new: 1, duplicatesSkipped: 1 });
    // Known now, never decided on, and still matched by the line: it does not resurface either.
    const second = await h.run({ at: T1, fetch: { "kestrel-ashby": { items: [posting("1"), posting("2", "Data Engineer")] } } });
    expect(second.newLeadIds).toEqual([]);
  });

  it("does not hide another posting with the same title just because a decided lead's line carries that title", async () => {
    const h = harness({ sources: [ASHBY] });
    await h.run({ at: T0, fetch: { "kestrel-ashby": { items: [posting("1")] } } });
    const [decided] = h.leads();
    if (!decided) throw new Error("expected a lead");
    h.store.addSeen(h.name, [seenFromDecision(decided, "rejected", "wrong team", T0)]);
    const berlin = { ...posting("2"), location: "Berlin" };
    const second = await h.run({ at: T1, fetch: { "kestrel-ashby": { items: [posting("1"), berlin] } } });
    expect(second.newLeadIds).toEqual(["ashby:kestrel-health-demo:2"]);
  });
});

const tempDirs: string[] = [];
afterEach(() => {
  for (const d of tempDirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe.each([
  ["an in-memory store", () => memoryStore()],
  ["the file store", () => {
    const dir = mkdtempSync(join(tmpdir(), "scout-run-"));
    tempDirs.push(dir);
    return fileStore(dir, () => new Date(T1));
  }],
] as const)("runPipelineWith: changes made while a run is working survive its save (%s)", (_label, makeStore) => {
  const funding: Signal = {
    id: "sig-q",
    kind: "funding",
    company: "Quillfern Robotics",
    headline: "Quillfern Robotics raises £4m seed",
    url: "https://news.example/2026/12/quillfern",
    sourceId: "funding",
    at: T0,
  };
  const LATER = "2026-12-07T07:05:00.000Z";
  const ONE = "ashby:kestrel-health-demo:1";
  const TWO = "ashby:kestrel-health-demo:2";

  it("keeps a stage change, a new draft, a new lead, a seen entry and a watchlist approval made mid-run", async () => {
    const h = harness({ sources: [ASHBY, FUNDING], signals: { warm_leads: false } }, { store: makeStore() });
    const items = { "kestrel-ashby": { items: [posting("1"), posting("2", "Data Engineer")] } };
    await h.run({ at: T0, fetch: { ...items, funding: { signals: [funding] } } });
    expect(h.store.loadWatchlist(h.name).find((c) => c.name === "Quillfern Robotics")?.status).toBe("pending-review");

    // While the second run is working (after it loaded leads, before it saves), a person uses the CLI
    // or MCP: applies to one lead and saves a draft on it, rejects another, approves the company, and
    // another process adds a lead.
    const realDigest = h.modules.buildDigest;
    h.modules.buildDigest = (input) => {
      const stages = h.loaded.pipeline.stages;
      const leads = h.store.loadLeads(h.name).map((l) => {
        if (l.id === ONE) {
          const moved = setStage(l, "applied", LATER, stages, "sent it");
          moved.drafts.push({ kind: "follow-up", text: "Written by hand", wordCount: 3, checks: [], createdAt: LATER });
          return moved;
        }
        return l.id === TWO ? setStage(l, "rejected", LATER, stages) : l;
      });
      const extra = { ...structuredClone(leads[0] as Lead), id: "manual:added-mid-run", url: "https://kestrelhealth.example/jobs/manual" };
      h.store.saveLeads(h.name, [...leads, extra]);
      const rejected = leads.find((l) => l.id === TWO);
      if (rejected) h.store.addSeen(h.name, [seenFromDecision(rejected, "rejected", "not for me", LATER)]);
      h.store.saveWatchlist(h.name, h.store.loadWatchlist(h.name).map((c) => (c.name === "Quillfern Robotics" ? { ...c, status: "active" } : c)));
      return realDigest(input);
    };

    await h.run({ at: T1, fetch: { "kestrel-ashby": { items: [posting("1"), posting("2", "Data Engineer"), posting("3", "Designer")] } } });

    const byId = new Map(h.leads().map((l) => [l.id, l]));
    const one = byId.get(ONE);
    expect(one?.stage).toBe("applied");
    expect(one?.stageHistory.at(-1)).toEqual({ stage: "applied", at: LATER, note: "sent it" });
    expect(one?.drafts.map((d) => d.kind)).toEqual(["application-note", "follow-up"]);
    // The run's own changes to the same lead are kept as well.
    expect(one?.lastVerifiedAt).toBe(T1);
    expect(byId.get(TWO)?.stage).toBe("rejected");
    expect(byId.has("manual:added-mid-run")).toBe(true);
    expect(byId.has("ashby:kestrel-health-demo:3")).toBe(true);
    expect(h.store.loadSeen(h.name).filter((e) => e.leadId === TWO).map((e) => e.outcome).sort()).toEqual(["rejected", "surfaced"]);
    expect(h.store.loadWatchlist(h.name).find((c) => c.name === "Quillfern Robotics")?.status).toBe("active");
  });
});
