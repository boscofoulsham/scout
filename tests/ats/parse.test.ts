import { describe, expect, it } from "vitest";
import { parseAtsResponse } from "../../src/sources/ats/index.ts";
import { fixture, metaFor, FETCHED_AT } from "./helpers.ts";

describe("ashby", () => {
  const items = parseAtsResponse("ashby", fixture("ashby.json"), metaFor("kestrelhealth-demo", "Kestrel Health"));

  it("skips unlisted postings and postings without a title", () => {
    expect(items.map((i) => i.title)).toEqual(["Senior Platform Engineer", "Product Designer"]);
  });
  it("maps the core fields and prefers the plain description", () => {
    const [first] = items;
    expect(first).toMatchObject({
      sourceId: "kestrelhealth-demo-src",
      sourceType: "ashby",
      externalId: "7c1f4a52-3b8e-4c0d-9a61-2f5d8e1b0a11",
      url: "https://jobs.ashbyhq.com/kestrelhealth-demo/7c1f4a52-3b8e-4c0d-9a61-2f5d8e1b0a11",
      company: "Kestrel Health",
      location: "London, United Kingdom; Remote (UK)",
      postedAt: "2026-11-18T09:30:00.000Z",
      fetchedAt: FETCHED_AT,
    });
    expect(first?.description).toContain("- Own incident response & reviews");
  });
  it("collects department, team, employment type, workplace and compensation", () => {
    expect(items[0]?.extra).toEqual({
      department: "Engineering",
      team: "Platform",
      employmentType: "FullTime",
      workplaceType: "Hybrid",
      remote: false,
      compensation: "£85K - £105K • 0.1% - 0.3% • Offers Bonus",
    });
  });
  it("falls back to the job URL for the id and to stripped HTML for the description", () => {
    expect(items[1]?.externalId).toBe(items[1]?.url);
    expect(items[1]?.description).toBe("Design clinic booking flows.");
    expect(items[1]?.extra).toMatchObject({ remote: true, employmentType: "Contract" });
  });
  it("treats an empty board as no postings", () => {
    expect(parseAtsResponse("ashby", '{"apiVersion":"1","jobs":[]}', metaFor("x-demo", "X"))).toEqual([]);
  });
});

describe("lever", () => {
  const items = parseAtsResponse("lever", fixture("lever.json"), metaFor("larkspurpay-demo", "Larkspur Pay"));

  it("keeps valid postings only", () => {
    expect(items.map((i) => i.externalId)).toEqual([
      "a41b9c0e-5d27-4e68-8f13-0c7a2b9d1e44",
      "f7d2a6b1-0e39-4a85-b1c4-93e5d8a7c622",
    ]);
  });
  it("reads createdAt as epoch milliseconds", () => {
    expect(items[0]?.postedAt).toBe("2026-11-18T09:30:00.000Z");
    expect(items[1]?.postedAt).toBe("2026-12-01T08:00:00.000Z");
  });
  it("joins the opening, the lists and the closing text", () => {
    expect(items[0]?.description).toBe(
      [
        "Join Larkspur Pay and help clinics get paid faster.",
        "What you will do\n- Build ledger services in Go\n- Review designs with the team",
        "What we are looking for\n- Five years of backend experience",
        "We welcome applicants from all backgrounds.",
      ].join("\n\n"),
    );
  });
  it("strips HTML when no plain field exists", () => {
    expect(items[1]?.description).toBe("Look after our largest accounts.");
  });
  it("joins the primary and other locations once each", () => {
    expect(items[0]?.location).toBe("Manchester; Remote - UK");
    expect(items[1]?.location).toBe("London");
  });
  it("builds a compensation summary from salaryRange, else the description text", () => {
    expect(items[0]?.extra).toMatchObject({
      department: "Engineering",
      team: "Payments",
      employmentType: "Full-time",
      workplaceType: "hybrid",
      remote: false,
      compensation: "GBP 70,000-90,000 per year",
    });
    expect(items[1]?.extra).toMatchObject({ compensation: "Competitive salary" });
  });
});

