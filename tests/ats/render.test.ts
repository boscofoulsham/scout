import { describe, expect, it } from "vitest";
import { parseAtsResponse } from "../../src/sources/ats/index.ts";
import { renderAtsResponse } from "../../src/sources/ats/render.ts";
import { BOARD_ATS } from "../../src/sources/ats/endpoints.ts";
import type { BoardAts } from "../../src/sources/ats/endpoints.ts";
import type { RawItem } from "../../src/types.ts";
import { FETCHED_AT, metaFor, roundTripFields } from "./helpers.ts";

const BOARD = "roundtrip-demo";
const DESCRIPTION =
  "We build tools for small clinics & surgeries.\nBased near the river.\n\nWhat you will do\n- Ship features <fast>\n- Review code\n\nBenefits: 25 days holiday.";

function item(over: Partial<RawItem> & { url: string; title: string }): RawItem {
  return { sourceId: `${BOARD}-src`, sourceType: "x", company: "Roundtrip Co", fetchedAt: FETCHED_AT, ...over };
}

/** Per vendor, items that use the vendor's own id and URL scheme, so a round trip can be exact. */
function itemsFor(type: BoardAts): RawItem[] {
  const urlFor = (id: string): string => {
    switch (type) {
      case "personio":
        return `https://${BOARD}.jobs.personio.de/job/${id}`;
      default:
        return `https://${BOARD}.example/jobs/${id}`;
    }
  };
  // Workable publishes a calendar date only, so its timestamps are midnight UTC.
  const at = (full: string): string => (type === "workable" ? `${full.slice(0, 10)}T00:00:00.000Z` : full);
  return [
    item({
      externalId: "1001",
      url: urlFor("1001"),
      title: "Staff Engineer & Architect",
      location: "London, United Kingdom",
      description: DESCRIPTION,
      postedAt: at("2026-11-18T09:30:00.000Z"),
      extra: { department: "Engineering", remote: false },
    }),
    item({
      externalId: "1002",
      url: urlFor("1002"),
      title: "Support Lead",
      description: "One short paragraph.",
      postedAt: at("2026-12-02T16:45:00.000Z"),
    }),
    item({ externalId: "1003", url: urlFor("1003"), title: "Operations Analyst", location: "Remote" }),
  ];
}

describe.each(BOARD_ATS)("round trip: %s", (type) => {
  const items = itemsFor(type);
  const body = renderAtsResponse(type, BOARD, items);
  const parsed = parseAtsResponse(type, body, metaFor(BOARD, "Roundtrip Co"));

  it("gives back title, url, id, location, description and date", () => {
    expect(parsed.map(roundTripFields)).toEqual(items.map(roundTripFields));
  });
  it("produces a body that is plain JSON or XML in the vendor's shape", () => {
    expect(body.length).toBeGreaterThan(100);
    if (type === "personio") expect(body).toContain("<workzag-jobs>");
    else if (type === "teamtailor") expect(body).toContain('<rss version="2.0"');
    else expect(() => JSON.parse(body)).not.toThrow();
  });
  it("renders an empty board that parses to no items", () => {
    expect(parseAtsResponse(type, renderAtsResponse(type, BOARD, []), metaFor(BOARD, "X"))).toEqual([]);
  });
});

describe("render details", () => {
  it("writes Lever createdAt as epoch milliseconds", () => {
    const body = JSON.parse(renderAtsResponse("lever", BOARD, itemsFor("lever"))) as Array<{ createdAt?: number }>;
    expect(body[0]?.createdAt).toBe(Date.parse("2026-11-18T09:30:00.000Z"));
  });
  it("writes Recruitee dates in the vendor's own format", () => {
    const body = JSON.parse(renderAtsResponse("recruitee", BOARD, itemsFor("recruitee"))) as { offers: Array<{ published_at?: string }> };
    expect(body.offers[0]?.published_at).toBe("2026-11-18 09:30:00 UTC");
  });
  it("entity-escapes Greenhouse content, as the real API does", () => {
    const body = JSON.parse(renderAtsResponse("greenhouse", BOARD, itemsFor("greenhouse"))) as { jobs: Array<{ content: string }> };
    expect(body.jobs[0]?.content).toMatch(/^&lt;p&gt;/);
  });
  it("keeps Ashby id out of the body when the id is the URL", () => {
    const one = [item({ title: "A", url: "https://jobs.ashbyhq.com/x-demo/abc", externalId: "https://jobs.ashbyhq.com/x-demo/abc" })];
    const body = JSON.parse(renderAtsResponse("ashby", "x-demo", one)) as { jobs: Array<Record<string, unknown>> };
    expect(body.jobs[0]).not.toHaveProperty("id");
    expect(parseAtsResponse("ashby", JSON.stringify(body), metaFor("x-demo", "X"))[0]?.externalId).toBe(one[0]?.url);
  });
  it("round-trips compensation for Ashby, Lever and Recruitee", () => {
    const one = [item({ title: "Paid", url: "https://x.example/p", externalId: "9", extra: { compensation: "GBP 50,000-60,000 per year" } })];
    for (const type of ["ashby", "recruitee"] as const) {
      const parsed = parseAtsResponse(type, renderAtsResponse(type, BOARD, one), metaFor(BOARD, "X"));
      expect(parsed[0]?.extra?.compensation).toBe("GBP 50,000-60,000 per year");
    }
    const lever = parseAtsResponse("lever", renderAtsResponse("lever", BOARD, one), metaFor(BOARD, "X"));
    expect(lever[0]?.extra?.compensation).toBe("GBP 50,000-60,000 per year");
  });
  it("escapes ampersands in titles for the XML formats", () => {
    const one = [item({ title: "R&D & Ops", url: "https://x.example/t", externalId: "5" })];
    for (const type of ["teamtailor", "personio"] as const) {
      const body = renderAtsResponse(type, BOARD, one);
      expect(body).toContain("R&amp;D &amp; Ops");
      expect(parseAtsResponse(type, body, metaFor(BOARD, "X"))[0]?.title).toBe("R&D & Ops");
    }
  });
});
