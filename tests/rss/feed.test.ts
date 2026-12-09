import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expectLinearTime, repeatTo } from "../helpers/timing.ts";
import { fakeHttp } from "../../src/http/index.ts";
import type { RunContext } from "../../src/types.ts";
import { companyFromRoleTitle, fetchFeed, parseFeed, roleTitleWithoutCompany } from "../../src/sources/rss/index.ts";

const fixture = (name: string) => readFileSync(new URL(`../fixtures/rss/${name}`, import.meta.url), "utf8");

describe("parseFeed: RSS 2.0", () => {
  const entries = parseFeed(fixture("jobs-rss.xml"));

  it("reads items, CDATA, guid, author and ISO dates", () => {
    expect(entries[0]).toEqual({
      id: "role-1001",
      title: "Product Analyst at Kestrel Health",
      link: "https://jobs.board.example/roles/1001",
      summary: "<p>Work on <strong>clinic analytics</strong> daily.</p><ul><li>SQL</li><li>Python</li></ul>",
      published: "2026-12-08T09:30:00.000Z",
      author: "Sam Sample",
    });
  });
  it("falls back to the link when there is no guid", () => {
    expect(entries[1]?.id).toBe("https://jobs.board.example/roles/1002");
  });
  it("converts numeric-offset dates to UTC ISO", () => {
    expect(entries[1]?.published).toBe("2026-12-07T12:00:00.000Z");
  });
  it("leaves published off when the entry has no date", () => {
    expect(entries[3]).not.toHaveProperty("published");
  });
  it("decodes XML entities once and keeps the rest as text", () => {
    expect(entries[1]?.summary).toBe("Build pipelines &amp; dashboards.");
  });
  it("drops entries that have neither title nor link", () => {
    expect(parseFeed("<rss><channel><item><description>x</description></item></channel></rss>")).toEqual([]);
  });
});

describe("parseFeed: shapes the parser could mangle", () => {
  it("returns an array for a feed with a single item", () => {
    const entries = parseFeed(fixture("single-item.xml"));
    expect(entries).toHaveLength(1);
    expect(entries[0]?.title).toBe("Sole entry");
  });
  it("returns no entries for an empty channel", () => {
    expect(parseFeed(fixture("empty-channel.xml"))).toEqual([]);
  });
  it("returns no entries for XML that is not a feed", () => {
    expect(parseFeed("<html><body>hello</body></html>")).toEqual([]);
  });
  it("accepts a BOM and leading whitespace", () => {
    expect(parseFeed("﻿\n  " + fixture("single-item.xml"))).toHaveLength(1);
  });
  it("keeps a numeric title as text", () => {
    const [e] = parseFeed("<rss><channel><item><title>2026</title><link>https://n.example/1</link></item></channel></rss>");
    expect(e?.title).toBe("2026");
  });
});

describe("parseFeed: Atom", () => {
  const entries = parseFeed(fixture("atom.xml"));

  it("picks the rel=alternate link, not the enclosure", () => {
    expect(entries[0]?.link).toBe("https://atom.example/jobs/1");
  });
  it("uses id, published and author name", () => {
    expect(entries[0]).toMatchObject({
      id: "tag:atom.example,2026:1",
      title: "Growth Associate at Brindle Bio",
      published: "2026-12-08T09:00:00.000Z",
      author: "Alex Example",
      summary: "<p>Grow the <em>product</em> fast.</p>",
    });
  });
  it("accepts a link with no rel, falls back to updated and to content", () => {
    expect(entries[1]).toMatchObject({
      id: "https://atom.example/jobs/2",
      link: "https://atom.example/jobs/2",
      published: "2026-12-05T08:00:00.000Z",
      summary: "Content instead of summary.",
    });
  });
});

