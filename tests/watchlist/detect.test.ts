import { describe, expect, it } from "vitest";
import { detectAll, detectAts, normaliseBoardId } from "../../src/watchlist/index.ts";
import { fixture } from "./helpers.ts";

describe("detectAts from URLs", () => {
  const cases: Array<[string, string, string]> = [
    ["https://jobs.ashbyhq.com/kestrel-demo", "ashby", "kestrel-demo"],
    ["https://jobs.ashbyhq.com/kestrel-demo/0a1b2c3d-0000-4000-8000-000000000000", "ashby", "kestrel-demo"],
    ["https://api.ashbyhq.com/posting-api/job-board/kestrel-demo?includeCompensation=true", "ashby", "kestrel-demo"],
    ["https://jobs.lever.co/kestrel-demo", "lever", "kestrel-demo"],
    ["https://jobs.eu.lever.co/kestrel-demo/", "lever", "kestrel-demo"],
    ["https://api.lever.co/v0/postings/kestrel-demo?mode=json", "lever", "kestrel-demo"],
    ["https://boards.greenhouse.io/kestrel-demo", "greenhouse", "kestrel-demo"],
    ["https://job-boards.greenhouse.io/kestrel-demo/jobs/4411", "greenhouse", "kestrel-demo"],
    ["https://boards-api.greenhouse.io/v1/boards/kestrel-demo/jobs", "greenhouse", "kestrel-demo"],
    ["https://apply.workable.com/kestrel-demo/", "workable", "kestrel-demo"],
    ["https://kestrel-demo.workable.com/", "workable", "kestrel-demo"],
    ["https://kestrel-demo.teamtailor.com/jobs", "teamtailor", "kestrel-demo"],
    ["https://kestrel-demo.recruitee.com/o/product-analyst", "recruitee", "kestrel-demo"],
    ["https://kestrel-demo.jobs.personio.de/", "personio", "kestrel-demo"],
    ["https://kestrel-demo.jobs.personio.com/job/12", "personio", "kestrel-demo"],
  ];
  it.each(cases)("%s", (url, ats, board) => {
    expect(detectAts(url)).toEqual({ ats, board });
  });

  it("returns null for a custom careers domain and for empty input", () => {
    expect(detectAts("https://careers.kestrelhealth.example/")).toBeNull();
    expect(detectAts("")).toBeNull();
  });
});

describe("detectAts from HTML", () => {
  it("finds a Greenhouse embed script and decodes the &amp; in its src", () => {
    expect(detectAts(fixture("careers-greenhouse-embed.html"))).toEqual({ ats: "greenhouse", board: "kestrel-demo" });
  });
  it("finds an Ashby iframe", () => {
    expect(detectAts(fixture("careers-ashby-iframe.html"))).toEqual({ ats: "ashby", board: "kestrel-demo" });
  });
  it("finds a Lever link and ignores the lever.co homepage link before it", () => {
    expect(detectAts(fixture("careers-lever-link.html"))).toEqual({ ats: "lever", board: "kestrel-demo" });
  });
  it("finds a board named in plain text", () => {
    expect(detectAts("<p>Apply at kestrel-demo.recruitee.com today</p>")).toEqual({ ats: "recruitee", board: "kestrel-demo" });
  });
  it("finds a board inside JSON with escaped slashes", () => {
    expect(detectAts(String.raw`{"url":"https:\/\/jobs.lever.co\/kestrel-demo"}`)).toEqual({ ats: "lever", board: "kestrel-demo" });
  });
  it("finds a Workable API link", () => {
    expect(detectAts('<script src="https://www.workable.com/api/accounts/kestrel-demo?details=true"></script>')).toEqual({
      ats: "workable",
      board: "kestrel-demo",
    });
  });
  it("lists every distinct board in page order", () => {
    const page = '<a href="https://jobs.lever.co/old-demo">a</a> <a href="https://jobs.ashbyhq.com/new-demo">b</a> <a href="https://jobs.lever.co/old-demo/x">c</a>';
    expect(detectAll(page)).toEqual([
      { ats: "lever", board: "old-demo" },
      { ats: "ashby", board: "new-demo" },
    ]);
  });
});

describe("detectAts false positives", () => {
  it("does not detect from a blog post that mentions vendors and links to their homepages", () => {
    expect(detectAts(fixture("blog-mentions-lever.html"))).toBeNull();
  });
  it.each([
    "https://www.lever.co/",
    "https://jobs.lever.co/",
    "https://www.greenhouse.io/",
    "https://boards.greenhouse.io/embed/job_board",
    "https://www.workable.com/pricing",
    "https://apply.workable.com/",
    "https://www.teamtailor.com/en/",
    "https://www.recruitee.com/",
    "https://api.recruitee.com/c/1/offers",
    "https://www.ashbyhq.com/",
    "https://jobs.ashbyhq.com/embed?organizationHostedJobsPageName=",
    "We use lever and Lever and LEVER, plus greenhouse.",
  ])("ignores %s", (text) => {
    expect(detectAts(text)).toBeNull();
  });
});

describe("normaliseBoardId", () => {
  it("decodes escapes and strips query, fragment, slashes and trailing dots", () => {
    expect(normaliseBoardId("kestrel%2Ddemo")).toBe("kestrel-demo");
    expect(normaliseBoardId("kestrel-demo/")).toBe("kestrel-demo");
    expect(normaliseBoardId("kestrel-demo%3Ffoo=1")).toBe("kestrel-demo");
    expect(normaliseBoardId("kestrel-demo.")).toBe("kestrel-demo");
  });
  it("rejects generic hosts, junk and oversized ids", () => {
    expect(normaliseBoardId("www")).toBeNull();
    expect(normaliseBoardId("Careers")).toBeNull();
    expect(normaliseBoardId("%E0%A4%A")).toBeNull();
    expect(normaliseBoardId("-x")).toBeNull();
    expect(normaliseBoardId("a".repeat(101))).toBeNull();
    expect(normaliseBoardId("")).toBeNull();
  });
});
