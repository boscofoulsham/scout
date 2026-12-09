import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { addExcludeRule, setFitThreshold, softenMustRule } from "../../src/learn/yaml-edit.ts";

const rule = { id: "exclude-sales", description: "Proposed.", field: "title" as const, any: ["sales"] };
const criteria = (text: string) => (parse(text) as { criteria: Record<string, unknown> }).criteria;

describe("addExcludeRule", () => {
  it("appends to a block list after the last item, keeping its trailing comment and later lines", () => {
    const text = "criteria:\n  exclude:\n    - id: a # keep me\n      when:\n        field: text\n        any: [\"x\"]\n\n  prefer: []\n";
    const out = addExcludeRule(text, rule);
    expect(out.startsWith(text.slice(0, text.indexOf("\n\n  prefer")))).toBe(true);
    expect(out.endsWith("\n\n  prefer: []\n")).toBe(true);
    expect(out).toContain("# keep me");
    expect((criteria(out).exclude as { id: string }[]).map((e) => e.id)).toEqual(["a", "exclude-sales"]);
  });

  it("turns an empty flow list into a block list", () => {
    const out = addExcludeRule("criteria:\n  must: []\n  exclude: []\n", rule);
    expect(out).toBe(
      'criteria:\n  must: []\n  exclude:\n    - id: exclude-sales\n      description: "Proposed."\n      when:\n        field: title\n        any: ["sales"]\n',
    );
  });

  it("extends a non-empty flow list in place", () => {
    const out = addExcludeRule("criteria:\n  exclude: [ { id: a, when: { field: text, any: [x] } } ]\n", rule);
    expect((criteria(out).exclude as { id: string }[]).map((e) => e.id)).toEqual(["a", "exclude-sales"]);
  });

  it("creates the exclude list when the file has none", () => {
    const out = addExcludeRule("criteria:\n  must: []\n", rule);
    expect((criteria(out).exclude as { id: string }[])[0]?.id).toBe("exclude-sales");
    expect(out.startsWith("criteria:\n  must: []\n  exclude:\n")).toBe(true);
  });

  it("keeps Windows line endings", () => {
    const out = addExcludeRule("criteria:\r\n  exclude: []\r\n", rule);
    expect(out.replace(/\r\n/g, "")).not.toContain("\n");
    expect((criteria(out).exclude as { id: string }[])[0]?.id).toBe("exclude-sales");
  });

  it("refuses a file whose criteria are not a mapping", () => {
    expect(() => addExcludeRule("name: x\n", rule)).toThrow(/criteria/);
    expect(() => addExcludeRule("criteria:\n  exclude: nope\n", rule)).toThrow(/not a list/);
  });
});

describe("softenMustRule", () => {
  it("adds soft: true to a block rule, at the rule's own indentation", () => {
    const text = "criteria:\n  must:\n    - id: a\n      when:\n        field: text\n        any: [x]\n    - id: b\n      when: { field: text, any: [y] }\n";
    const out = softenMustRule(text, "b");
    expect(out).toBe(`${text}      soft: true\n`.replace(/\n$/, "\n"));
    expect((criteria(out).must as { id: string; soft?: boolean }[]).map((m) => m.soft)).toEqual([undefined, true]);
  });

  it("adds soft inside a flow mapping", () => {
    const out = softenMustRule("criteria:\n  must:\n    - { id: a, when: { field: text, any: [x] } }\n", "a");
    expect((criteria(out).must as { soft?: boolean }[])[0]?.soft).toBe(true);
  });

  it("flips an existing soft: false", () => {
    const out = softenMustRule("criteria:\n  must:\n    - id: a\n      soft: false # for now\n      when: { field: text, any: [x] }\n", "a");
    expect(out).toContain("soft: true # for now");
  });

  it("throws for an id that is not there", () => {
    expect(() => softenMustRule("criteria:\n  must:\n    - id: a\n      when: { field: text, any: [x] }\n", "zzz")).toThrow(/zzz/);
  });
});

describe("setFitThreshold", () => {
  it("replaces the number and leaves a trailing comment", () => {
    expect(setFitThreshold("criteria:\n  thresholds:\n    fit: 70 # tuned\n    stretch: 45\n", 65)).toBe("criteria:\n  thresholds:\n    fit: 65 # tuned\n    stretch: 45\n");
  });
  it("adds fit to a thresholds mapping that lacks it, and adds thresholds when absent", () => {
    expect((criteria(setFitThreshold("criteria:\n  thresholds:\n    stretch: 45\n", 65)).thresholds as { fit: number }).fit).toBe(65);
    expect((criteria(setFitThreshold("criteria:\n  must: []\n", 65)).thresholds as { fit: number }).fit).toBe(65);
  });
  it("works on a flow mapping", () => {
    expect(setFitThreshold("criteria:\n  thresholds: { fit: 70, stretch: 45 }\n", 75)).toBe("criteria:\n  thresholds: { fit: 75, stretch: 45 }\n");
  });
});
