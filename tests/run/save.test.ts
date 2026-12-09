import { describe, expect, it } from "vitest";
import { mergeDrafts, mergeLeadsForSave, mergeWatchlistForSave } from "../../src/run/index.ts";
import type { Draft, Lead, WatchCompany } from "../../src/types.ts";

const T0 = "2026-12-06T07:00:00.000Z";
const T1 = "2026-12-07T07:00:00.000Z";
const T2 = "2026-12-07T09:00:00.000Z";

function lead(id: string, over: Partial<Lead> = {}): Lead {
  return {
    id,
    pipeline: "jobs",
    kind: "role",
    title: "Product Analyst",
    company: "Kestrel Health",
    companyKey: "kestrel health",
    url: `https://kestrelhealth.example/jobs/${id}`,
    description: "",
    firstSeenAt: T0,
    lastSeenAt: T0,
    status: "open",
    sources: [],
    stage: "found",
    stageHistory: [{ stage: "found", at: T0 }],
    drafts: [],
    ...over,
  };
}

const draft = (kind: Draft["kind"], createdAt: string, text: string = kind): Draft => ({ kind, text, wordCount: 1, checks: [], createdAt });

describe("mergeDrafts", () => {
  it("keeps every draft once, oldest first, preferring the stored copy of one both hold", () => {
    const run = [draft("application-note", T0, "run copy"), draft("follow-up", T1)];
    const stored = [draft("application-note", T0, "stored copy"), draft("follow-up", T2)];
    expect(mergeDrafts(run, stored).map((d) => [d.kind, d.createdAt, d.text])).toEqual([
      ["application-note", T0, "stored copy"],
      ["follow-up", T1, "follow-up"],
      ["follow-up", T2, "follow-up"],
    ]);
  });

  it("treats two kinds made at the same instant as different drafts", () => {
    expect(mergeDrafts([draft("outreach", T1)], [draft("follow-up", T1)])).toHaveLength(2);
  });
});

describe("mergeLeadsForSave", () => {
  it("keeps the run's copy when nobody touched the lead, with its own changes", () => {
    const run = [lead("a", { lastVerifiedAt: T1, drafts: [draft("application-note", T1)] })];
    expect(mergeLeadsForSave(run, new Set(["a"]), [lead("a")])).toEqual(run);
  });

  it("takes the stored stage, history and drafts after a person moved the lead", () => {
    const run = [lead("a", { lastVerifiedAt: T1, status: "closed" })];
    const stored = lead("a", { stage: "applied", stageHistory: [{ stage: "found", at: T0 }, { stage: "applied", at: T2 }], drafts: [draft("follow-up", T2)] });
    const [merged] = mergeLeadsForSave(run, new Set(["a"]), [stored]);
    expect(merged).toMatchObject({ stage: "applied", stageHistory: stored.stageHistory, drafts: stored.drafts, lastVerifiedAt: T1, status: "closed" });
  });

  it("takes a stored history of the same length when its last event is newer", () => {
    const run = [lead("a", { stage: "approved", stageHistory: [{ stage: "approved", at: T0 }] })];
    const stored = lead("a", { stage: "rejected", stageHistory: [{ stage: "rejected", at: T2 }] });
    expect(mergeLeadsForSave(run, new Set(["a"]), [stored])[0]?.stage).toBe("rejected");
  });

  it("keeps leads added during the run and does not bring back one the run folded into another", () => {
    const run = [lead("a")];
    const merged = mergeLeadsForSave(run, new Set(["a", "folded"]), [lead("a"), lead("folded"), lead("added")]);
    expect(merged.map((l) => l.id)).toEqual(["a", "added"]);
  });
});

describe("mergeWatchlistForSave", () => {
  const company = (name: string, status: WatchCompany["status"], over: Partial<WatchCompany> = {}): WatchCompany => ({ name, origin: "signal", status, ...over });

  it("keeps an approval made during the run", () => {
    const loaded = [company("Quillfern Robotics", "pending-review")];
    const run = [company("Quillfern Robotics", "pending-review", { lastPolledAt: T1 })];
    const current = [company("Quillfern Robotics", "active")];
    expect(mergeWatchlistForSave(run, loaded, current)).toEqual([company("Quillfern Robotics", "active", { lastPolledAt: T1 })]);
  });

  it("keeps the run's own status when the stored one did not change", () => {
    const loaded = [company("Larch Systems", "pending-review")];
    expect(mergeWatchlistForSave([company("Larch Systems", "active")], loaded, loaded)[0]?.status).toBe("active");
  });

  it("matches a renamed entry by its keys and keeps companies added during the run, once", () => {
    const loaded = [company("larch systems", "pending-review")];
    const run = [company("Larch Systems", "pending-review"), company("Brackenly", "pending-review")];
    const current = [company("larch systems", "rejected"), company("Brackenly", "pending-review"), company("Marram Maps", "active")];
    expect(mergeWatchlistForSave(run, loaded, current).map((c) => [c.name, c.status])).toEqual([
      ["Larch Systems", "rejected"],
      ["Brackenly", "pending-review"],
      ["Marram Maps", "active"],
    ]);
  });
});
