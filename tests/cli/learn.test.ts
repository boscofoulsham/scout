import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CliDeps } from "../../src/commands/shared.ts";
import type { InsightsReport, TuneProposal } from "../../src/learn/index.ts";
import { FIXTURE_PIPELINE, harness, lead, memoryStore, tempDir } from "./helpers.ts";

function pipelineCopy(): string {
  const file = join(tempDir(), "jobs.yml");
  writeFileSync(file, readFileSync(FIXTURE_PIPELINE, "utf8"));
  return file;
}

describe("scout insights", () => {
  it("renders the report for the pipeline's leads", async () => {
    const h = harness();
    const leads = [lead()];
    const seen: unknown[][] = [];
    const deps: Partial<CliDeps> = {
      fileStore: () => memoryStore(tempDir(), { leads }),
      insights: (...args) => {
        seen.push(args);
        return { pipeline: "jobs", totalActedOn: 1, rows: [], warnings: [] } satisfies InsightsReport;
      },
      renderInsights: (r) => `acted on ${r.totalActedOn}\n`,
    };
    expect(await h.run(["insights", "--pipeline", FIXTURE_PIPELINE], deps)).toBe(0);
    expect(seen[0]).toEqual([leads, "jobs"]);
    expect(h.stdout()).toBe("acted on 1\n");
  });

  it("needs --pipeline", async () => {
    expect(await harness().run(["insights"])).toBe(2);
  });
});

describe("scout tune", () => {
  function proposal(file: string): TuneProposal {
    // A real change to a threshold line, so applying it is visible in the file.
    return {
      changes: [{ kind: "raise-threshold", detail: "raise near_miss to 35", evidence: "4 of 5 near-misses were rejected" }],
      diff: [
        `--- ${file}`, `+++ ${file}`, "@@ -1,3 +1,3 @@", " version: 1", " name: jobs", "-kind: role", "+kind: role # tuned", "",
      ].join("\n"),
    };
  }

  function setup(make: (file: string) => TuneProposal) {
    const h = harness();
    const file = pipelineCopy();
    const calls: unknown[][] = [];
    const deps: Partial<CliDeps> = {
      fileStore: () => memoryStore(tempDir(), { leads: [lead()] }),
      tune: (...args) => {
        calls.push(args);
        return make(file);
      },
    };
    return { h, file, deps, calls };
  }

  it("prints reasons and the diff, and writes nothing without --write", async () => {
    const { h, file, deps, calls } = setup(proposal);
    const before = readFileSync(file, "utf8");
    expect(await h.run(["tune", "--pipeline", file], deps)).toBe(0);
    expect(h.stdout()).toContain("raise-threshold: raise near_miss to 35");
    expect(h.stdout()).toContain("evidence: 4 of 5 near-misses were rejected");
    expect(h.stdout()).toContain("+kind: role # tuned");
    expect(h.stdout()).toContain("Nothing was changed. Add --write");
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(calls[0]?.[3]).toBe(before);
    expect(calls[0]?.[4]).toBe(file);
  });

  it("with --write prints the diff first, then applies it", async () => {
    const { h, file, deps } = setup(proposal);
    expect(await h.run(["tune", "--pipeline", file, "--write"], deps)).toBe(0);
    const text = h.stdout();
    expect(text.indexOf("+kind: role # tuned")).toBeGreaterThan(-1);
    expect(text.indexOf("+kind: role # tuned")).toBeLessThan(text.indexOf("Written to"));
    expect(readFileSync(file, "utf8")).toContain("kind: role # tuned");
  });

  it("does not write when the diff no longer matches the file", async () => {
    const stale = (file: string): TuneProposal => ({ ...proposal(file), diff: "@@ -1,1 +1,1 @@\n-version: 2\n+version: 3\n" });
    const { h, file, deps } = setup(stale);
    const before = readFileSync(file, "utf8");
    expect(await h.run(["tune", "--pipeline", file, "--write"], deps)).toBe(1);
    expect(h.stderr()).toContain("not written");
    expect(readFileSync(file, "utf8")).toBe(before);
  });

  it("does not write a result that would not load as a pipeline", async () => {
    const breaking = (file: string): TuneProposal => ({ ...proposal(file), diff: "@@ -1,1 +1,1 @@\n-version: 1\n+version: 2\n" });
    const { h, file, deps } = setup(breaking);
    const before = readFileSync(file, "utf8");
    expect(await h.run(["tune", "--pipeline", file, "--write"], deps)).toBe(1);
    expect(h.stderr()).toContain("not written");
    expect(readFileSync(file, "utf8")).toBe(before);
  });

  it("says when there is nothing to propose", async () => {
    const { h, file, deps } = setup(() => ({ changes: [], diff: "" }));
    expect(await h.run(["tune", "--pipeline", file, "--write"], deps)).toBe(0);
    expect(h.stdout()).toContain("Nothing to propose yet");
  });
});
