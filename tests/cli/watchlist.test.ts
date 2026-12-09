import { describe, expect, it } from "vitest";
import type { CliDeps } from "../../src/commands/shared.ts";
import type { WatchCompany } from "../../src/types.ts";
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
    expect(h.stdout()).toContain("Kestrel Health  [active, config]  ashby:kestrel-health-demo");
    expect(h.stdout()).toContain("Linden Labs  [pending-review, signal]  no board yet  (raised a seed round (funding-news))");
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
    const sync: CliDeps["syncWatchlist"] = async (entries, cached, ctx) => {
      calls.push([entries, cached]);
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
});
