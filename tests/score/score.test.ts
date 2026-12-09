import { describe, expect, it } from "vitest";
import { CriteriaSchema } from "../../src/config/schema.ts";
import { extract } from "../../src/extract/index.ts";
import { scoreLead } from "../../src/score/index.ts";
import { criteria, makeLead } from "./helpers.ts";

const londonOrRemote = {
  id: "london-or-remote",
  when: {
    any_of: [
      { field: "location", any: ["london"] },
      { field: "extraction.workplace", eq: "remote" },
    ],
  },
};
const analystTitle = { id: "analyst-title", when: { field: "title", any: ["analyst"] } };
const agency = { id: "agency", when: { field: "text", any: ["recruitment agency", "on behalf of our client"] } };
const seedStage = { id: "seed-stage", weight: 2, when: { field: "extraction.companyStage", any: ["pre-seed", "seed"] } };
const equity = { id: "equity", weight: 1, when: { field: "extraction.equity", eq: true } };
const fewOfficeDays = { id: "few-office-days", weight: 1, when: { field: "extraction.officeDaysPerWeek", lte: 1 } };

const base = criteria({
  must: [londonOrRemote, analystTitle],
  exclude: [agency],
  prefer: [seedStage, equity, fewOfficeDays],
});

describe("value", () => {
  it("is matched prefer weight over total prefer weight, as a rounded percentage", () => {
    const s = scoreLead(makeLead(), base);
    expect(s.value).toBe(75);
    expect(s.rules.filter((r) => r.kind === "prefer").map((r) => [r.ruleId, r.matched, r.points])).toEqual([
      ["seed-stage", true, 50],
      ["equity", true, 25],
      ["few-office-days", false, 0],
    ]);
  });

  it("rounds to a whole number", () => {
    const c = criteria({ prefer: [{ ...equity, weight: 1 }, { ...fewOfficeDays, weight: 2 }] });
    expect(scoreLead(makeLead(), c).value).toBe(33);
  });

  it("is 100 with no prefer rules", () => {
    const s = scoreLead(makeLead(), criteria({ must: [analystTitle] }));
    expect(s).toMatchObject({ value: 100, classification: "fit", summary: "fit: 100/100, meets every must" });
  });

  it("relies on the schema to rule out zero weights, so the total weight is never zero with prefer rules", () => {
    expect(CriteriaSchema.safeParse({ prefer: [{ ...equity, weight: 0 }] }).success).toBe(false);
  });

  it("is 100 with no rules at all", () => {
    expect(scoreLead(makeLead(), criteria({}))).toMatchObject({ value: 100, classification: "fit", rules: [] });
  });
});

