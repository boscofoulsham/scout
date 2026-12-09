import { describe, expect, it } from "vitest";
import type { WatchEntry } from "../../src/config/schema.ts";
import { syncWatchlist } from "../../src/watchlist/index.ts";
import type { HttpClient, RunContext, WatchCompany } from "../../src/types.ts";
import { board, fixture, html, makeCtx } from "./helpers.ts";

/** A client that throws for every URL the reason function names, and answers 404 for the rest. */
function failingHttp(reason: (url: string) => string | null): HttpClient & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async request(req) {
      calls.push(req.url);
      const why = reason(req.url);
      if (why) throw new Error(why);
      return { status: 404, headers: {}, body: "", url: req.url };
    },
  };
}

function withNow<T extends RunContext>(ctx: T, iso: string): T {
  return { ...ctx, now: () => new Date(iso) };
}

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

  it("warns on failure, keeps the company active without a board, and waits a week before searching again", async () => {
    const ctx = makeCtx();
    const entries: WatchEntry[] = [{ name: "Kestrel Health", domain: "kestrelhealth.example" }];
    const first = await syncWatchlist(entries, [], ctx);
    expect(first.warnings).toEqual(["Kestrel Health: no board found; tried 20 URLs; will retry after 2026-12-16"]);
    expect(first.companies).toEqual([
      { name: "Kestrel Health", domain: "kestrelhealth.example", origin: "config", status: "active", lastDiscoveryAt: NOW_ISO },
    ]);

    // Six days later: no requests, and the warning says when the next search is.
    const soon = withNow(makeCtx(board("lever", "kestrelhealth")), "2026-12-15T09:00:00.000Z");
    const waiting = await syncWatchlist(entries, first.companies, soon);
    expect(soon.http.calls).toHaveLength(0);
    expect(waiting.warnings).toEqual(["Kestrel Health: no board found on 2026-12-09; will retry after 2026-12-16"]);
    expect(waiting.companies).toEqual(first.companies);

    // Seven days later the search runs again, and a board found clears the back-off.
    const later = withNow(makeCtx(board("lever", "kestrelhealth")), "2026-12-16T09:00:00.000Z");
    const again = await syncWatchlist(entries, waiting.companies, later);
    expect(later.http.calls.length).toBeGreaterThan(0);
    expect(again.warnings).toEqual([]);
    expect(again.companies[0]).toMatchObject({ ats: "lever", boardId: "kestrelhealth", discoveredAt: "2026-12-16T09:00:00.000Z" });
    expect(again.companies[0]?.lastDiscoveryAt).toBeUndefined();
  });

  it("searches during the wait when asked to retry now", async () => {
    const cached: WatchCompany[] = [{ name: "Kestrel Health", domain: "kestrelhealth.example", origin: "config", status: "active", lastDiscoveryAt: NOW_ISO }];
    const ctx = makeCtx(board("lever", "kestrelhealth"));
    const { companies } = await syncWatchlist([{ name: "Kestrel Health", domain: "kestrelhealth.example" }], cached, ctx, { retryNow: true });
    expect(companies[0]).toMatchObject({ ats: "lever", boardId: "kestrelhealth" });
  });

  it("searches again at once when the YAML gives a new careers URL or domain", async () => {
    const cached: WatchCompany[] = [{ name: "Kestrel Health", domain: "kestrelhealth.example", origin: "config", status: "active", lastDiscoveryAt: NOW_ISO }];
    const ctx = makeCtx({ ...html("https://kestrelhealth.example/work-with-us", fixture("careers-lever-link.html")), ...board("lever", "kestrel-demo") });
    const { companies, warnings } = await syncWatchlist(
      [{ name: "Kestrel Health", domain: "kestrelhealth.example", careers_url: "https://kestrelhealth.example/work-with-us" }],
      cached,
      ctx,
    );
    expect(warnings).toEqual([]);
    expect(companies[0]).toMatchObject({ ats: "lever", boardId: "kestrel-demo" });

    const moved = makeCtx();
    await syncWatchlist([{ name: "Kestrel Health", domain: "kestrel.example" }], cached, moved);
    expect(moved.http.calls.length).toBeGreaterThan(0);
  });

  it("says it could not reach the network rather than that no board exists, and does not back off", async () => {
    const ctx = { ...makeCtx(), http: failingHttp(() => "getaddrinfo ENOTFOUND") };
    const entries: WatchEntry[] = [{ name: "Kestrel Health", domain: "kestrelhealth.example" }];
    const { companies, warnings } = await syncWatchlist(entries, [], ctx);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/^Kestrel Health: could not reach kestrelhealth\.example or \d+ other hosts \(getaddrinfo ENOTFOUND\); will try to find its board again next run$/);
    expect(companies[0]?.lastDiscoveryAt).toBeUndefined();
  });

  it("names the hosts that did not answer when others did, and still backs off", async () => {
    const down = failingHttp((url) => (new URL(url).hostname.endsWith("kestrelhealth.example") ? "connect ECONNREFUSED" : null));
    const ctx = { ...makeCtx(), http: down };
    const { companies, warnings } = await syncWatchlist([{ name: "Kestrel Health", domain: "kestrelhealth.example" }], [], ctx);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/^Kestrel Health: no board found; tried 20 URLs, 5 with no answer: could not reach kestrelhealth\.example or 2 other hosts \(connect ECONNREFUSED\); will retry after 2026-12-16$/);
    expect(companies[0]?.lastDiscoveryAt).toBe(NOW_ISO);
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
