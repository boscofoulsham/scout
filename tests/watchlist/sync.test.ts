import { describe, expect, it } from "vitest";
import type { WatchEntry } from "../../src/config/schema.ts";
import type { WatchCompany } from "../../src/types.ts";
import { syncWatchlist } from "../../src/watchlist/index.ts";
import { board, fixture, html, makeCtx } from "./helpers.ts";

const NOW_ISO = "2026-12-09T09:00:00.000Z";

describe("syncWatchlist", () => {
  it("skips discovery for config entries that name ats and board", async () => {
    const ctx = makeCtx();
    const entries: WatchEntry[] = [{ name: "Kestrel Health", domain: "kestrelhealth.example", ats: "ashby", board: "kestrel-demo" }];
    const { companies, warnings } = await syncWatchlist(entries, [], ctx);
    expect(ctx.http.calls).toHaveLength(0);
    expect(warnings).toEqual([]);
    expect(companies).toEqual([
      { name: "Kestrel Health", domain: "kestrelhealth.example", ats: "ashby", boardId: "kestrel-demo", origin: "config", status: "active" },
    ]);
  });

  it("uses a careers-page config entry with a URL without discovery", async () => {
    const ctx = makeCtx();
    const { companies } = await syncWatchlist(
      [{ name: "Kestrel Health", ats: "careers-page", careers_url: "https://kestrelhealth.example/jobs" }],
      [],
      ctx,
    );
    expect(ctx.http.calls).toHaveLength(0);
    expect(companies[0]).toMatchObject({ ats: "careers-page", careersUrl: "https://kestrelhealth.example/jobs" });
  });

  it("reuses cached boards with zero requests, matching by domain or by folded name", async () => {
    const ctx = makeCtx();
    const cached: WatchCompany[] = [
      { name: "Kestrel Health Ltd", domain: "kestrelhealth.example", ats: "lever", boardId: "kestrel-demo", origin: "config", status: "active", discoveredAt: "2026-12-01T00:00:00.000Z", lastPolledAt: "2026-12-08T06:00:00.000Z" },
      { name: "Heron Labs", ats: "ashby", boardId: "heron-demo", origin: "config", status: "active" },
    ];
    const entries: WatchEntry[] = [
      { name: "Kestrel Health", domain: "www.Kestrelhealth.example" },
      { name: "HERON labs", domain: "heronlabs.example" },
    ];
    const { companies, warnings } = await syncWatchlist(entries, cached, ctx);
    expect(ctx.http.calls).toHaveLength(0);
    expect(warnings).toEqual([]);
    expect(companies[0]).toMatchObject({
      name: "Kestrel Health",
      ats: "lever",
      boardId: "kestrel-demo",
      discoveredAt: "2026-12-01T00:00:00.000Z",
      lastPolledAt: "2026-12-08T06:00:00.000Z",
    });
    expect(companies[1]).toMatchObject({ name: "HERON labs", domain: "heronlabs.example", ats: "ashby", boardId: "heron-demo" });
  });

  it("discovers missing boards and stamps discoveredAt from ctx.now", async () => {
    const ctx = makeCtx({ ...html("https://kestrelhealth.example/careers", fixture("careers-lever-link.html")), ...board("lever", "kestrel-demo") });
    const { companies, warnings } = await syncWatchlist([{ name: "Kestrel Health", domain: "kestrelhealth.example" }], [], ctx);
    expect(warnings).toEqual([]);
    expect(companies[0]).toMatchObject({ ats: "lever", boardId: "kestrel-demo", origin: "config", status: "active", discoveredAt: NOW_ISO });
    expect(ctx.logs.join("\n")).toContain("lever:kestrel-demo");
  });

  it("records careers-page discoveries with their URL and no board id", async () => {
    const ctx = makeCtx(html("https://kestrelhealth.example/careers", fixture("careers-jsonld.html")));
    const { companies } = await syncWatchlist([{ name: "Kestrel Health", domain: "kestrelhealth.example" }], [], ctx);
    expect(companies[0]).toMatchObject({ ats: "careers-page", careersUrl: "https://kestrelhealth.example/careers" });
    expect(companies[0]?.boardId).toBeUndefined();
  });

  it("warns on failure, keeps the company active without a board, and retries next run", async () => {
    const ctx = makeCtx();
    const entries: WatchEntry[] = [{ name: "Kestrel Health", domain: "kestrelhealth.example" }];
    const first = await syncWatchlist(entries, [], ctx);
    expect(first.warnings).toEqual(["Kestrel Health: no board found; tried 20 URLs"]);
    expect(first.companies).toEqual([{ name: "Kestrel Health", domain: "kestrelhealth.example", origin: "config", status: "active" }]);

    const second = makeCtx(board("lever", "kestrelhealth"));
    const again = await syncWatchlist(entries, first.companies, second);
    expect(second.http.calls.length).toBeGreaterThan(0);
    expect(again.companies[0]).toMatchObject({ ats: "lever", boardId: "kestrelhealth" });
    expect(again.warnings).toEqual([]);
  });

  it("preserves signal-origin cached entries with their status and makes no requests for them", async () => {
    const ctx = makeCtx();
    const pending: WatchCompany = { name: "Heron Labs", domain: "heronlabs.example", origin: "signal", status: "pending-review", reason: "raised", discoveredAt: "2026-12-08T00:00:00.000Z" };
    const rejected: WatchCompany = { name: "Osprey", origin: "signal", status: "rejected" };
    const { companies, warnings } = await syncWatchlist([], [pending, rejected], ctx);
    expect(ctx.http.calls).toHaveLength(0);
    expect(warnings).toEqual([]);
    expect(companies).toEqual([pending, rejected]);
  });

  it("discovers a board for an approved signal entry that has none", async () => {
    const ctx = makeCtx(board("ashby", "heronlabs"));
    const approved: WatchCompany = { name: "Heron Labs", domain: "heronlabs.example", origin: "signal", status: "active", reason: "raised" };
    const { companies } = await syncWatchlist([], [approved], ctx);
    expect(companies[0]).toMatchObject({ origin: "signal", status: "active", reason: "raised", ats: "ashby", boardId: "heronlabs" });
  });

  it("lets a config entry take over a signal-origin entry for the same company", async () => {
    const ctx = makeCtx();
    const cached: WatchCompany[] = [{ name: "Heron Labs", domain: "heronlabs.example", ats: "ashby", boardId: "heron-demo", origin: "signal", status: "pending-review" }];
    const { companies } = await syncWatchlist([{ name: "Heron Labs", domain: "heronlabs.example" }], cached, ctx);
    expect(companies).toHaveLength(1);
    expect(companies[0]).toMatchObject({ origin: "config", status: "active", boardId: "heron-demo" });
  });

  it("drops config-origin cache entries that left the YAML, and duplicate YAML entries", async () => {
    const ctx = makeCtx();
    const cached: WatchCompany[] = [{ name: "Gone Ltd", ats: "lever", boardId: "gone-demo", origin: "config", status: "active" }];
    const entries: WatchEntry[] = [
      { name: "Kestrel Health", ats: "ashby", board: "kestrel-demo" },
      { name: "kestrel health ltd", ats: "ashby", board: "kestrel-demo" },
    ];
    const { companies } = await syncWatchlist(entries, cached, ctx);
    expect(companies.map((c) => c.name)).toEqual(["Kestrel Health"]);
  });
});
