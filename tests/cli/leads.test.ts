import { describe, expect, it } from "vitest";
import { FIXTURE_PIPELINE, NOW, fakeSetStage, harness, lead, memoryStore, tempDir } from "./helpers.ts";

function setup() {
  const h = harness();
  const store = memoryStore(tempDir(), {
    leads: [lead(), lead({ id: "lever:marlow-demo:77", company: "Marlow Analytics", title: "Operations Lead" })],
  });
  return { h, store, deps: { fileStore: () => store, setStage: fakeSetStage } };
}

const P = ["--pipeline", FIXTURE_PIPELINE];


describe("scout approve", () => {
  it("moves the lead to approved and records it as seen", async () => {
    const { h, store, deps } = setup();
    expect(await h.run(["approve", "ashby:kestrel-health-demo:4411", ...P], deps)).toBe(0);
    const updated = store.leads[0];
    expect(updated?.stage).toBe("approved");
    expect(updated?.stageHistory.at(-1)).toEqual({ stage: "approved", at: NOW.toISOString() });
    expect(store.leads[1]?.stage).toBe("found");
    expect(store.seen).toMatchObject([{ leadId: updated?.id, aliases: ["fuzzy:kestrel health|product analyst"], outcome: "approved", at: NOW.toISOString() }]);
    expect(h.stdout()).toContain("Kestrel Health: Product Analyst is now approved");
  });

  it("accepts a unique id prefix", async () => {
    const { h, store, deps } = setup();
    expect(await h.run(["approve", "lever:marlow", ...P], deps)).toBe(0);
    expect(store.leads[1]?.stage).toBe("approved");
  });

  it("exits 1 for an unknown lead and changes nothing", async () => {
    const { h, store, deps } = setup();
    expect(await h.run(["approve", "ashby:nothing:0", ...P], deps)).toBe(1);
    expect(store.leads.map((l) => l.stage)).toEqual(["found", "found"]);
    expect(store.seen).toEqual([]);
  });

  it("exits 2 without an id or without --pipeline", async () => {
    const { h, deps } = setup();
    expect(await h.run(["approve", ...P], deps)).toBe(2);
    expect(await h.run(["approve", "ashby:kestrel-health-demo:4411"], deps)).toBe(2);
    expect(h.stderr()).toContain("--pipeline");
  });

  it("exits 2 when the pipeline has no approved stage", async () => {
    const { h, store, deps } = setup();
    const noApproved = { ...deps, setStage: () => { throw new Error('stage "approved" is not in this pipeline'); } };
    expect(await h.run(["approve", "lever:marlow", ...P], noApproved)).toBe(2);
    expect(store.seen).toEqual([]);
  });
});

describe("scout reject", () => {
  it("rejects with a reason kept in history and in the seen list", async () => {
    const { h, store, deps } = setup();
    expect(await h.run(["reject", "lever:marlow", "--reason", "needs five days in the office", ...P], deps)).toBe(0);
    expect(store.leads[1]?.stage).toBe("rejected");
    expect(store.leads[1]?.stageHistory.at(-1)?.note).toBe("needs five days in the office");
    expect(store.seen[0]).toMatchObject({ outcome: "rejected", reason: "needs five days in the office" });
  });

  it("works without a reason", async () => {
    const { h, store, deps } = setup();
    expect(await h.run(["reject", "lever:marlow", ...P], deps)).toBe(0);
    expect(store.seen[0]).not.toHaveProperty("reason");
  });
});

describe("scout stage", () => {
  it("records a stage with a note", async () => {
    const { h, store, deps } = setup();
    expect(await h.run(["stage", "lever:marlow", "replied", "--note", "asked for a call", ...P], deps)).toBe(0);
    expect(store.leads[1]?.stage).toBe("replied");
    expect(store.leads[1]?.stageHistory.at(-1)?.note).toBe("asked for a call");
    expect(store.seen).toEqual([]);
  });

  it("marks an applied lead as seen", async () => {
    const { h, store, deps } = setup();
    await h.run(["stage", "lever:marlow", "applied", ...P], deps);
    expect(store.seen[0]).toMatchObject({ outcome: "applied" });
  });

  it("exits 2 for a name that is not a stage, and for a stage the pipeline does not allow", async () => {
    const { h, store, deps } = setup();
    expect(await h.run(["stage", "lever:marlow", "celebrating", ...P], deps)).toBe(2);
    expect(h.stderr()).toContain("is not a stage");
    // The fixture pipeline lists no "offer" stage.
    expect(await h.run(["stage", "lever:marlow", "offer", ...P], deps)).toBe(2);
    expect(h.stderr()).toContain("not in this pipeline");
    expect(store.leads[1]?.stage).toBe("found");
  });

  it("exits 2 when stage or id is missing", async () => {
    const { h, deps } = setup();
    expect(await h.run(["stage", "lever:marlow", ...P], deps)).toBe(2);
  });
});

describe("untrusted titles", () => {
  it("print without terminal escapes or bidi controls (terminal injection)", async () => {
    const ESC = "\u001b";
    const h = harness();
    const store = memoryStore(tempDir(), { leads: [lead({ title: `Analyst${ESC}]8;;https://phish.example${ESC}\\Apply`, company: `Kestrel\u2066\u0085Health` })] });
    expect(await h.run(["approve", "ashby:kestrel-health-demo:4411", ...P], { fileStore: () => store, setStage: fakeSetStage })).toBe(0);
    expect(h.stdout()).not.toMatch(/(?![\n])[\p{Cc}\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/u);
    expect(h.stdout()).toBe("Kestrel Health: Analyst]8;;https://phish.example\\Apply is now approved\n");
  });
});