describe("parseFeed: hostile and broken input", () => {
  it("throws for input that is not XML at all", () => {
    expect(() => parseFeed("")).toThrow(/not XML/);
    expect(() => parseFeed("{\"json\": true}")).toThrow(/not XML/);
    expect(() => parseFeed("just some text")).toThrow(/not XML/);
  });
  it("throws for input over 5 MB", () => {
    const big = "<rss><channel>" + "<item><title>x</title><link>https://n.example/</link></item>".repeat(100_000) + "</channel></rss>";
    expect(big.length).toBeGreaterThan(5_000_000);
    expect(() => parseFeed(big)).toThrow(/larger than/);
  });
  it("refuses a feed whose DOCTYPE declares entities", () => {
    expect(() => parseFeed(fixture("entity-attack.xml"))).toThrow(/declares entities/);
  });
  it("refuses entities hidden behind a first, harmless DOCTYPE", () => {
    const item = "<rss><channel><item><title>t &x;</title><link>https://n.example/1</link></item></channel></rss>";
    expect(() => parseFeed(`<!DOCTYPE a><!DOCTYPE b [<!ENTITY x "INJECTED">]>${item}`)).toThrow(/declares entities/);
    expect(() => parseFeed(`<!DOCTYPE a><!DOCTYPE b>${item}`)).toThrow(/declares entities/);
    let laughs = `<!ENTITY l0 "${"A".repeat(9000)}">`;
    for (let i = 1; i < 10; i++) laughs += `<!ENTITY l${i} "${`&l${i - 1};`.repeat(10)}">`;
    expect(() => parseFeed(`<!DOCTYPE a><!DOCTYPE b [${laughs}]>${item}`)).toThrow(/declares entities/);
  });
  it("accepts a lone external DOCTYPE, as old RSS 0.91 feeds carry", () => {
    const xml =
      '<?xml version="1.0"?><!DOCTYPE rss PUBLIC "-//Netscape Communications//DTD RSS 0.91//EN" "http://my.netscape.example/rss-0.91.dtd">' +
      "<rss version=\"0.91\"><channel><item><title>A &amp; B</title><link>https://n.example/1</link></item></channel></rss>";
    expect(parseFeed(xml)).toEqual([{ id: "https://n.example/1", title: "A & B", link: "https://n.example/1", summary: "" }]);
  });
  it.each(['<!DOCTYPE "', "<!DOCTYPE x [", "<!--", "<![CDATA[", "<!"])("refuses or reads 1 MB of %j in time proportional to its size", (unit) => {
    expectLinearTime(
      (n) => `<rss>${repeatTo(unit, n)}</rss>`,
      (xml) => {
        try {
          parseFeed(xml);
        } catch {
          // Refusing is a fine answer; only the time matters here.
        }
      },
    );
  });
  it("treats DOCTYPE text inside CDATA or a comment as text", () => {
    const xml =
      "<rss><channel><!-- <!DOCTYPE x [<!ENTITY y 'z'>]> --><item><title>Role</title><link>https://n.example/1</link>" +
      "<description><![CDATA[<!DOCTYPE html><p>Hello</p>]]></description></item></channel></rss>";
    expect(parseFeed(xml)[0]?.summary).toBe("<!DOCTYPE html><p>Hello</p>");
  });
  it("still decodes the five predefined entities and numeric references", () => {
    const [e] = parseFeed("<rss><channel><item><title>A &amp; B &lt;C&gt; &#163;5 &#x20AC;6</title><link>https://n.example/1</link></item></channel></rss>");
    expect(e?.title).toBe("A & B <C> £5 €6");
  });
  it("ignores an unparseable date instead of inventing one", () => {
    const [e] = parseFeed("<rss><channel><item><title>t</title><link>https://n.example/1</link><pubDate>last Tuesday-ish</pubDate></item></channel></rss>");
    expect(e).not.toHaveProperty("published");
  });
});

