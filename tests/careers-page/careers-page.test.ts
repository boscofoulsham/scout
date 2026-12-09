import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fakeHttp } from "../../src/http/index.ts";
import { fetchCareersPage, parseCareersHtml } from "../../src/sources/careers-page.ts";
import type { RunContext } from "../../src/types.ts";

const fixture = (name: string) => readFileSync(new URL(`../fixtures/careers-page/${name}`, import.meta.url), "utf8");
const meta = (pageUrl: string, company: string) => ({ pageUrl, company, sourceId: "careers-demo", fetchedAt: "2026-12-09T08:00:00.000Z" });

describe("parseCareersHtml: JSON-LD", () => {
  it("reads a single JobPosting, resolving the url and ignoring other types and malformed blocks", () => {
    const items = parseCareersHtml(fixture("jsonld-single.html"), meta("https://kestrelhealth.example/careers", "Kestrel Health"));
    expect(items).toEqual([
      {
        sourceId: "careers-demo",
        sourceType: "careers-page",
        externalId: "1001",
        url: "https://kestrelhealth.example/jobs/product-analyst-1001",
        title: "Product Analyst",
        company: "Kestrel Health",
        location: "London, GB",
        description: "Own the clinic metrics.\n\n- SQL\n- Experimentation\n\nSalary: GBP 50000-60000 per year",
        postedAt: "2026-12-03T00:00:00.000Z",
        fetchedAt: "2026-12-09T08:00:00.000Z",
        extra: { employmentType: "FULL_TIME", compensation: "GBP 50000-60000 per year" },
      },
    ]);
  });

  it("reads @graph, arrays and multi-type postings, and dedupes repeats", () => {
    const items = parseCareersHtml(fixture("jsonld-graph.html"), meta("https://larkspurlabs.example/careers", "Larkspur Labs"));
    expect(items.map((i) => i.title)).toEqual(["Data Engineer", "Strategy Associate", "Ops Lead"]);
    const [data, strategy, ops] = items;
    expect(data).toMatchObject({
      url: "https://larkspurlabs.example/careers/data-engineer",
      location: "Remote (UK, Ireland)",
      description: "Build pipelines .",
      postedAt: "2026-12-05T10:00:00.000Z",
    });
    expect(strategy).toMatchObject({
      url: "https://larkspurlabs.example/careers",
      location: "Leeds, UK; Oxford, Oxfordshire, UK",
      extra: { compensation: "GBP 45000" },
    });
    expect(ops).not.toHaveProperty("postedAt");
    expect(ops?.url).toBe("https://larkspurlabs.example/careers");
  });

  it("does not fall back to links when JSON-LD found postings", () => {
    const html = fixture("jsonld-single.html").replace("<h1>Join us</h1>", '<a href="/jobs/other-role">Other role</a>');
    const items = parseCareersHtml(html, meta("https://kestrelhealth.example/careers", "Kestrel Health"));
    expect(items.map((i) => i.title)).toEqual(["Product Analyst"]);
  });

  it("copes with hostile JSON-LD values", () => {
    const html = `<script type="application/ld+json">{"@type":"JobPosting","title":{"x":1},"url":5}</script>
      <script type="application/ld+json">{"@type":"JobPosting","title":"Ok Role","url":"javascript:alert(1)","jobLocation":"Leeds","baseSalary":"lots"}</script>`;
    const items = parseCareersHtml(html, meta("https://kestrelhealth.example/careers", "Kestrel Health"));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: "Ok Role", url: "https://kestrelhealth.example/careers", location: "Leeds" });
  });
});

