import { describe, expect, it } from "vitest";
import type { CliDeps } from "../../src/commands/shared.ts";
import type { Draft } from "../../src/types.ts";
import { FIXTURE_PIPELINE, NOW, harness, lead, memoryStore, tempDir } from "./helpers.ts";

const draftFor = (text: string, passed = true): Draft => ({
  kind: "follow-up", text, wordCount: text.split(" ").length, createdAt: NOW.toISOString(),
  checks: [{ id: "max-words", passed, detail: "" }],
});

function setup(due: ReturnType<CliDeps["dueFollowUps"]>) {
  const h = harness();
  const applied = lead({ stage: "applied" });
  const store = memoryStore(tempDir(), { leads: [applied, lead({ id: "other:1" })] });
  const seenArgs: unknown[][] = [];
  const deps: Partial<CliDeps> = {
    fileStore: () => store,
    dueFollowUps: (...args) => {
      seenArgs.push(args);
      return due.map((d) => ({ ...d, lead: applied }));
    },
    followUpDraft: (l, quiet, nudge) => draftFor(`Hi, checking in on ${l.title} after ${quiet} days (nudge ${nudge}).`),
  };
  return { h, store, deps, seenArgs, applied };
}

describe("scout followups", () => {
  it("lists due follow-ups with drafts and saves each draft on its lead", async () => {
    const { h, store, deps, seenArgs } = setup([{ lead: lead(), quietDays: 9, nudge: 1 }]);
    expect(await h.run(["followups", "--pipeline", FIXTURE_PIPELINE], deps)).toBe(0);
    expect(h.stdout()).toContain("1 follow-up due:");
    expect(h.stdout()).toContain("Kestrel Health: Product Analyst");
    expect(h.stdout()).toContain("quiet 9 days, nudge 1 of 2");
    expect(h.stdout()).toContain("| Hi, checking in on Product Analyst after 9 days (nudge 1).");
    expect(store.leads[0]?.drafts).toHaveLength(1);
    expect(store.leads[0]?.drafts[0]?.kind).toBe("follow-up");
    expect(store.leads[1]?.drafts).toHaveLength(0);
    expect(seenArgs[0]?.[2]).toEqual(NOW);
    expect(h.stdout()).toContain("Nothing was sent.");
  });

  it("does not save with --dry-run", async () => {
    const { h, store, deps } = setup([{ lead: lead(), quietDays: 9, nudge: 1 }]);
    expect(await h.run(["followups", "--pipeline", FIXTURE_PIPELINE, "--dry-run"], deps)).toBe(0);
    expect(store.leads[0]?.drafts).toHaveLength(0);
  });

  it("says so when nothing is due", async () => {
    const { h, store, deps } = setup([]);
    expect(await h.run(["followups", "--pipeline", FIXTURE_PIPELINE], deps)).toBe(0);
    expect(h.stdout()).toContain("No follow-ups are due.");
    expect(store.leads.every((l) => l.drafts.length === 0)).toBe(true);
  });

  it("flags drafts whose copy checks failed", async () => {
    const { h, deps } = setup([{ lead: lead(), quietDays: 9, nudge: 1 }]);
    const failing = { ...deps, followUpDraft: () => draftFor("Hello", false) };
    await h.run(["followups", "--pipeline", FIXTURE_PIPELINE], failing);
    expect(h.stdout()).toContain("copy checks failed: max-words");
  });

  it("needs --pipeline", async () => {
    const { h, deps } = setup([]);
    expect(await h.run(["followups"], deps)).toBe(2);
  });

  it("prints titles, companies and drafts without terminal escapes (terminal injection)", async () => {
    const ESC = "\u001b";
    const { h, deps, applied } = setup([{ lead: lead(), quietDays: 9, nudge: 1 }]);
    const evil = { ...applied, title: `Analyst${ESC}]0;owned${ESC}\\`, company: `Kestrel\u202e${ESC}[2J`, id: "ashby:x\u00851" };
    const hostile: Partial<CliDeps> = {
      ...deps,
      dueFollowUps: () => [{ lead: evil, quietDays: 9, nudge: 1 }],
      followUpDraft: () => draftFor(`Hi${ESC}[31m\u2028- second line`),
    };
    expect(await h.run(["followups", "--pipeline", FIXTURE_PIPELINE, "--dry-run"], hostile)).toBe(0);
    expect(h.stdout()).not.toMatch(/(?![\n])[\p{Cc}\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/u);
    expect(h.stdout()).toContain("Kestrel[2J: Analyst]0;owned\\ (ashby:x 1)");
    expect(h.stdout()).toContain("  | Hi[31m\n  | - second line");
  });
});
