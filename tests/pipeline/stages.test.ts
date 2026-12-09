import { describe, expect, it } from "vitest";
import { dueFollowUps, findLead, matchLeads, seenForStage, seenFromDecision, setStage } from "../../src/pipeline/index.ts";
import type { Draft, Lead, Stage } from "../../src/types.ts";
import { STAGES } from "../../src/types.ts";
import { makeLead } from "../fixtures/pipeline/lead.ts";

const rules = { after_days: 7, stages: ["applied", "replied"] as Stage[], max_nudges: 2 };
const NOW = new Date("2026-12-20T12:00:00.000Z");

function applied(at: string, over: Partial<Lead> = {}): Lead {
  return makeLead({ stage: "applied", stageHistory: [{ stage: "found", at: "2026-12-01T09:00:00.000Z" }, { stage: "applied", at }], ...over });
}

function nudge(createdAt: string): Draft {
  return { kind: "follow-up", text: "Just checking in.", wordCount: 3, checks: [], createdAt };
}

describe("setStage", () => {
  it("appends a stage event with a note and leaves the input untouched", () => {
    const lead = makeLead();
    const next = setStage(lead, "applied", "2026-12-05T09:00:00.000Z", STAGES, "sent via site");
    expect(next.stage).toBe("applied");
    expect(next.stageHistory.at(-1)).toEqual({ stage: "applied", at: "2026-12-05T09:00:00.000Z", note: "sent via site" });
    expect(lead.stage).toBe("found");
    expect(lead.stageHistory).toHaveLength(1);
  });

  it("omits the note key when there is no note", () => {
    expect(setStage(makeLead(), "approved", "2026-12-05T09:00:00.000Z", STAGES).stageHistory.at(-1)).toEqual({
      stage: "approved",
      at: "2026-12-05T09:00:00.000Z",
    });
  });

  it("throws for a stage the pipeline does not use", () => {
    expect(() => setStage(makeLead(), "offer", "2026-12-05T09:00:00.000Z", ["found", "applied"])).toThrow(/Stage "offer" is not used/);
  });

  it("is a no-op copy when the stage is unchanged", () => {
    const lead = applied("2026-12-05T09:00:00.000Z");
    const next = setStage(lead, "applied", "2026-12-18T09:00:00.000Z", STAGES, "again");
    expect(next).toEqual(lead);
    expect(next).not.toBe(lead);
    next.stageHistory.push({ stage: "found", at: "x" });
    expect(lead.stageHistory).toHaveLength(2);
  });

  it("rejects an invalid timestamp", () => {
    expect(() => setStage(makeLead(), "applied", "yesterday", STAGES)).toThrow(/valid timestamp/);
  });
});

describe("dueFollowUps", () => {
  it("is not due one second before after_days and is due exactly at the boundary", () => {
    const lead = applied("2026-12-13T12:00:00.000Z");
    expect(dueFollowUps([lead], rules, new Date("2026-12-20T11:59:59.000Z"))).toEqual([]);
    const due = dueFollowUps([lead], rules, new Date("2026-12-20T12:00:00.000Z"));
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ quietDays: 7, nudge: 1 });
  });

  it("counts whole days only", () => {
    const [d] = dueFollowUps([applied("2026-12-10T12:00:00.000Z")], rules, new Date("2026-12-20T00:00:00.000Z"));
    expect(d?.quietDays).toBe(9);
  });

  it("restarts the clock from the latest follow-up draft and numbers the next nudge", () => {
    const lead = applied("2026-12-01T12:00:00.000Z", { drafts: [nudge("2026-12-10T12:00:00.000Z")] });
    expect(dueFollowUps([lead], rules, new Date("2026-12-16T12:00:00.000Z"))).toEqual([]);
    const due = dueFollowUps([lead], rules, new Date("2026-12-17T12:00:00.000Z"));
    expect(due[0]).toMatchObject({ quietDays: 7, nudge: 2 });
  });

  it("stops at max_nudges", () => {
    const lead = applied("2026-12-01T12:00:00.000Z", { drafts: [nudge("2026-12-05T12:00:00.000Z"), nudge("2026-12-10T12:00:00.000Z")] });
    expect(dueFollowUps([lead], rules, NOW)).toEqual([]);
    expect(dueFollowUps([lead], { ...rules, max_nudges: 3 }, NOW)[0]?.nudge).toBe(3);
    expect(dueFollowUps([applied("2026-12-01T12:00:00.000Z")], { ...rules, max_nudges: 0 }, NOW)).toEqual([]);
  });

  it("ignores nudges made before the latest stage change and non-follow-up drafts", () => {
    const outreach: Draft = { ...nudge("2026-12-12T12:00:00.000Z"), kind: "outreach" };
    const lead = makeLead({
      stage: "replied",
      stageHistory: [
        { stage: "applied", at: "2026-12-01T12:00:00.000Z" },
        { stage: "replied", at: "2026-12-10T12:00:00.000Z" },
      ],
      drafts: [nudge("2026-12-02T12:00:00.000Z"), nudge("2026-12-03T12:00:00.000Z"), outreach],
    });
    const due = dueFollowUps([lead], rules, NOW);
    expect(due[0]).toMatchObject({ nudge: 1, quietDays: 10 });
  });

  it("excludes closed postings, other stages, and leads that are not in a follow-up stage", () => {
    const old = "2026-11-01T12:00:00.000Z";
    const leads = [
      applied(old, { id: "a", status: "closed" }),
      applied(old, { id: "b", stage: "interview", stageHistory: [{ stage: "interview", at: old }] }),
      applied(old, { id: "c", status: "unknown" }),
    ];
    expect(dueFollowUps(leads, rules, NOW).map((d) => d.lead.id)).toEqual(["c"]);
  });

  it("falls back to firstSeenAt when the history has no event for the stage", () => {
    const lead = makeLead({ stage: "applied", stageHistory: [], firstSeenAt: "2026-12-01T00:00:00.000Z" });
    expect(dueFollowUps([lead], rules, NOW)[0]?.quietDays).toBe(19);
  });

  it("sorts by quiet days, longest first", () => {
    const leads = [applied("2026-12-10T12:00:00.000Z", { id: "x" }), applied("2026-11-20T12:00:00.000Z", { id: "y" })];
    expect(dueFollowUps(leads, rules, NOW).map((d) => d.lead.id)).toEqual(["y", "x"]);
  });
});