describe("parseCareersHtml: link fallback", () => {
  const items = parseCareersHtml(fixture("links-only.html"), meta("https://mossgatepay.example/careers", "Mossgate Pay"));
  const byUrl = Object.fromEntries(items.map((i) => [i.url, i.title]));

  it("finds job-like links, resolved against the page and deduped", () => {
    expect(byUrl).toEqual({
      "https://mossgatepay.example/jobs/senior-data-engineer-4411": "Senior Data Engineer",
      "https://jobs.lever.co/mossgate-demo/abc-123": "Product Designer",
      "https://mossgatepay.example/positions/growth-associate-77": "Growth Associate",
      "https://mossgatepay.example/vacancies/ops-lead-9": "Ops & Finance Lead",
      "https://mossgatepay.example/jobs/customer-success-manager-2026": "Customer Success Manager",
      "https://mossgatepay.example/hiring/apply?role=analyst": "Apply for Analyst",
    });
    expect(items).toHaveLength(6);
  });

  it("prefers the real title over a generic 'Apply' link to the same page", () => {
    expect(byUrl["https://mossgatepay.example/jobs/senior-data-engineer-4411"]).toBe("Senior Data Engineer");
  });

  it("excludes navigation, mailto, javascript, assets, off-site and unrelated links", () => {
    const urls = Object.keys(byUrl).join(" ");
    for (const bad of ["/careers", "/jobs\"", "mailto", "javascript", "png", "twitter", "/about", "/blog", "/how-we-hire"]) {
      expect(urls).not.toContain(bad);
    }
    expect(items.every((i) => !/^https:\/\/mossgatepay\.example\/(careers|jobs)\/?$/.test(i.url))).toBe(true);
  });

  it("sets provenance on every item and no invented fields", () => {
    for (const i of items) {
      expect(i).toMatchObject({ sourceId: "careers-demo", sourceType: "careers-page", company: "Mossgate Pay", fetchedAt: "2026-12-09T08:00:00.000Z" });
      expect(i).not.toHaveProperty("description");
      expect(i).not.toHaveProperty("postedAt");
    }
  });

  it("returns nothing for a page with no jobs", () => {
    expect(parseCareersHtml(fixture("no-jobs.html"), meta("https://tidewell.example/careers", "Tidewell"))).toEqual([]);
  });

  it("returns nothing, rather than throwing, for empty or non-HTML input", () => {
    expect(parseCareersHtml("", meta("https://tidewell.example/careers", "Tidewell"))).toEqual([]);
    expect(parseCareersHtml("\u0000\u0001 not html <a", meta("https://tidewell.example/careers", "Tidewell"))).toEqual([]);
  });

  it("treats a careers page that lives at /jobs/ as the nav page itself", () => {
    const html = '<a href="/jobs/">Jobs</a><a href="/jobs/analyst-1">Analyst</a>';
    const got = parseCareersHtml(html, meta("https://tidewell.example/jobs/", "Tidewell"));
    expect(got.map((i) => i.title)).toEqual(["Analyst"]);
  });
});

function ctx(routes: Parameters<typeof fakeHttp>[0]): RunContext {
  return { now: () => new Date("2026-12-09T08:00:00.000Z"), http: fakeHttp(routes), log: () => {} };
}

describe("fetchCareersPage", () => {
  const url = "https://kestrelhealth.example/careers";

  it("fetches and parses, stamping the run clock", async () => {
    const r = await fetchCareersPage(url, "Kestrel Health", { ctx: ctx({ [url]: { body: fixture("jsonld-single.html") } }), sourceId: "careers-demo" });
    expect(r.warnings).toEqual([]);
    expect(r.items).toHaveLength(1);
    expect(r.items[0]?.fetchedAt).toBe("2026-12-09T08:00:00.000Z");
  });

  it("resolves links against the final URL after a redirect", async () => {
    const final = "https://www.mossgatepay.example/company/careers";
    const r = await fetchCareersPage(url, "Mossgate Pay", { ctx: ctx({ [url]: { body: '<a href="/jobs/analyst-1">Analyst</a>', url: final } }), sourceId: "s" });
    expect(r.items[0]?.url).toBe("https://www.mossgatepay.example/jobs/analyst-1");
  });

  it("warns when the page has no postings", async () => {
    const r = await fetchCareersPage(url, "Kestrel Health", { ctx: ctx({ [url]: { body: fixture("no-jobs.html") } }), sourceId: "careers-demo" });
    expect(r.items).toEqual([]);
    expect(r.warnings).toEqual([`careers-demo: no job postings or job links found on ${url}`]);
  });

  it("warns on non-200 and on network errors, and never throws", async () => {
    const notFound = await fetchCareersPage(url, "Kestrel Health", { ctx: ctx({}), sourceId: "careers-demo" });
    expect(notFound.items).toEqual([]);
    expect(notFound.warnings[0]).toContain("HTTP 404");
    const down: RunContext = { now: () => new Date(), log: () => {}, http: { request: () => Promise.reject(new Error("ETIMEDOUT")) } };
    const r = await fetchCareersPage(url, "Kestrel Health", { ctx: down, sourceId: "careers-demo" });
    expect(r.warnings[0]).toContain("ETIMEDOUT");
  });
});