describe("greenhouse", () => {
  const items = parseAtsResponse("greenhouse", fixture("greenhouse.json"), metaFor("orchardlabs-demo", "Orchard Labs"));

  it("skips postings without a link", () => {
    expect(items).toHaveLength(2);
  });
  it("decodes escaped HTML before stripping it", () => {
    expect(items[0]?.description).toBe(
      "Orchard Labs maps crop yields for growers.\nResponsibilities\n\n- Build batch & streaming pipelines\n- Keep data tests green\nSalary: £65,000 - £80,000",
    );
    expect(items[0]?.description).not.toContain("<");
    expect(items[0]?.description).not.toContain("&lt;");
  });
  it("maps ids, dates, departments and offices", () => {
    expect(items[0]).toMatchObject({
      externalId: "5012873004",
      url: "https://job-boards.greenhouse.io/orchardlabs-demo/jobs/5012873004",
      location: "Edinburgh, UK",
      postedAt: "2026-11-25T19:12:09.000Z",
      extra: { department: "Engineering", office: "Edinburgh" },
    });
  });
  it("uses the office when the location name is empty", () => {
    expect(items[1]?.location).toBe("Norwich");
  });
});

describe("workable", () => {
  const items = parseAtsResponse("workable", fixture("workable.json"), metaFor("fernhill-demo", "Fernhill Robotics"));

  it("skips postings without a link", () => {
    expect(items.map((i) => i.externalId)).toEqual(["3F9A1C2B7D", "8B2E5D4F10"]);
  });
  it("joins city, state and country and uses published_on for the date", () => {
    expect(items[0]).toMatchObject({
      location: "Bristol, England, United Kingdom",
      postedAt: "2026-11-20T00:00:00.000Z",
      url: "https://apply.workable.com/j/3F9A1C2B7D",
    });
    expect(items[1]?.location).toBe("United Kingdom");
  });
  it("strips HTML and records workplace details", () => {
    expect(items[0]?.description).toBe("Write real-time control code in C++.\nWe offer:\n\n- 25 days holiday\n- Share options");
    expect(items[1]?.extra).toEqual({
      department: "Support",
      employmentType: "Part-time",
      workplaceType: "remote",
      remote: true,
    });
  });
});

describe("recruitee", () => {
  const items = parseAtsResponse("recruitee", fixture("recruitee.json"), metaFor("willowbrookcare-demo", "Willowbrook Care"));

  it("skips offers without a careers URL", () => {
    expect(items.map((i) => i.externalId)).toEqual(["1048213", "1048302"]);
  });
  it("joins several locations and reads the UTC publication time", () => {
    expect(items[0]).toMatchObject({
      location: "Leeds, United Kingdom; Remote, United Kingdom",
      postedAt: "2026-11-27T10:15:00.000Z",
    });
    expect(items[1]?.location).toBe("York, United Kingdom");
  });
  it("combines description and requirements as plain text", () => {
    expect(items[0]?.description).toBe(
      "Own acquisition for Willowbrook Care from day one.\n\n- Run paid and lifecycle channels\n\nThree years in B2C growth & analytics.",
    );
  });
  it("summarises the salary when there is one", () => {
    expect(items[0]?.extra).toMatchObject({ compensation: "GBP 52,000-64,000 per year", employmentType: "fulltime", remote: false });
    expect(items[1]?.extra).not.toHaveProperty("compensation");
  });
});