describe("findLead", () => {
  const leads = [
    makeLead({ id: "ashby:kestrel-health-demo:4411", title: "Product Analyst", company: "Kestrel Health" }),
    makeLead({ id: "ashby:kestrel-health-demo:4412", title: "Data Analyst", company: "Kestrel Health" }),
    makeLead({ id: "lever:fernhollow-demo:aaaa", title: "Data Engineer", company: "Fernhollow" }),
  ];

  it("matches an exact id", () => {
    expect(findLead(leads, "lever:fernhollow-demo:aaaa").company).toBe("Fernhollow");
  });

  it("matches a unique prefix of at least 6 characters", () => {
    expect(findLead(leads, "ashby:kestrel-health-demo:4412").title).toBe("Data Analyst");
    expect(findLead(leads, "lever:").company).toBe("Fernhollow");
  });

  it("matches a unique case-insensitive substring of title and company", () => {
    expect(findLead(leads, "product analyst").id).toBe("ashby:kestrel-health-demo:4411");
    expect(findLead(leads, "ENGINEER fern").company).toBe("Fernhollow");
  });

  it("explains an ambiguous prefix and lists at most 5 candidates", () => {
    expect(() => findLead(leads, "ashby:")).toThrow(/matches 2 leads: ashby:kestrel-health-demo:4411 \(Product Analyst at Kestrel Health\); ashby:kestrel-health-demo:4412/);
    const many = Array.from({ length: 8 }, (_, i) => makeLead({ id: `url:abcdef${i}` }));
    expect(() => findLead(many, "url:abcdef")).toThrow(/matches 8 leads: (.+;){4}[^;]+, and 3 more/);
  });

  it("explains an ambiguous substring", () => {
    expect(() => findLead(leads, "analyst")).toThrow(/"analyst" matches 2 leads/);
  });

  it("throws when nothing matches or the query is empty", () => {
    expect(() => findLead(leads, "zzzzzz")).toThrow(/No lead matches/);
    expect(() => findLead(leads, "  ")).toThrow(/Give a lead id/);
    expect(() => findLead([], "anything")).toThrow(/No lead matches/);
  });

  it("does not treat a short query as a prefix", () => {
    expect(() => findLead(leads, "ash")).toThrow(/No lead matches/);
  });
});

describe("seenFromDecision", () => {
  it("builds an entry with a fuzzy alias and the reason", () => {
    expect(seenFromDecision(makeLead(), "rejected", "too junior", "2026-12-09T10:00:00.000Z")).toMatchObject({
      leadId: "ashby:kestrel-health-demo:4411",
      aliases: ["fuzzy:kestrel health|product analyst"],
      outcome: "rejected",
      reason: "too junior",
      at: "2026-12-09T10:00:00.000Z",
    });
  });

  it("leaves the reason out when there is none", () => {
    expect("reason" in seenFromDecision(makeLead(), "applied", undefined, "2026-12-09T10:00:00.000Z")).toBe(false);
  });
});

describe("matchLeads", () => {
  const a = makeLead({ id: "ashby:kestrel-health-demo:4411" });
  const b = makeLead({ id: "ashby:kestrel-health-demo:44110", title: "Data Engineer" });

  it("returns the closest tier that matches, with every lead in it", () => {
    expect(matchLeads([a, b], "ashby:kestrel-health-demo:4411")).toEqual({ tier: "id", leads: [a] });
    expect(matchLeads([a, b], "ashby:kestrel")).toEqual({ tier: "prefix", leads: [a, b] });
    expect(matchLeads([a, b], "data engineer")).toEqual({ tier: "text", leads: [b] });
  });

  it("returns null for nothing and for a blank query", () => {
    expect(matchLeads([a], "nothing like it")).toBeNull();
    expect(matchLeads([a], "  ")).toBeNull();
  });
});

describe("seenForStage", () => {
  const AT = "2026-12-09T10:00:00.000Z";

  it("records approved, applied and rejected, keeping the note as a reason only for a rejection", () => {
    expect(seenForStage(makeLead(), "approved", "keen", AT)).toEqual(seenFromDecision(makeLead(), "approved", undefined, AT));
    expect(seenForStage(makeLead(), "applied", "sent", AT)).toEqual(seenFromDecision(makeLead(), "applied", undefined, AT));
    expect(seenForStage(makeLead(), "rejected", "too junior", AT)).toEqual(seenFromDecision(makeLead(), "rejected", "too junior", AT));
  });

  it("records nothing for stages that are not decisions", () => {
    for (const stage of ["found", "replied", "interview", "offer", "withdrawn"] as const) expect(seenForStage(makeLead(), stage, undefined, AT)).toBeUndefined();
  });
});
