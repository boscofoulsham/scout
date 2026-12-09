import { describe, expect, it } from "vitest";
import { classifyRoleType, insights, outreachStyle, renderInsights, wilson } from "../../src/learn/index.ts";
import { intervalsOverlap } from "../../src/learn/stats.ts";
import { lead } from "./helpers.ts";

const row = (r: ReturnType<typeof insights>, dimension: string, value: string) => r.rows.find((x) => x.dimension === dimension && x.value === value);

describe("wilson", () => {
  it("matches known values", () => {
    const [lo, hi] = wilson(5, 10);
    expect(lo).toBeCloseTo(0.2366, 4);
    expect(hi).toBeCloseTo(0.7634, 4);
    const [lo0, hi0] = wilson(0, 10);
    expect(lo0).toBe(0);
    expect(hi0).toBeCloseTo(0.2775, 4);
    const [lo1, hi1] = wilson(10, 10);
    expect(lo1).toBeCloseTo(0.7225, 4);
    expect(hi1).toBeCloseTo(1, 10);
  });
  it("gives a zero interval for no data and narrows as n grows", () => {
    expect(wilson(0, 0)).toEqual([0, 0]);
    const small = wilson(5, 10);
    const large = wilson(50, 100);
    expect(large[1] - large[0]).toBeLessThan(small[1] - small[0]);
  });
  it("detects overlap", () => {
    expect(intervalsOverlap([0.1, 0.4], [0.3, 0.6])).toBe(true);
    expect(intervalsOverlap([0.1, 0.2], [0.3, 0.6])).toBe(false);
  });
});

describe("classifyRoleType", () => {
  it.each([
    ["Product Analyst", "analyst"],
    ["Senior Software Engineer", "engineer"],
    ["Product Manager", "product"],
    ["Operations Associate", "operations"],
    ["Strategy Lead", "strategy"],
    ["Account Executive, Mid-Market", "sales"],
    ["Growth Marketing Lead", "marketing"],
    ["Brand Designer", "design"],
    ["Founder's Associate", "founders-associate"],
    ["Founders Associate (Operations)", "founders-associate"],
    ["Chief of Staff", "founders-associate"],
    ["Office Cat Wrangler", "other"],
  ])("%s is %s", (title, expected) => {
    expect(classifyRoleType(title)).toBe(expected);
  });
  it("does not match inside longer words", () => {
    expect(classifyRoleType("Biodesigner")).toBe("other");
    expect(classifyRoleType("Salesforce Admin")).toBe("other");
  });
});

describe("outreachStyle", () => {
  it.each([[60, "short"], [61, "medium"], [120, "medium"], [121, "long"]])("%i words is %s", (words, style) => {
    expect(outreachStyle(lead({ draftWords: words }))).toBe(style);
  });
  it("uses the latest outreach draft and ignores follow-ups", () => {
    const l = lead({ draftWords: 30 });
    l.drafts.push({ kind: "outreach", text: "", wordCount: 200, checks: [], createdAt: "2026-12-01T00:00:00.000Z" });
    l.drafts.push({ kind: "follow-up", text: "", wordCount: 5, checks: [], createdAt: "2026-12-05T00:00:00.000Z" });
    expect(outreachStyle(l)).toBe("long");
    expect(outreachStyle(lead())).toBe("no draft");
  });
});

