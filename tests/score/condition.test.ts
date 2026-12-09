import { describe, expect, it } from "vitest";
import type { Condition } from "../../src/config/schema.ts";
import { extract } from "../../src/extract/index.ts";
import { compileRegex, evalCondition, phrasePattern } from "../../src/score/index.ts";
import type { Lead } from "../../src/types.ts";
import { makeLead } from "./helpers.ts";

const lead = makeLead();
const run = (cond: Condition, l: Lead = lead) => evalCondition(cond, l);

describe("phrase tests (any, all, none)", () => {
  it("matches case-insensitively and quotes the matched text", () => {
    expect(run({ field: "title", any: ["product analyst", "data analyst"] })).toEqual({
      matched: true,
      reason: 'title matches "Product Analyst"',
    });
  });

  it("names the value and the phrases when a short field does not match", () => {
    const r = run({ field: "location", any: ["Manchester", "Remote"] });
    expect(r).toEqual({ matched: false, reason: 'location is London, no match for "Manchester", "Remote"' });
  });

  it("does not quote long fields in failure reasons", () => {
    expect(run({ field: "description", any: ["kubernetes"] }).reason).toBe('description, no match for "kubernetes"');
  });

  it.each([
    ["intern", "Internal Tools Engineer", false],
    ["intern", "Summer Intern", true],
    ["ml", "HTML Email Developer", false],
    ["ml", "ML Engineer", true],
    ["engineer", "Engineers wanted", false],
    ["c++", "Senior C++ Developer", true],
    ["c++", "Senior C Developer", false],
    ["node.js", "Nodexjs Developer", false],
    ["node.js", "Node.js Developer", true],
    ["remote first", "Remote-first analyst", true],
    ["product analyst", "Product\nAnalyst", true],
    ["analyst", "Analyst/Engineer", true],
  ])("%j in %j is %s", (phrase, title, expected) => {
    expect(run({ field: "title", any: [phrase] }, makeLead({ title })).matched).toBe(expected);
  });

  it("all needs every phrase and names the one that is lacking", () => {
    expect(run({ field: "text", all: ["salary", "equity"] }).matched).toBe(true);
    expect(run({ field: "text", all: ["salary", "visa"] })).toEqual({ matched: false, reason: 'text, lacks "visa"' });
  });

  it("none fails on the first forbidden phrase and quotes it", () => {
    expect(run({ field: "title", none: ["senior", "analyst"] })).toEqual({ matched: false, reason: 'title matches "Analyst"' });
    expect(run({ field: "title", none: ["senior", "lead"] }).matched).toBe(true);
  });

  it("treats regex characters in phrases literally", () => {
    const l = makeLead({ title: "Analyst (Growth)" });
    expect(run({ field: "title", any: ["(growth)"] }, l).matched).toBe(true);
    expect(run({ field: "title", any: ["a.*"] }, l).matched).toBe(false);
  });

  it("never matches a phrase made only of spaces or hyphens", () => {
    expect(phrasePattern(" - ").test("anything at all")).toBe(false);
  });

  it("caches the compiled pattern per phrase", () => {
    expect(phrasePattern("product analyst")).toBe(phrasePattern("product analyst"));
  });
});

describe("regex tests", () => {
  it("is case-insensitive and quotes what matched", () => {
    expect(run({ field: "title", regex: "^product\\s+(analyst|manager)$" })).toEqual({
      matched: true,
      reason: 'title matches /^product\\s+(analyst|manager)$/ ("Product Analyst")',
    });
  });

  it("explains a miss", () => {
    expect(run({ field: "company", regex: "^acme" })).toEqual({
      matched: false,
      reason: "company is Kestrel Health, no match for /^acme/",
    });
  });

  it("compiles each pattern once", () => {
    const a = compileRegex("analyst|scientist");
    expect(compileRegex("analyst|scientist")).toBe(a);
    expect(a.flags).toContain("i");
    expect(a.flags).not.toContain("g");
  });
});

describe("numeric and equality tests", () => {
  const office5 = makeLead({ description: "Office-based, 5 days a week in our Leeds office." });

  it("compares extraction numbers and says what was wanted", () => {
    expect(run({ field: "extraction.officeDaysPerWeek", lte: 3 }, office5)).toEqual({
      matched: false,
      reason: "extraction.officeDaysPerWeek is 5, wanted <= 3",
    });
    expect(run({ field: "extraction.officeDaysPerWeek", lte: 3 })).toEqual({
      matched: true,
      reason: "extraction.officeDaysPerWeek is 2 (<= 3)",
    });
    expect(run({ field: "extraction.payMin", gte: 50000 }).matched).toBe(true);
    expect(run({ field: "extraction.payMin", gte: 60000 }).reason).toBe("extraction.payMin is 55000, wanted >= 60000");
  });

  it("compares strings case-insensitively and booleans exactly", () => {
    expect(run({ field: "kind", eq: "ROLE" }).matched).toBe(true);
    expect(run({ field: "extraction.equity", eq: true }).matched).toBe(true);
    expect(run({ field: "extraction.equity", eq: false })).toEqual({
      matched: false,
      reason: "extraction.equity is true, wanted false",
    });
  });

  it("fails a numeric test on a value that is not a number", () => {
    expect(run({ field: "title", gte: 3 })).toEqual({ matched: false, reason: "title is Product Analyst, not a number" });
  });

  it("ANDs several tests in one leaf", () => {
    expect(run({ field: "extraction.payMax", gte: 60000, lte: 70000 }).matched).toBe(true);
    expect(run({ field: "extraction.payMax", gte: 60000, lte: 62000 }).reason).toBe(
      "extraction.payMax is 65000, wanted <= 62000",
    );
    expect(run({ field: "title", any: ["analyst"], none: ["product"] }).matched).toBe(false);
  });

  it("compares extraction enums whole, so seed does not match pre-seed", () => {
    const preSeed = makeLead({ description: "We are a pre-seed startup." });
    expect(run({ field: "extraction.companyStage", any: ["seed"] }, preSeed).matched).toBe(false);
    expect(run({ field: "extraction.companyStage", any: ["pre-seed", "seed"] }, preSeed)).toEqual({
      matched: true,
      reason: 'extraction.companyStage matches "pre-seed"',
    });
  });
});

