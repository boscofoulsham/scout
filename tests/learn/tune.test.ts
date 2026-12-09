import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { parsePipeline } from "../../src/config/load.ts";
import { tune, unifiedDiff, humanDecision } from "../../src/learn/index.ts";
import type { Lead, SeenEntry } from "../../src/types.ts";
import { FIXTURE_YAML, lead, pipeline, seen } from "./helpers.ts";

let n = 0;
/** A title no other test lead shares, so only the rule under test can fire. */
const unique = () => `wibble${++n}`;
const rejected = (title: string, extra: Parameters<typeof lead>[0] = {}) => lead({ title, stages: ["found", "rejected"], ...extra });
const approved = (title: string, extra: Parameters<typeof lead>[0] = {}) => lead({ title, stages: ["found", "approved"], ...extra });
const run = (leads: Lead[], seenList: SeenEntry[] = []) => tune(leads, seenList, pipeline, FIXTURE_YAML, "jobs.yml");

describe("humanDecision", () => {
  it("treats applying and approving as positive", () => {
    expect(humanDecision(lead({ stages: ["found", "approved"] }), [])).toBe("positive");
    expect(humanDecision(lead({ stages: ["found", "applied"] }), [])).toBe("positive");
  });
  it("treats rejecting or withdrawing before applying as negative", () => {
    expect(humanDecision(lead({ stages: ["found", "rejected"] }), [])).toBe("negative");
    expect(humanDecision(lead({ stages: ["found", "approved", "withdrawn"] }), [])).toBe("negative");
  });
  it("does not count an employer rejecting after an application", () => {
    expect(humanDecision(lead({ stages: ["found", "applied", "rejected"] }), [])).toBe("positive");
  });
  it("falls back to the seen list, latest decision first, matching aliases", () => {
    const l = lead({ stages: ["found"] });
    expect(humanDecision(l, [seen(l.id, "rejected", "2026-11-01T00:00:00Z"), seen(l.id, "approved", "2026-11-02T00:00:00Z")])).toBe("positive");
    expect(humanDecision(l, [{ leadId: "other", aliases: [l.id], outcome: "rejected", at: "2026-11-01T00:00:00Z" }])).toBe("negative");
    expect(humanDecision(l, [seen(l.id, "surfaced")])).toBeUndefined();
  });
});

describe("tune: exclude proposals", () => {
  const base = [
    rejected("Sales Development Rep"),
    rejected("Senior Sales Manager"),
    rejected("Inside Sales Executive"),
    approved("Product Analyst"),
    approved("Data Analyst"),
  ];

  it("proposes a phrase found in 3+ rejected titles and in no approved one", () => {
    const p = run(base);
    expect(p.changes).toHaveLength(1);
    expect(p.changes[0]).toMatchObject({ kind: "add-exclude" });
    expect(p.changes[0]?.detail).toContain('"sales"');
    expect(p.changes[0]?.evidence).toContain("3 rejected leads");
    expect(p.changes[0]?.evidence).toContain('"Sales Development Rep"');
    const doc = parse(p.proposedYaml) as { criteria: { exclude: { id: string; when: { field: string; any: string[] } }[] } };
    expect(doc.criteria.exclude.map((e) => e.id)).toEqual(["no-director", "exclude-sales"]);
    expect(doc.criteria.exclude[1]?.when).toEqual({ field: "title", any: ["sales"] });
  });

  it("proposes nothing for two rejections, or when an approved lead shares the phrase", () => {
    expect(run(base.slice(1)).changes).toEqual([]);
    expect(run([...base, approved("Sales Analyst")]).changes).toEqual([]);
  });

  it("does not repeat a phrase an exclude rule already covers", () => {
    const covered = [rejected("Director of X"), rejected("Director of Y"), rejected("Director of Z")];
    expect(run(covered).changes).toEqual([]);
  });

  it("prefers a single word over a two word phrase that adds nothing", () => {
    const leads = [rejected("Account Executive"), rejected("Senior Account Executive"), rejected("Account Executive EMEA")];
    const details = run(leads).changes.map((c) => c.detail);
    expect(details.some((d) => d.includes('"account executive"'))).toBe(false);
    expect(details.some((d) => d.includes('"account"'))).toBe(true);
  });

  it("uses seen-list rejections too, and proposes a valid pipeline", () => {
    const leads = [lead({ title: "Junior Tester" }), lead({ title: "Junior Writer" }), lead({ title: "Junior Clerk" })];
    const p = run(leads, leads.map((l) => seen(l.id, "rejected")));
    expect(p.changes[0]?.detail).toContain('"junior"');
    expect(() => parsePipeline(p.proposedYaml, "proposed.yml")).not.toThrow();
  });

  it("ignores leads from other pipelines", () => {
    const foreign = base.map((l) => ({ ...l, pipeline: "sales-demo" }));
    expect(run(foreign).changes).toEqual([]);
  });
});

