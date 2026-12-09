import { describe, expect, it } from "vitest";
import { extract } from "../../src/extract/index.ts";
import { snippet } from "../../src/extract/evidence.ts";
import { parseAmount } from "../../src/extract/numbers.ts";
import { extractPay } from "../../src/extract/pay.ts";
import { EXTRACTION_FIELDS, type ExtractionField } from "../../src/types.ts";
import {
  ALL_CASES,
  COMPANY_CASES,
  EQUITY_CASES,
  FULL_CASES,
  PAY_CASES,
  PAY_FORMAT_CASES,
  WORKPLACE_CASES,
  YEARS_CASES,
  type ExtractCase,
} from "../fixtures/extract/cases.ts";
import { HOLDOUT_CASES } from "../fixtures/extract/holdout.ts";

function table(title: string, cases: ExtractCase[]) {
  describe(title, () => {
    for (const c of cases) {
      const fields = Object.keys(c.want) as ExtractionField[];
      it(`${c.name} (${fields.join(", ")})`, () => {
        const got = extract(c.text, { title: c.title, location: c.location });
        const actual = Object.fromEntries(fields.map((f) => [f, got[f].value]));
        expect(actual).toEqual(c.want);
      });
    }
  });
}

table("pay", PAY_CASES);
table("pay formats", PAY_FORMAT_CASES);
table("equity", EQUITY_CASES);
table("years of experience", YEARS_CASES);
table("workplace and office days", WORKPLACE_CASES);
table("company stage and headcount", COMPANY_CASES);
table("whole postings", FULL_CASES);
table("held-out postings", HOLDOUT_CASES);

describe("evidence", () => {
  it("is a verbatim slice of an input, at most 200 characters, for every non-null value", () => {
    for (const c of [...ALL_CASES, ...HOLDOUT_CASES]) {
      const got = extract(c.text, { title: c.title, location: c.location });
      for (const f of EXTRACTION_FIELDS) {
        const { value, evidence } = got[f];
        if (value === null) {
          expect(evidence, `${c.name}: ${f}`).toBeNull();
          continue;
        }
        expect(evidence, `${c.name}: ${f}`).not.toBeNull();
        const e = evidence as string;
        expect(e.length).toBeLessThanOrEqual(200);
        expect(e).toBe(e.trim());
        const inputs = [c.text, c.title ?? "", c.location ?? ""];
        expect(inputs.some((s) => s.includes(e)), `${c.name}: ${f} evidence "${e}"`).toBe(true);
      }
    }
  });

  it("quotes the line that justifies the value", () => {
    const got = extract("About us\nSalary: £55,000 - £65,000 per annum.\nPerks: cake.");
    expect(got.payMin.evidence).toBe("Salary: £55,000 - £65,000 per annum.");
    expect(got.payPeriod.evidence).toBe(got.payMin.evidence);
  });

  it("cuts a long line down around the match on word boundaries", () => {
    const filler = "We build careful software for small clinics and their patients across the north of England ".repeat(4);
    const text = `${filler}and we are a team of 12 people. ${filler}`;
    const got = extract(text);
    const e = got.headcount.evidence as string;
    expect(got.headcount.value).toBe(12);
    expect(e.length).toBeLessThanOrEqual(200);
    expect(e).toContain("team of 12");
    expect(text.includes(e)).toBe(true);
  });

  it("snippet never exceeds 200 characters even for one long token", () => {
    const text = "x".repeat(500);
    expect(snippet(text, 10, 400)).toHaveLength(200);
  });

  it("quotes the OTE beside the base pay it lost to", () => {
    const filler = "We are a small team in Leeds building careful billing software for clinics across the north of England, and";
    const text = `${filler} for this sales role the package is OTE £70k (base £45k) with a car allowance and a pension we review with you every single year.`;
    const got = extract(text);
    const e = got.payMin.evidence as string;
    expect(got.payMin.value).toBe(45000);
    expect(e.length).toBeLessThanOrEqual(200);
    expect(e).toContain("OTE £70k (base £45k)");
  });

  it("quotes the amount line, not the heading above it", () => {
    const got = extract("Salary\n38000 to 45000 GBP\nHybrid");
    expect(got.payMin.evidence).toBe("38000 to 45000 GBP");
  });

  it("includes between in the span of a between range", () => {
    expect(extractPay("between £40,000 and £50,000")?.evidence).toBe("between £40,000 and £50,000");
  });

  it("does not repeat a title or location the text already contains", () => {
    const got = extract("Analyst\nRemote (UK)", { title: "Analyst", location: "Remote (UK)" });
    expect(got.workplace).toEqual({ value: "remote", evidence: "Remote (UK)" });
  });
});

describe("extract", () => {
  it("is deterministic", () => {
    const c = FULL_CASES[0] as ExtractCase;
    expect(extract(c.text, c)).toEqual(extract(c.text, c));
  });

  it("returns all ten fields as null for empty text", () => {
    const got = extract("");
    for (const f of EXTRACTION_FIELDS) expect(got[f]).toEqual({ value: null, evidence: null });
  });

  it("stays fast on hostile input (no catastrophic backtracking)", () => {
    const hostile = [
      "£1 ".repeat(5000),
      "1-1-1-1 years ".repeat(2000),
      "team of team of ".repeat(3000),
      `${"a ".repeat(20000)}remote`,
      "Monday, ".repeat(5000),
      `${"1,".repeat(10000)}000`,
    ].join("\n");
    const started = performance.now();
    extract(hostile);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe("extractPay on 1 MB", () => {
  // extract() caps its text at 100,000 characters; extractPay has no cap, so it must stay linear itself.
  it.each([
    "Salary\n38000 to 45000 GBP\n",
    "OTE £70k (base £45k) ",
    "between £1 and ",
    "- £45,000 - £55,000\n",
    "£45k-£55k ",
    "Ticket size\n\n",
    "Salary & pay / rate (GBP)\n£1-£2\n",
    "45 GBP 45 pounds sterling ",
  ])("%j takes well under 2 s", (unit) => {
    const text = unit.repeat(Math.ceil(1_000_000 / unit.length));
    const t = performance.now();
    extractPay(text);
    expect(performance.now() - t).toBeLessThan(2000);
  });
});

describe("parseAmount", () => {
  it.each([
    ["55,000", 55000],
    ["60.000", 60000],
    ["1,234.56", 1234.56],
    ["4.5", 4.5],
    ["12,50", 12.5],
    ["60 000", 60000],
    ["55000", 55000],
  ])("%s is %d", (s, n) => {
    expect(parseAmount(s)).toBe(n);
  });
  it("rejects text that is not a number", () => {
    expect(parseAmount("abc")).toBeNull();
  });
});