describe("missing values", () => {
  const sparse = makeLead({ location: undefined, description: "A great team. Competitive salary." });

  it("fails by default and names the missing field", () => {
    expect(run({ field: "location", any: ["london"] }, sparse)).toEqual({ matched: false, reason: "location is missing" });
    expect(run({ field: "extraction.payMin", gte: 40000 }, sparse)).toEqual({
      matched: false,
      reason: "extraction.payMin is missing",
    });
  });

  it("passes when the condition says missing: pass", () => {
    expect(run({ field: "extraction.officeDaysPerWeek", lte: 3, missing: "pass" }, sparse)).toEqual({
      matched: true,
      reason: "extraction.officeDaysPerWeek is missing (allowed)",
    });
  });

  it("treats a blank string as missing", () => {
    expect(run({ field: "location", any: ["london"] }, makeLead({ location: "  " })).reason).toBe("location is missing");
  });

  it("treats an absent extra field as missing", () => {
    expect(run({ field: "extra.department", any: ["data"] })).toEqual({ matched: false, reason: "extra.department is missing" });
    expect(run({ field: "extra.department", any: ["data"], missing: "pass" }).matched).toBe(true);
  });

  it("reads extra fields carried from the source", () => {
    const lead = makeLead({ extra: { department: "Data and Insight", remote: true } });
    expect(run({ field: "extra.department", any: ["data"] }, lead).matched).toBe(true);
    expect(run({ field: "extra.remote", eq: true }, lead).matched).toBe(true);
  });

  it("uses the stored extraction when the lead has one", () => {
    const e = extract("Nothing useful here.");
    const withEmpty = makeLead({ extraction: e });
    expect(run({ field: "extraction.payMin", gte: 1 }, withEmpty).reason).toBe("extraction.payMin is missing");
  });
});

describe("other fields", () => {
  it("text is title and description together", () => {
    expect(run({ field: "text", all: ["product analyst", "seed-stage"] }).matched).toBe(true);
  });

  it("source covers every source id and type", () => {
    const merged = makeLead({
      sources: [
        ...lead.sources,
        { sourceId: "jobs-rss", sourceType: "rss", url: "https://feeds.example/jobs", firstSeenAt: "2026-12-02T08:00:00Z", lastSeenAt: "2026-12-02T08:00:00Z" },
      ],
    });
    expect(run({ field: "source", any: ["rss"] }, merged).matched).toBe(true);
    expect(run({ field: "source", any: ["kestrel-ashby"] }, merged).matched).toBe(true);
    expect(run({ field: "source", any: ["greenhouse"] }, merged).matched).toBe(false);
  });

  it("matches company and url", () => {
    expect(run({ field: "company", any: ["kestrel"] }).matched).toBe(true);
    expect(run({ field: "url", regex: "ashbyhq\\.com" }).matched).toBe(true);
  });
});

describe("composition", () => {
  const londonOrRemote: Condition = {
    any_of: [
      { field: "location", any: ["london"] },
      { field: "extraction.workplace", eq: "remote" },
    ],
  };

  it("any_of passes on the first matching branch and reports it", () => {
    expect(run(londonOrRemote)).toEqual({ matched: true, reason: 'location matches "London"' });
  });

  it("any_of explains every failed branch", () => {
    const r = run(londonOrRemote, makeLead({ location: "Berlin" }));
    expect(r.matched).toBe(false);
    expect(r.reason).toBe('location is Berlin, no match for "london"; extraction.workplace is hybrid, wanted remote');
  });

  it("all_of fails on the first failing branch", () => {
    const r = run({ all_of: [{ field: "title", any: ["analyst"] }, { field: "extraction.equity", eq: false }] });
    expect(r).toEqual({ matched: false, reason: "extraction.equity is true, wanted false" });
  });

  it("all_of joins the reasons when everything passes", () => {
    const r = run({ all_of: [{ field: "title", any: ["analyst"] }, { field: "kind", eq: "role" }] });
    expect(r).toEqual({ matched: true, reason: 'title matches "Analyst"; kind is role' });
  });

  it("not inverts and keeps the deciding fact as the reason", () => {
    expect(run({ not: { field: "title", any: ["senior"] } })).toEqual({
      matched: true,
      reason: 'title is Product Analyst, no match for "senior"',
    });
    expect(run({ not: { field: "title", any: ["analyst"] } })).toEqual({ matched: false, reason: 'title matches "Analyst"' });
  });

  it("nests", () => {
    const cond: Condition = { all_of: [londonOrRemote, { not: { field: "text", any: ["recruitment agency"] } }] };
    expect(run(cond).matched).toBe(true);
  });
});

describe("leads without an extraction", () => {
  it("extracts on demand without changing the lead", () => {
    const l = makeLead();
    expect(l.extraction).toBeUndefined();
    expect(run({ field: "extraction.payMin", eq: 55000 }, l).matched).toBe(true);
    expect(l.extraction).toBeUndefined();
  });
});