describe("tune: strict must rules", () => {
  const nearMiss = (failedMust: string, stages: NonNullable<Parameters<typeof lead>[0]>["stages"]) => lead({ classification: "near-miss", failedMust, stages });

  it("softens a must rule that blocked 2+ near-misses the human approved anyway", () => {
    const leads = [
      nearMiss("london-or-remote", ["found", "approved"]),
      nearMiss("london-or-remote", ["found", "applied"]),
      nearMiss("london-or-remote", ["found", "rejected"]),
    ];
    const p = run(leads);
    expect(p.changes).toHaveLength(1);
    expect(p.changes[0]).toMatchObject({ kind: "soften-rule" });
    expect(p.changes[0]?.evidence).toContain("approved 2 of 3 near-misses");
    const doc = parse(p.proposedYaml) as { criteria: { must: { id: string; soft?: boolean }[] } };
    expect(doc.criteria.must.find((m) => m.id === "london-or-remote")?.soft).toBe(true);
    expect(doc.criteria.must.find((m) => m.id === "seed-or-earlier")?.soft).toBeUndefined();
  });

  it("leaves a rule alone when only one near-miss was approved", () => {
    const leads = [nearMiss("seed-or-earlier", ["found", "approved"]), nearMiss("seed-or-earlier", ["found", "rejected"])];
    expect(run(leads).changes).toEqual([]);
  });

  it("does nothing for a rule id that is not in the file", () => {
    const leads = [nearMiss("gone-rule", ["found", "approved"]), nearMiss("gone-rule", ["found", "approved"])];
    expect(run(leads).changes).toEqual([]);
  });
});

describe("tune: fit threshold", () => {
  it("lowers fit by 5 when more than 30% of approved leads were stretches", () => {
    const leads = [
      ...Array.from({ length: 3 }, () => approved(unique(), { classification: "stretch" })),
      ...Array.from({ length: 4 }, () => approved(unique(), { classification: "fit" })),
    ];
    const p = run(leads);
    expect(p.changes).toHaveLength(1);
    expect(p.changes[0]).toMatchObject({ kind: "lower-threshold", detail: "Lower criteria.thresholds.fit from 70 to 65" });
    expect(p.changes[0]?.evidence).toContain("3 of 7");
    expect((parse(p.proposedYaml) as { criteria: { thresholds: { fit: number } } }).criteria.thresholds.fit).toBe(65);
  });

  it("does not lower fit at exactly 30% or with fewer than 5 approved", () => {
    const thirty = [
      ...Array.from({ length: 3 }, () => approved(unique(), { classification: "stretch" })),
      ...Array.from({ length: 7 }, () => approved(unique(), { classification: "fit" })),
    ];
    expect(run(thirty).changes).toEqual([]);
    expect(run([approved("A", { classification: "stretch" }), approved("B", { classification: "stretch" })]).changes).toEqual([]);
  });

  it("never lowers fit below the stretch threshold", () => {
    const tight = parsePipeline(FIXTURE_YAML.replace("fit: 70", "fit: 47").replace("stretch: 45", "stretch: 45"), "t.yml");
    const leads = [
      ...Array.from({ length: 3 }, () => approved(unique(), { classification: "stretch" })),
      ...Array.from({ length: 3 }, () => approved(unique(), { classification: "fit" })),
    ];
    const p = tune(leads, [], tight, FIXTURE_YAML.replace("fit: 70", "fit: 47"), "t.yml");
    expect(p.changes[0]?.detail).toBe("Lower criteria.thresholds.fit from 47 to 45");
  });

  it("raises fit by 5 when the human rejects more than half of fits (n >= 6)", () => {
    const leads = [
      ...Array.from({ length: 4 }, () => rejected(unique(), { classification: "fit" })),
      ...Array.from({ length: 2 }, () => approved(unique(), { classification: "fit" })),
    ];
    const p = run(leads);
    expect(p.changes.map((c) => c.kind)).toEqual(["raise-threshold"]);
    expect(p.changes[0]?.detail).toBe("Raise criteria.thresholds.fit from 70 to 75");
    expect((parse(p.proposedYaml) as { criteria: { thresholds: { fit: number } } }).criteria.thresholds.fit).toBe(75);
  });

  it("does not raise fit at exactly half, or with fewer than 6 decided fits", () => {
    const half = [
      ...Array.from({ length: 3 }, () => rejected(unique(), { classification: "fit" })),
      ...Array.from({ length: 3 }, () => approved(unique(), { classification: "fit" })),
    ];
    expect(run(half).changes.filter((c) => c.kind === "raise-threshold")).toEqual([]);
    expect(run(Array.from({ length: 5 }, () => rejected(unique(), { classification: "fit" }))).changes).toEqual([]);
  });

  it("makes no threshold change when both signals fire", () => {
    const leads = [
      ...Array.from({ length: 5 }, () => rejected(unique(), { classification: "fit" })),
      ...Array.from({ length: 4 }, () => approved(unique(), { classification: "stretch" })),
      approved(unique(), { classification: "fit" }),
    ];
    expect(run(leads).changes).toEqual([]);
  });

  it("adds the thresholds block when the file has none", () => {
    const text = FIXTURE_YAML.replace(/ {2}thresholds:\n {4}fit: 70\n {4}stretch: 45\n {4}near_miss: 30\n/, "");
    const bare = parsePipeline(text, "bare.yml");
    const leads = [
      ...Array.from({ length: 4 }, () => rejected(unique(), { classification: "fit" })),
      ...Array.from({ length: 2 }, () => approved(unique(), { classification: "fit" })),
    ];
    const p = tune(leads, [], bare, text, "bare.yml");
    expect(parsePipeline(p.proposedYaml, "p.yml").criteria.thresholds.fit).toBe(75);
  });
});