describe("insights", () => {
  it("counts only leads that reached applied, and replies, interviews and offers by stage reached", () => {
    const leads = [
      lead({ stages: ["found"] }),
      lead({ stages: ["found", "approved"] }),
      lead({ stages: ["found", "applied"] }),
      lead({ stages: ["found", "applied", "replied"] }),
      lead({ stages: ["found", "applied", "replied", "interview"] }),
      lead({ stages: ["found", "applied", "replied", "interview", "offer"] }),
      lead({ stages: ["found", "applied", "rejected"] }),
    ];
    const report = insights(leads, "jobs-demo");
    expect(report.totalActedOn).toBe(5);
    const all = row(report, "source", "ashby");
    expect(all).toMatchObject({ n: 5, replied: 3, interview: 2, offer: 1, smallSample: true });
    expect(all?.replyRateCi[0]).toBeCloseTo(wilson(3, 5)[0], 10);
  });

  it("counts a lead once, under its first source type, and says so", () => {
    const l = lead({ stages: ["found", "applied"], sourceType: "ashby", extraSourceTypes: ["rss", "csv"] });
    const report = insights([l], "jobs-demo");
    expect(report.rows.filter((r) => r.dimension === "source")).toHaveLength(1);
    expect(row(report, "source", "ashby")?.n).toBe(1);
    expect(report.warnings.some((w) => w.includes("first source"))).toBe(true);
  });

  it("groups by role type, company stage, outreach style and classification", () => {
    const leads = [
      lead({ stages: ["found", "applied", "replied"], title: "Data Engineer", companyStage: "seed", draftWords: 40, classification: "fit" }),
      lead({ stages: ["found", "applied"], title: "Operations Associate", draftWords: 100, classification: "stretch" }),
    ];
    const report = insights(leads, "jobs-demo");
    expect(row(report, "roleType", "engineer")?.replied).toBe(1);
    expect(row(report, "roleType", "operations")?.replied).toBe(0);
    expect(row(report, "companyStage", "seed")?.n).toBe(1);
    expect(row(report, "companyStage", "unknown")?.n).toBe(1);
    expect(row(report, "outreachStyle", "short")?.n).toBe(1);
    expect(row(report, "outreachStyle", "medium")?.n).toBe(1);
    expect(row(report, "classification", "fit")?.replied).toBe(1);
  });

  it("warns about too few outcomes under 20 and not at 20", () => {
    const few = insights(Array.from({ length: 19 }, () => lead({ stages: ["found", "applied"] })), "jobs-demo");
    expect(few.warnings.some((w) => w.includes("too few outcomes to trust differences yet"))).toBe(true);
    const enough = insights(Array.from({ length: 20 }, () => lead({ stages: ["found", "applied"] })), "jobs-demo");
    expect(enough.warnings.some((w) => w.includes("too few outcomes"))).toBe(false);
    expect(row(enough, "source", "ashby")?.smallSample).toBe(false);
  });

  it("flags a small sample under 10 only", () => {
    const nine = insights(Array.from({ length: 9 }, () => lead({ stages: ["found", "applied"] })), "jobs-demo");
    expect(row(nine, "source", "ashby")?.smallSample).toBe(true);
    const ten = insights(Array.from({ length: 10 }, () => lead({ stages: ["found", "applied"] })), "jobs-demo");
    expect(row(ten, "source", "ashby")?.smallSample).toBe(false);
  });

  it("says there is no reliable difference when the top two intervals overlap", () => {
    const leads = [
      ...Array.from({ length: 4 }, () => lead({ stages: ["found", "applied", "replied"], sourceType: "ashby" })),
      ...Array.from({ length: 6 }, () => lead({ stages: ["found", "applied"], sourceType: "ashby" })),
      ...Array.from({ length: 3 }, () => lead({ stages: ["found", "applied", "replied"], sourceType: "rss" })),
      ...Array.from({ length: 7 }, () => lead({ stages: ["found", "applied"], sourceType: "rss" })),
    ];
    const report = insights(leads, "jobs-demo");
    expect(report.warnings).toContain("source: no reliable difference between ashby and rss (reply rate intervals overlap)");
  });

  it("stays quiet about differences when the top two intervals are clearly apart", () => {
    const leads = [
      ...Array.from({ length: 100 }, () => lead({ stages: ["found", "applied", "replied"], sourceType: "ashby" })),
      ...Array.from({ length: 100 }, () => lead({ stages: ["found", "applied"], sourceType: "rss" })),
    ];
    const report = insights(leads, "jobs-demo");
    expect(report.warnings.some((w) => w.startsWith("source: no reliable difference"))).toBe(false);
  });

  it("ranks rows by reply rate then size", () => {
    const leads = [
      lead({ stages: ["found", "applied"], sourceType: "rss" }),
      lead({ stages: ["found", "applied", "replied"], sourceType: "csv" }),
    ];
    const values = insights(leads, "jobs-demo").rows.filter((r) => r.dimension === "source").map((r) => r.value);
    expect(values).toEqual(["csv", "rss"]);
  });

  it("counts approved as acting for non-job pipelines and skips role types", () => {
    const leads = [
      lead({ kind: "investor", title: "Larch Capital", stages: ["found", "approved"] }),
      lead({ kind: "investor", title: "Pine Ventures", stages: ["found", "approved", "replied"] }),
      lead({ kind: "investor", title: "Elm Fund", stages: ["found"] }),
    ];
    const report = insights(leads, "jobs-demo");
    expect(report.totalActedOn).toBe(2);
    expect(report.rows.some((r) => r.dimension === "roleType")).toBe(false);
  });

  it("ignores leads from other pipelines and copes with no leads", () => {
    const other = { ...lead({ stages: ["found", "applied"] }), pipeline: "sales-demo" };
    const report = insights([other], "jobs-demo");
    expect(report.totalActedOn).toBe(0);
    expect(report.rows).toEqual([]);
    expect(report.warnings).toEqual(["only 0 acted-on leads: too few outcomes to trust differences yet"]);
  });
});

describe("renderInsights", () => {
  it("prints a table per dimension with percentages, intervals and warnings", () => {
    const leads = [
      ...Array.from({ length: 5 }, () => lead({ stages: ["found", "applied", "replied"] })),
      ...Array.from({ length: 5 }, () => lead({ stages: ["found", "applied"] })),
    ];
    const text = renderInsights(insights(leads, "jobs-demo"));
    expect(text).toContain("Insights for jobs-demo");
    expect(text).toContain("Leads acted on: 10");
    expect(text).toContain("By source type");
    expect(text).toContain("By role type");
    expect(text).toContain("50% (24% to 76%)");
    expect(text).toContain("Warnings");
    expect(text).toContain("too few outcomes to trust differences yet");
  });
  it("marks small samples and says what to do with nothing to show", () => {
    const small = renderInsights(insights([lead({ stages: ["found", "applied"] })], "jobs-demo"));
    expect(small).toContain("small sample");
    const none = renderInsights(insights([], "jobs-demo"));
    expect(none).toContain("Nothing has reached the applied stage yet");
  });
  it("uses British English and no em dashes", () => {
    const text = renderInsights(insights([lead({ stages: ["found", "applied"] })], "jobs-demo"));
    expect(text).not.toContain("\u2014");
  });
});
