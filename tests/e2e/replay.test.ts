// End to end: the real default modules, a real file store and recorded HTTP responses, exactly as
// `scout run <example> --replay --now 2026-12-09T07:00:00Z` runs them. The counts are the ones the
// README's quick start shows.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadPipeline } from "../../src/config/load.ts";
import { replayHttp } from "../../src/http/index.ts";
import { fileStore } from "../../src/memory/index.ts";
import { seenFromDecision, setStage } from "../../src/pipeline/index.ts";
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
    expect(summary.digest.counts).toMatchObject({ fetched: 42, new: 35, merged: 7, known: 0, duplicatesSkipped: 0, fit: 9, stretch: 7, nearMiss: 9, reject: 10, closed: 0 });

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
    // The afternoon's items are all leads the morning made: every one is accounted for as known.
    expect(again.summary.digest.counts).toMatchObject({ fetched: 27, new: 0, merged: 0, known: 27, duplicatesSkipped: 0, skipped: 0 });
    expect(again.summary.warnings).toEqual([]);
  });

  it("surfaces a lead again when its line is deleted from seen.md, but never one the human approved or rejected", async () => {
    const state = stateDir();
    const { summary } = await replay("jobs", MORNING, state);
    const [kept, approved, rejected] = summary.digest.newFits.map((i) => i.leadId);
    expect(kept && approved && rejected).toBeTruthy();

    // What `scout approve` and `scout reject` do: move the stage and add a seen line.
    const store = fileStore(state, () => new Date(MORNING));
    const at = new Date(MORNING).toISOString();
    const stages = loadPipeline(join(ROOT, "examples", "jobs", "pipeline.yml")).pipeline.stages;
    const decided = store.loadLeads("jobs").map((l) =>
      l.id === approved ? setStage(l, "approved", at, stages) : l.id === rejected ? setStage(l, "rejected", at, stages) : l,
    );
    store.saveLeads("jobs", decided);
    for (const [id, outcome] of [[approved, "approved"], [rejected, "rejected"]] as const) {
      const lead = decided.find((l) => l.id === id);
      if (lead) store.addSeen("jobs", [seenFromDecision(lead, outcome, undefined, at)]);
    }

    // A person deletes every seen.md line for the three leads.
    const seenPath = join(state, "jobs", "seen.md");
    const ids = [kept, approved, rejected].map((id) => `(${id})`);
    const before = readFileSync(seenPath, "utf8").split("\n");
    const after = before.filter((line) => !ids.some((id) => line.includes(id)));
    expect(before.length - after.length).toBe(5);
    writeFileSync(seenPath, after.join("\n"));

    const again = await replay("jobs", AFTERNOON, state);
    expect(again.summary.newLeadIds).toEqual([kept]);
    expect(again.summary.digest.newFits.map((i) => i.leadId)).toEqual([kept]);
    expect(again.summary.digest.counts).toMatchObject({ new: 0, resurfaced: 1, fit: 1 });
    expect(readFileSync(seenPath, "utf8")).toContain(`(${kept}) <!-- by:scout at:2026-12-09 -->`);
    const markdown = readFileSync(again.summary.digestPath ?? "", "utf8");
    expect(markdown).toContain(shortId(kept ?? ""));

    // Back on the seen list, it stays quiet.
    const third = await replay("jobs", "2026-12-10T07:00:00Z", state);
    expect(third.summary.newLeadIds).toEqual([]);
  });

  it("honours a line a person writes in seen.md by hand, with no id, before the first run", async () => {
    // Without the line, the lead surfaces.
    const plain = await replay("jobs", MORNING, stateDir());
    const target = plain.summary.digest.newFits[0];
    expect(target).toBeDefined();
    const { leadId, title, company } = target ?? { leadId: "", title: "", company: "" };
    expect(plain.summary.newLeadIds).toContain(leadId);

    // The same run, with the line a person would type: outcome, title and company, nothing else.
    const state = stateDir();
    mkdirSync(join(state, "jobs"), { recursive: true });
    writeFileSync(join(state, "jobs", "seen.md"), `- [stated] rejected: ${title} at ${company}\n`);
    const { summary } = await replay("jobs", MORNING, state);
    expect(summary.newLeadIds).not.toContain(leadId);
    expect(summary.newLeadIds).toHaveLength(plain.summary.newLeadIds.length - 1);
    expect(summary.digest.counts).toMatchObject({ new: (plain.summary.digest.counts.new ?? 0) - 1, duplicatesSkipped: 1 });

    // It stays quiet on later runs too: the hand-written line keeps matching the stored lead.
    const later = await replay("jobs", "2026-12-10T07:00:00Z", state);
    expect(later.summary.newLeadIds).not.toContain(leadId);
  });
});

describe("replaying the sales-prospects example", () => {
  it("drafts outreach for every warm company and counts them only as warm", async () => {
    const { summary } = await replay("sales-prospects", MORNING, stateDir());
    expect(summary.digest.warmNoRole.length).toBeGreaterThan(0);
    for (const item of summary.digest.warmNoRole) {
      expect(item.draft).toMatch(/^Hi /);
      expect(item.title).toBe(item.company);
    }
    const c = summary.digest.counts;
    expect(c.warmNoRole).toBe(summary.digest.warmNoRole.length);
    // Every surfaced lead is a role in one class or a warm company, and every item is accounted for.
    expect((c.fit ?? 0) + (c.stretch ?? 0) + (c.nearMiss ?? 0) + (c.reject ?? 0) + (c.warmNoRole ?? 0)).toBe(summary.newLeadIds.length);
    expect((c.new ?? 0) + (c.merged ?? 0) + (c.known ?? 0) + (c.duplicatesSkipped ?? 0) + (c.skipped ?? 0)).toBe(c.fetched);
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
