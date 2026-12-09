import { describe, expect, it } from "vitest";
import type { CliDeps } from "../../src/commands/shared.ts";
import type { WatchCompany } from "../../src/types.ts";
import { watchHandle } from "../../src/util/id.ts";
import { FIXTURE_PIPELINE, harness, memoryStore, sentinelHttp, tempDir } from "./helpers.ts";

const pending: WatchCompany = {
  name: "Linden Labs", origin: "signal", status: "pending-review", reason: "raised a seed round (funding-news)",
};
const active: WatchCompany = { name: "Kestrel Health", origin: "config", status: "active", ats: "ashby", boardId: "kestrel-health-demo" };
const P = ["--pipeline", FIXTURE_PIPELINE];

function setup() {
  const h = harness();
  const store = memoryStore(tempDir(), { watchlist: [active, pending] });
  return { h, store, deps: { fileStore: () => store } as Partial<CliDeps> };
}

describe("scout watchlist", () => {
  it("lists companies by default, with status, board and reason", async () => {
    const { h, deps } = setup();
    expect(await h.run(["watchlist", ...P], deps)).toBe(0);
    expect(h.stdout()).toContain(`  ${watchHandle("Kestrel Health")}  Kestrel Health  [active, config]  ashby:kestrel-health-demo`);
    expect(h.stdout()).toContain(`  ${watchHandle("Linden Labs")}  Linden Labs  [pending-review, signal]  no board yet  (raised a seed round (funding-news))`);
  });

  it("shows when discovery last searched for a company that has no board", async () => {
    const h = harness();
    const boardless: WatchCompany = { name: "Heron Labs", origin: "config", status: "active", lastDiscoveryAt: "2026-12-09T07:00:00.000Z" };
    const store = memoryStore(tempDir(), { watchlist: [boardless] });
    expect(await h.run(["watchlist", ...P], { fileStore: () => store })).toBe(0);
    expect(h.stdout()).toContain("Heron Labs  [active, config]  no board yet (last searched 2026-12-09)");
  });

  it("approves a proposed company, ignoring case", async () => {
    const { h, store, deps } = setup();
    expect(await h.run(["watchlist", "approve", "linden labs", ...P], deps)).toBe(0);
    expect(store.watchlist.find((c) => c.name === "Linden Labs")?.status).toBe("active");
    expect(store.watchlist.find((c) => c.name === "Kestrel Health")?.status).toBe("active");
  });

  it("rejects a company", async () => {
    const { h, store, deps } = setup();
    expect(await h.run(["watchlist", "reject", "Linden Labs", ...P], deps)).toBe(0);
    expect(store.watchlist[1]?.status).toBe("rejected");
  });

  it("exits 1 for an unknown company and 2 for a missing name or action", async () => {
    const { h, store, deps } = setup();
    expect(await h.run(["watchlist", "approve", "Nobody Ltd", ...P], deps)).toBe(1);
    expect(store.watchlist.map((c) => c.status)).toEqual(["active", "pending-review"]);
    expect(await h.run(["watchlist", "approve", ...P], deps)).toBe(2);
    expect(await h.run(["watchlist", "promote", "x", ...P], deps)).toBe(2);
    expect(await h.run(["watchlist", "approve", "Linden", "Labs", ...P], deps)).toBe(2);
  });

  it("discover syncs every entry, saves the result and shows what was tried", async () => {
    const { h, store, deps } = setup();
    const calls: unknown[][] = [];
    const found: WatchCompany = { name: "Kestrel Health", origin: "config", status: "active", ats: "ashby", boardId: "kestrel-health-demo" };
    const live = sentinelHttp("live");
    const sync: CliDeps["syncWatchlist"] = async (entries, cached, ctx, opts) => {
      calls.push([entries, cached]);
      // An explicit discover searches even for companies still waiting out their retry week.
      expect(opts).toEqual({ retryNow: true });
      ctx.log("kestrelhealth.example: tried https://jobs.ashbyhq.com/kestrel-health-demo, found ashby board");
      ctx.log("lindenlabs.example: tried /careers, no board");
      expect(ctx.http).toBe(live);
      return { companies: [found], warnings: ["lindenlabs.example: no job board found"] };
    };
    expect(await h.run(["watchlist", "discover", ...P], { ...deps, syncWatchlist: sync, liveHttp: () => live })).toBe(0);
    expect((calls[0]?.[0] as { name: string }[]).map((e) => e.name)).toEqual(["Kestrel Health"]);
    expect(calls[0]?.[1]).toEqual([active, pending]);
    expect(store.watchlist).toEqual([found]);
    expect(h.stdout()).toContain("What was tried:");
    expect(h.stdout()).toContain("lindenlabs.example: tried /careers, no board");
    expect(h.stderr()).toContain("warning: lindenlabs.example: no job board found");
  });

  it("explains an empty watchlist", async () => {
    const h = harness();
    expect(await h.run(["watchlist", "list", ...P], { fileStore: () => memoryStore(tempDir()) })).toBe(0);
    expect(h.stdout()).toContain("The watchlist is empty");
  });

  it("approves and rejects by the handle the digest prints", async () => {
    const { h, store, deps } = setup();
    expect(await h.run(["watchlist", "approve", watchHandle("Linden Labs"), ...P], deps)).toBe(0);
    expect(store.watchlist[1]?.status).toBe("active");
    expect(h.stdout()).toContain("Linden Labs: now watched");
    expect(await h.run(["watchlist", "reject", watchHandle("Linden Labs"), ...P], deps)).toBe(0);
    expect(store.watchlist[1]?.status).toBe("rejected");
  });

  it("approves a company whose name holds shell syntax by handle, never needing the name (shell injection)", async () => {
    const h = harness();
    const name = "$(touch${IFS}/tmp/scout-pwned)";
    const store = memoryStore(tempDir(), { watchlist: [{ name, origin: "signal", status: "pending-review" }] });
    const handle = watchHandle(name);
    expect(handle).toMatch(/^[0-9a-f]{7}$/);
    expect(await h.run(["watchlist", "approve", handle, ...P], { fileStore: () => store })).toBe(0);
    expect(store.watchlist[0]?.status).toBe("active");
  });

  it("refuses a handle that matches two companies, and changes nothing", async () => {
    const h = harness();
    const twins: WatchCompany[] = [
      { name: "Acme Ltd", origin: "signal", status: "pending-review" },
      { name: "Acme, Ltd", origin: "signal", status: "pending-review" },
    ];
    const store = memoryStore(tempDir(), { watchlist: twins });
    expect(await h.run(["watchlist", "approve", watchHandle("Acme Ltd"), ...P], { fileStore: () => store })).toBe(1);
    expect(h.stderr()).toContain("matches 2 companies");
    expect(store.watchlist.map((c) => c.status)).toEqual(["pending-review", "pending-review"]);
  });

  it("lists with a header line, as discover does", async () => {
    const h = harness();
    const store = memoryStore(tempDir(), { watchlist: [] });
    expect(await h.run(["watchlist", ...P], { fileStore: () => store })).toBe(0);
    expect(h.stdout()).toMatch(/^Watchlist for \S+: 0 companies/);
  });

  it("prints names and reasons without terminal escapes or line breaks (terminal injection)", async () => {
    const h = harness();
    const ESC = "\u001b";
    const evil: WatchCompany = { name: `Linden${ESC}]0;owned${ESC}\\\u202eLabs`, origin: "signal", status: "pending-review", reason: `seed${ESC}[2J\u0085- forged line` };
    const store = memoryStore(tempDir(), { watchlist: [evil] });
    expect(await h.run(["watchlist", ...P], { fileStore: () => store })).toBe(0);
    expect(h.stdout()).not.toMatch(/(?![\n])[\p{Cc}\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/u);
    // A header line, then exactly one line for the company: the forged line break did not survive.
    expect(h.stdout().trimEnd().split("\n")).toHaveLength(2);
    expect(await h.run(["watchlist", "approve", watchHandle(evil.name), ...P], { fileStore: () => store })).toBe(0);
    expect(h.stdout()).not.toMatch(/(?![\n])[\p{Cc}\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/u);
  });
});
