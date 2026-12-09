// End to end: the real default modules, a real file store and recorded HTTP responses, exactly as
// `scout run <example> --replay --now 2026-12-09T07:00:00Z` runs them. The counts are the ones the
// README's quick start shows.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadPipeline } from "../../src/config/load.ts";
import { replayHttp } from "../../src/http/index.ts";
import { fileStore } from "../../src/memory/index.ts";
import { runPipeline } from "../../src/run/index.ts";
import type { RunSummary } from "../../src/types.ts";
import { shortId } from "../../src/util/id.ts";

const ROOT = new URL("../../", import.meta.url).pathname;
const MORNING = "2026-12-09T07:00:00Z";
const AFTERNOON = "2026-12-09T15:00:00Z";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function stateDir(): string {
  const d = mkdtempSync(join(tmpdir(), "scout-e2e-"));
  dirs.push(d);
  return d;
}

/** One replayed run of an example pipeline at a fixed instant, against the given state folder. */
async function replay(example: string, at: string, state: string): Promise<{ summary: RunSummary; log: string[] }> {
  const loaded = loadPipeline(join(ROOT, "examples", example, "pipeline.yml"));
  const now = () => new Date(at);
  const log: string[] = [];
  const ctx = { now, http: replayHttp(join(ROOT, "examples", example, "fixtures")), log: (line: string) => void log.push(line) };
  const summary = await runPipeline(loaded, { ctx, store: fileStore(state, now), model: null });
  return { summary, log };
}

describe("replaying the jobs example", () => {
  it("produces the summary the README shows, a digest with the first handle, and nothing new later that day", async () => {
    const state = stateDir();
    const { summary } = await replay("jobs", MORNING, state);

    expect(summary.run.status).toBe("completed");
    expect(summary.warnings).toEqual([]);
    expect(summary.newLeadIds).toHaveLength(35);
    expect(summary.closedLeadIds).toEqual([]);
    expect(summary.digest.counts).toMatchObject({ fetched: 42, new: 35, merged: 7, duplicatesSkipped: 0, fit: 9, stretch: 7, nearMiss: 9, reject: 10, closed: 0 });

    const first = summary.digest.newFits[0];
    expect(first).toBeDefined();
    expect(summary.digestPath).toBe(join(state, "jobs", "digests", "2026-12-09.md"));
    const markdown = readFileSync(summary.digestPath ?? "", "utf8");
    expect(markdown).toContain(shortId(first?.leadId ?? ""));

    const again = await replay("jobs", AFTERNOON, state);
    expect(again.summary.run.status).toBe("completed");
    expect(again.summary.run.since).toBe(new Date(MORNING).toISOString());
    expect(again.summary.newLeadIds).toEqual([]);
    expect(again.summary.digest.counts.new).toBe(0);
    expect(again.summary.warnings).toEqual([]);
  });
});

describe.each(["sales-prospects", "fundraising", "partnerships"])("replaying the %s example", (example) => {
  it("completes with new leads and no warnings", async () => {
    const { summary } = await replay(example, MORNING, stateDir());
    expect(summary.run.status).toBe("completed");
    expect(summary.warnings).toEqual([]);
    expect(summary.digest.counts.warnings).toBe(0);
    expect(summary.newLeadIds.length).toBeGreaterThan(0);
  });
});