describe("classification", () => {
  it("fit names the prefer rules that matched", () => {
    const s = scoreLead(makeLead(), base);
    expect(s.classification).toBe("fit");
    expect(s.summary).toBe('fit: 75/100, matched prefer "seed-stage", "equity"');
    expect(s.method).toBe("rules");
  });

  it("lists every rule result in config order: must, exclude, prefer", () => {
    const s = scoreLead(makeLead(), base);
    expect(s.rules.map((r) => `${r.kind}:${r.ruleId}`)).toEqual([
      "must:london-or-remote",
      "must:analyst-title",
      "exclude:agency",
      "prefer:seed-stage",
      "prefer:equity",
      "prefer:few-office-days",
    ]);
    expect(s.rules.every((r) => r.reason.length > 0)).toBe(true);
  });

  it("an exclusion rejects whatever else is true and quotes the match", () => {
    const l = makeLead({ description: `${makeLead().description} We are a recruitment agency.` });
    const s = scoreLead(l, base);
    expect(s.classification).toBe("reject");
    expect(s.summary).toBe('reject: excluded by "agency" (text matches "recruitment agency")');
  });

  it("an exclusion wins over failed musts", () => {
    const l = makeLead({ title: "Recruiter", location: "Berlin", description: "A recruitment agency." });
    expect(scoreLead(l, base).summary).toMatch(/^reject: excluded by "agency"/);
  });

  it("two failed hard musts reject", () => {
    const s = scoreLead(makeLead({ title: "Designer", location: "Berlin" }), base);
    expect(s.classification).toBe("reject");
    expect(s.summary).toMatch(/^reject: fails 2 musts: "london-or-remote" \(.+\), "analyst-title" \(.+\)$/);
  });

  it("one failed hard must is a near-miss when the value reaches the near-miss threshold", () => {
    const s = scoreLead(makeLead({ location: "Berlin" }), base);
    expect(s.classification).toBe("near-miss");
    expect(s.summary).toBe(
      'near-miss: fails must "london-or-remote" (location is Berlin, no match for "london"; extraction.workplace is hybrid, wanted remote)',
    );
  });

  it("one failed hard must is a reject below the near-miss threshold", () => {
    const l = makeLead({ location: "Berlin", description: "A team building tools. Competitive salary." });
    const s = scoreLead(l, base);
    expect(s.value).toBe(0);
    expect(s.classification).toBe("reject");
    expect(s.summary).toMatch(/^reject: fails must "london-or-remote" \(.+\) and scores 0\/100, below near-miss 30$/);
  });

  it("stretch sits between the stretch and fit thresholds", () => {
    const c = criteria({ ...base, thresholds: { fit: 80, stretch: 45, near_miss: 30 } });
    expect(scoreLead(makeLead(), c)).toMatchObject({ classification: "stretch", summary: 'stretch: 75/100, matched prefer "seed-stage", "equity"' });
  });

  it("below the stretch threshold is a weak-match reject", () => {
    const l = makeLead({ description: "We make software for vets. Competitive salary." });
    const s = scoreLead(l, base);
    expect(s).toMatchObject({ value: 0, classification: "reject", summary: "reject: weak match, 0/100 is below stretch 45" });
  });

  it("a failed soft must caps a fit at stretch and says why", () => {
    const c = criteria({ ...base, must: [...base.must, { id: "visa", soft: true, when: { field: "text", any: ["visa sponsorship"] } }] });
    const s = scoreLead(makeLead(), c);
    expect(s.classification).toBe("stretch");
    expect(s.summary).toBe('stretch: 75/100, capped by soft must "visa" (text, no match for "visa sponsorship")');
  });

  it("a failed soft must never makes a lead a near-miss or a reject on its own", () => {
    const c = criteria({
      must: [{ id: "visa", soft: true, when: { field: "text", any: ["visa sponsorship"] } }],
      prefer: [seedStage, fewOfficeDays],
      thresholds: { fit: 90, stretch: 40, near_miss: 30 },
    });
    expect(scoreLead(makeLead(), c).classification).toBe("stretch");
  });

  it("a soft failure does not count toward the two-must reject", () => {
    const c = criteria({ ...base, must: [...base.must, { id: "visa", soft: true, when: { field: "text", any: ["visa sponsorship"] } }] });
    expect(scoreLead(makeLead({ location: "Berlin" }), c).classification).toBe("near-miss");
  });

  it("with all thresholds equal, the value decides fit or reject", () => {
    const t = { fit: 50, stretch: 50, near_miss: 50 };
    const c = criteria({ ...base, prefer: [seedStage, { ...fewOfficeDays, weight: 2 }], thresholds: t });
    expect(scoreLead(makeLead(), c)).toMatchObject({ value: 50, classification: "fit" });
    expect(scoreLead(makeLead({ location: "Berlin" }), c).classification).toBe("near-miss");
    const preSeedless = makeLead({ description: "Salary £50k. In the office 1 day a week." });
    const c2 = criteria({ ...base, prefer: [{ ...seedStage, weight: 3 }, { ...fewOfficeDays, weight: 2 }], thresholds: t });
    expect(scoreLead(preSeedless, c2)).toMatchObject({ value: 40, classification: "reject" });
  });

  it("a must on a null extraction field fails by default and passes with missing: pass", () => {
    const strict = criteria({ must: [{ id: "pay-floor", when: { field: "extraction.payMin", gte: 50000 } }] });
    const lenient = criteria({ must: [{ id: "pay-floor", when: { field: "extraction.payMin", gte: 50000, missing: "pass" } }] });
    const l = makeLead({ description: "Competitive salary." });
    expect(scoreLead(l, strict).summary).toBe('near-miss: fails must "pay-floor" (extraction.payMin is missing)');
    expect(scoreLead(l, lenient).classification).toBe("fit");
  });
});

describe("purity", () => {
  it("extracts when the lead has no extraction, without changing the input", () => {
    const l = makeLead();
    const before = structuredClone(l);
    scoreLead(l, base);
    expect(l).toEqual(before);
  });

  it("uses the lead's own extraction when present", () => {
    const withNone = makeLead({ extraction: extract("") });
    expect(scoreLead(withNone, base).value).toBe(0);
  });

  it("is deterministic", () => {
    expect(scoreLead(makeLead(), base)).toEqual(scoreLead(makeLead(), base));
  });
});