describe("companyFromRoleTitle", () => {
  it.each([
    ["Product Analyst at Kestrel Health", "Kestrel Health"],
    ["Head of Data at Quillfeather", "Quillfeather"],
    ["Larkspur Labs: Data Engineer", "Larkspur Labs"],
    ["Mossgate Pay is hiring a Strategy Associate", "Mossgate Pay"],
    ["Tidewell is hiring Operations Lead", "Tidewell"],
    ["Operations Lead", undefined],
    ["", undefined],
  ])("%j -> %j", (title, company) => {
    expect(companyFromRoleTitle(title)).toBe(company);
  });
});

function ctx(routes: Parameters<typeof fakeHttp>[0]): RunContext & { http: ReturnType<typeof fakeHttp> } {
  return { now: () => new Date("2026-12-09T08:00:00.000Z"), http: fakeHttp(routes), log: () => {} };
}
const URL_ = "https://jobs.board.example/feed.xml";
const since = new Date("2026-12-01T00:00:00.000Z");

describe("fetchFeed", () => {
  it("maps role entries since the cut-off, keeping undated ones", async () => {
    const r = await fetchFeed(URL_, { ctx: ctx({ [URL_]: { body: fixture("jobs-rss.xml") } }), sourceId: "jobs-board", since, itemKind: "role" });
    expect(r.signals).toEqual([]);
    expect(r.items.map((i) => [i.title, i.company])).toEqual([
      ["Product Analyst", "Kestrel Health"],
      ["Data Engineer", "Larkspur Labs"],
      ["Operations Lead", "unknown"],
    ]);
    expect(r.items[0]).toEqual({
      sourceId: "jobs-board",
      sourceType: "rss",
      externalId: "role-1001",
      url: "https://jobs.board.example/roles/1001",
      title: "Product Analyst",
      company: "Kestrel Health",
      description: "Work on clinic analytics daily.\n\n- SQL\n- Python",
      postedAt: "2026-12-08T09:30:00.000Z",
      fetchedAt: "2026-12-09T08:00:00.000Z",
      extra: { author: "Sam Sample" },
    });
    expect(r.items[1]?.description).toBe("Build pipelines & dashboards.");
    expect(r.items[2]).not.toHaveProperty("postedAt");
  });

  it("warns about an entry with no link and carries on", async () => {
    const r = await fetchFeed(URL_, { ctx: ctx({ [URL_]: { body: fixture("jobs-rss.xml") } }), sourceId: "jobs-board", since, itemKind: "role" });
    expect(r.items).toHaveLength(3);
    expect(r.warnings).toEqual(["jobs-board: skipped an entry with no link (Entry with no link)"]);
  });

  it("includes older entries when since is earlier", async () => {
    const r = await fetchFeed(URL_, { ctx: ctx({ [URL_]: { body: fixture("jobs-rss.xml") } }), sourceId: "s", since: new Date("2026-01-01T00:00:00Z"), itemKind: "role" });
    expect(r.items.map((i) => i.company)).toContain("Mossgate Pay");
  });

  it("includes an entry published exactly at since", async () => {
    const r = await fetchFeed(URL_, { ctx: ctx({ [URL_]: { body: fixture("jobs-rss.xml") } }), sourceId: "s", since: new Date("2026-12-08T09:30:00.000Z"), itemKind: "role" });
    expect(r.items.map((i) => i.externalId)).toContain("role-1001");
    expect(r.items.map((i) => i.externalId)).not.toContain("https://jobs.board.example/roles/1002");
  });

  it("uses the configured company over the parsed one", async () => {
    const r = await fetchFeed(URL_, { ctx: ctx({ [URL_]: { body: fixture("jobs-rss.xml") } }), sourceId: "s", since, itemKind: "role", company: "Kestrel Health" });
    expect(new Set(r.items.map((i) => i.company))).toEqual(new Set(["Kestrel Health"]));
  });

  it("reads Atom feeds", async () => {
    const r = await fetchFeed("https://atom.example/feed.atom", { ctx: ctx({ "https://atom.example/feed.atom": { body: fixture("atom.xml") } }), sourceId: "atom", since, itemKind: "role" });
    expect(r.items.map((i) => i.url)).toEqual(["https://atom.example/jobs/1", "https://atom.example/jobs/2"]);
    expect(r.items[0]?.company).toBe("Brindle Bio");
    expect(r.items[0]?.description).toBe("Grow the product fast.");
  });

  it("maps company entries to the organisation named in the headline and keeps the headline as title", async () => {
    const body = [
      "<rss><channel>",
      "<item><title>Kestrel Health raises £4m seed led by Example Ventures</title><link>https://n.example/1</link><description>&lt;p&gt;Clinics.&lt;/p&gt;</description><pubDate>Tue, 08 Dec 2026 09:00:00 GMT</pubDate></item>",
      "<item><title>Larkspur Labs opens a new office in Leeds</title><link>https://n.example/2</link><pubDate>Tue, 08 Dec 2026 10:00:00 GMT</pubDate></item>",
      "</channel></rss>",
    ].join("");
    const r = await fetchFeed("https://n.example/feed", { ctx: ctx({ "https://n.example/feed": { body } }), sourceId: "news", since, itemKind: "company" });
    expect(r.items.map((i) => [i.title, i.company])).toEqual([
      ["Kestrel Health raises £4m seed led by Example Ventures", "Kestrel Health"],
      ["Larkspur Labs opens a new office in Leeds", "Larkspur Labs"],
    ]);
    expect(r.items[0]?.description).toBe("Clinics.");
    expect(r.items[0]?.extra).toMatchObject({ headline: "Kestrel Health raises £4m seed led by Example Ventures" });
  });

  it("warns on non-200 responses, malformed bodies and network errors, and never throws", async () => {
    const missing = await fetchFeed(URL_, { ctx: ctx({}), sourceId: "jobs-board", since, itemKind: "role" });
    expect(missing).toEqual({ items: [], signals: [], warnings: [expect.stringContaining("HTTP 404")] });
    const server = await fetchFeed(URL_, { ctx: ctx({ [URL_]: { status: 503, body: "" } }), sourceId: "jobs-board", since, itemKind: "role" });
    expect(server.warnings[0]).toContain("HTTP 503");
    const html = await fetchFeed(URL_, { ctx: ctx({ [URL_]: { body: "Sorry, we moved." } }), sourceId: "jobs-board", since, itemKind: "role" });
    expect(html.items).toEqual([]);
    expect(html.warnings[0]).toMatch(/jobs-board: could not parse/);
    const down: RunContext = { now: () => new Date(), log: () => {}, http: { request: () => Promise.reject(new Error("ECONNRESET")) } };
    const reset = await fetchFeed(URL_, { ctx: down, sourceId: "jobs-board", since, itemKind: "role" });
    expect(reset.warnings[0]).toContain("ECONNRESET");
  });

  it("sends a GET with an accept header", async () => {
    const c = ctx({ [URL_]: { body: fixture("single-item.xml") } });
    await fetchFeed(URL_, { ctx: c, sourceId: "s", since, itemKind: "role" });
    expect(c.http.calls).toHaveLength(1);
    expect(c.http.calls[0]?.method ?? "GET").toBe("GET");
    expect(c.http.calls[0]?.headers?.["accept"]).toContain("xml");
  });
});

describe("roleTitleWithoutCompany", () => {
  it.each([
    ["Product Analyst at Kestrel Health", "Kestrel Health", "Product Analyst"],
    ["Kestrel Health: Product Analyst", "Kestrel Health", "Product Analyst"],
    ["Kestrel Health is hiring a Product Analyst", "Kestrel Health", "Product Analyst"],
    ["Product Analyst", "unknown", "Product Analyst"],
    ["Product Analyst (London)", "Kestrel Health", "Product Analyst (London)"],
  ])("%s", (headline, company, title) => {
    expect(roleTitleWithoutCompany(headline, company)).toBe(title);
  });
});