describe("tune: output", () => {
  const leads = [rejected("Sales Development Rep"), rejected("Senior Sales Manager"), rejected("Inside Sales Executive"), approved("Product Analyst")];

  it("keeps comments and layout in the proposed text", () => {
    const p = run(leads);
    for (const kept of ["# Fictional pipeline used by the tune tests.", "# the one board we poll", "# Location is the rule people keep overriding.", "# too senior", 'any: ["London", "Remote"]']) {
      expect(p.proposedYaml).toContain(kept);
    }
  });

  it("produces a unified diff that only adds the new rule", () => {
    const p = run(leads);
    const lines = p.diff.split("\n");
    expect(lines[0]).toBe("--- jobs.yml");
    expect(lines[1]).toBe("+++ jobs.yml (proposed)");
    expect(lines.some((l) => l.startsWith("@@ "))).toBe(true);
    expect(lines.filter((l) => l.startsWith("-") && !l.startsWith("---"))).toEqual([]);
    expect(lines.filter((l) => l.startsWith("+") && !l.startsWith("+++")).join("\n")).toContain("exclude-sales");
  });

  it("returns an empty diff and the original text when there is nothing to propose", () => {
    const p = run([approved("Product Analyst")]);
    expect(p.changes).toEqual([]);
    expect(p.diff).toBe("");
    expect(p.proposedYaml).toBe(FIXTURE_YAML);
  });

  it("throws a clear error for YAML it cannot parse", () => {
    expect(() => tune([], [], pipeline, "a: [unclosed", "bad.yml")).toThrow(/bad\.yml is not valid YAML/);
  });
});

describe("unifiedDiff", () => {
  it("is empty for identical text", () => {
    expect(unifiedDiff("a\nb\n", "a\nb\n", "f")).toBe("");
  });
  it("shows a change with context and correct hunk numbers", () => {
    const before = "1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n";
    const after = "1\n2\n3\n4\n5\nsix\n7\n8\n9\n10\n";
    expect(unifiedDiff(before, after, "f.yml")).toBe(
      ["--- f.yml", "+++ f.yml (proposed)", "@@ -3,7 +3,7 @@", " 3", " 4", " 5", "-6", "+six", " 7", " 8", " 9", ""].join("\n"),
    );
  });
  it("splits distant changes into separate hunks", () => {
    const before = Array.from({ length: 30 }, (_, i) => `l${i}`).join("\n") + "\n";
    const after = before.replace("l2\n", "L2\n").replace("l27\n", "L27\n");
    expect(unifiedDiff(before, after, "f").split("\n").filter((l) => l.startsWith("@@"))).toHaveLength(2);
  });
  it("handles pure insertions at the start and into an empty file", () => {
    expect(unifiedDiff("", "a\n", "f")).toContain("@@ -0,0 +1,1 @@");
    expect(unifiedDiff("b\n", "a\nb\n", "f")).toContain("+a");
  });
});