describe("personio", () => {
  const items = parseAtsResponse("personio", fixture("personio.xml"), metaFor("birchfield-demo", "Birchfield"));

  it("skips positions without a name", () => {
    expect(items.map((i) => i.externalId)).toEqual(["2200417", "2200555"]);
  });
  it("decodes XML entities in titles and builds the hosted URL", () => {
    expect(items[0]?.title).toBe("Frontend Engineer (m/f/d) & Team Lead");
    expect(items[0]?.url).toBe("https://birchfield-demo.jobs.personio.de/job/2200417");
  });
  it("keeps section headings and handles CDATA and escaped HTML values", () => {
    expect(items[0]?.description).toBe(
      "Your tasks\nShip the Birchfield web app.\n\n- Own React components\n- Mentor two juniors\n\nYour profile\nYou enjoy plain TypeScript & clear code.",
    );
  });
  it("joins offices and normalises createdAt to UTC", () => {
    expect(items[0]).toMatchObject({ location: "Berlin; Hamburg", postedAt: "2026-11-09T11:45:00.000Z" });
    expect(items[1]?.postedAt).toBe("2026-12-01T06:30:00.000Z");
  });
  it("records department, employment type, schedule and seniority", () => {
    expect(items[0]?.extra).toMatchObject({
      department: "Product & Design",
      employmentType: "permanent",
      schedule: "full-time",
      seniority: "experienced",
      category: "Engineering",
      subcompany: "Birchfield GmbH",
    });
  });
  it("accepts an empty feed", () => {
    expect(parseAtsResponse("personio", "<workzag-jobs/>", metaFor("x-demo", "X"))).toEqual([]);
  });
  it("refuses documents with a DOCTYPE, so custom entities are never expanded", () => {
    const evil = '<?xml version="1.0"?><!DOCTYPE d [<!ENTITY x "boom">]><workzag-jobs><position><id>1</id><name>&x;</name></position></workzag-jobs>';
    expect(() => parseAtsResponse("personio", evil, metaFor("x-demo", "X"))).toThrow(/DOCTYPE/);
  });
  it("reads a CDATA description that quotes <!DOCTYPE html>, instead of failing the whole board", () => {
    const body =
      '<?xml version="1.0"?><workzag-jobs><!-- <!DOCTYPE in a comment --><position><id>1</id><name>Data Engineer</name>' +
      "<jobDescriptions><jobDescription><name>About</name><value><![CDATA[<!DOCTYPE html><p>Pipelines &amp; tooling</p>]]></value></jobDescription></jobDescriptions>" +
      "</position></workzag-jobs>";
    const [item] = parseAtsResponse("personio", body, metaFor("x-demo", "X"));
    expect(item?.title).toBe("Data Engineer");
    expect(item?.description).toContain("Pipelines");
  });
  it("still refuses a DOCTYPE that follows a closed CDATA section or comment", () => {
    const evil = '<?xml version="1.0"?><!-- note --><!DOCTYPE d [<!ENTITY x "boom">]><workzag-jobs/>';
    expect(() => parseAtsResponse("personio", evil, metaFor("x-demo", "X"))).toThrow(/DOCTYPE/);
    const lower = '<?xml version="1.0"?><!doctype d><workzag-jobs/>';
    expect(() => parseAtsResponse("personio", lower, metaFor("x-demo", "X"))).toThrow(/DOCTYPE/);
  });
});

describe("teamtailor", () => {
  const items = parseAtsResponse("teamtailor", fixture("teamtailor.xml"), metaFor("harbourlight-demo", "Harbourlight Studios"));

  it("skips items without a link", () => {
    expect(items.map((i) => i.externalId)).toEqual(["4410021", "4410088"]);
  });
  it("reads link, guid and RFC 822 dates", () => {
    expect(items[0]).toMatchObject({
      url: "https://harbourlight-demo.teamtailor.com/jobs/4410021-game-systems-designer",
      postedAt: "2026-11-23T12:00:00.000Z",
    });
    expect(items[1]?.postedAt).toBe("2026-12-02T09:30:00.000Z");
  });
  it("reads namespaced locations, using the name or city and country", () => {
    expect(items[0]?.location).toBe("Dundee Studio; Glasgow, United Kingdom");
    expect(items[1]?.location).toBeUndefined();
  });
  it("strips CDATA and escaped HTML descriptions", () => {
    expect(items[0]?.description).toBe("Design the economy of our next co-op title.\n\n- Balance loot tables\n- Prototype in Unity");
    expect(items[1]?.description).toBe("Break builds before players do.");
    expect(items[1]?.title).toBe("QA Tester & Build Checker");
  });
  it("records department, role and remote status", () => {
    expect(items[0]?.extra).toEqual({ department: "Design", role: "Game Designer", workplaceType: "hybrid", remote: false });
  });
  it("copes with a feed that has no items", () => {
    const empty = '<rss version="2.0"><channel><title>t</title></channel></rss>';
    expect(parseAtsResponse("teamtailor", empty, metaFor("x-demo", "X"))).toEqual([]);
  });
});

describe("wrong shapes", () => {
  it.each([
    ["ashby", "[]"],
    ["lever", '{"jobs":[]}'],
    ["greenhouse", "[]"],
    ["workable", "[]"],
    ["recruitee", '{"jobs":[]}'],
  ] as const)("%s rejects a body of the wrong shape", (type, body) => {
    expect(() => parseAtsResponse(type, body, metaFor("x-demo", "X"))).toThrow(/expected/);
  });
  it("rejects an RSS body that is not RSS", () => {
    expect(() => parseAtsResponse("teamtailor", "<html><body>hi</body></html>", metaFor("x-demo", "X"))).toThrow(/rss/);
  });
});
