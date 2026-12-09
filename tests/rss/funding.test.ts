import { describe, expect, it } from "vitest";
import { fakeHttp } from "../../src/http/index.ts";
import type { RunContext } from "../../src/types.ts";
import { fetchFundingSignals, organisationFromHeadline, parseFundingHeadline } from "../../src/sources/rss/funding.ts";
import { renderFeed } from "../../src/sources/rss/render.ts";

type Expected = {
  company: string;
  round?: string;
  amount?: number;
  currency?: string;
  leadInvestor?: string;
};

const positives: [string, string, Expected][] = [
  ["GBP seed with k/m suffix", "Kestrel Health raises £4m seed", { company: "Kestrel Health", round: "seed", amount: 4_000_000, currency: "GBP" }],
  ["USD series A with lead", "Larkspur Labs raises $12M Series A led by Example Ventures", { company: "Larkspur Labs", round: "series-a", amount: 12_000_000, currency: "USD", leadInvestor: "Example Ventures" }],
  ["EUR million pre-seed", "Mossgate Pay secures €2.5 million in pre-seed funding", { company: "Mossgate Pay", round: "pre-seed", amount: 2_500_000, currency: "EUR" }],
  ["lands with k", "Tidewell lands £800k", { company: "Tidewell", amount: 800_000, currency: "GBP" }],
  ["bags with M", "Harrow Robotics bags $5M", { company: "Harrow Robotics", amount: 5_000_000, currency: "USD" }],
  ["closes with k", "Pinecrest Energy closes £800k", { company: "Pinecrest Energy", amount: 800_000, currency: "GBP" }],
  ["investor leads round in company", "Fernhill Partners leads £3m round in Brindle Bio", { company: "Brindle Bio", amount: 3_000_000, currency: "GBP", leadInvestor: "Fernhill Partners" }],
  ["investor leads seed round in company", "Copperline Capital leads $7.5m seed round in Quillfeather", { company: "Quillfeather", round: "seed", amount: 7_500_000, currency: "USD", leadInvestor: "Copperline Capital" }],
  ["appositive then has raised", "Kestrel Health, the digital clinic startup, has raised £6m Series B", { company: "Kestrel Health", round: "series-b", amount: 6_000_000, currency: "GBP" }],
  ["has just raised", "Larkspur Labs has just raised $3.2m in seed funding", { company: "Larkspur Labs", round: "seed", amount: 3_200_000, currency: "USD" }],
  ["billion with bn", "Mossgate Pay raises $1.2bn growth round", { company: "Mossgate Pay", round: "growth", amount: 1_200_000_000, currency: "USD" }],
  ["billion spelled out", "Tidewell secures £1 billion Series C", { company: "Tidewell", round: "series-c", amount: 1_000_000_000, currency: "GBP" }],
  ["currency code prefix", "Harrow Robotics raises GBP 2m seed", { company: "Harrow Robotics", round: "seed", amount: 2_000_000, currency: "GBP" }],
  ["currency code suffix", "Pinecrest Energy raises 4m EUR seed round", { company: "Pinecrest Energy", round: "seed", amount: 4_000_000, currency: "EUR" }],
  ["currency word suffix", "Brindle Bio secures 2.5 million euros", { company: "Brindle Bio", amount: 2_500_000, currency: "EUR" }],
  ["US$ prefix", "Quillfeather raises US$9m Series A", { company: "Quillfeather", round: "series-a", amount: 9_000_000, currency: "USD" }],
  ["comma-grouped amount", "Kestrel Health raises £4,500,000 seed round", { company: "Kestrel Health", round: "seed", amount: 4_500_000, currency: "GBP" }],
  ["pre seed spelled with a space", "Tidewell raises £500k pre seed", { company: "Tidewell", round: "pre-seed", amount: 500_000, currency: "GBP" }],
  ["preseed without a hyphen", "Tidewell raises £500k preseed round", { company: "Tidewell", round: "pre-seed", amount: 500_000, currency: "GBP" }],
  ["round only, no amount", "Larkspur Labs closes oversubscribed seed round", { company: "Larkspur Labs", round: "seed" }],
  ["series round without amount", "Mossgate Pay raises Series A", { company: "Mossgate Pay", round: "series-a" }],
  ["announces round", "Harrow Robotics announces $20M Series B", { company: "Harrow Robotics", round: "series-b", amount: 20_000_000, currency: "USD" }],
  ["announces it has raised", "Pinecrest Energy announces it has raised £15m", { company: "Pinecrest Energy", amount: 15_000_000, currency: "GBP" }],
  ["article filler", "Brindle Bio raises a £3m seed round", { company: "Brindle Bio", round: "seed", amount: 3_000_000, currency: "GBP" }],
  ["additional filler", "Quillfeather raises an additional $4m", { company: "Quillfeather", amount: 4_000_000, currency: "USD" }],
  ["co-led", "Kestrel Health raises £10m Series A co-led by Sample Capital and Fernhill Partners", { company: "Kestrel Health", round: "series-a", amount: 10_000_000, currency: "GBP", leadInvestor: "Sample Capital" }],
  ["lead investor ends at comma", "Larkspur Labs raises $8m seed led by Copperline Capital, with angels", { company: "Larkspur Labs", round: "seed", amount: 8_000_000, currency: "USD", leadInvestor: "Copperline Capital" }],
  ["label prefix", "Exclusive: Mossgate Pay secures $30m Series C", { company: "Mossgate Pay", round: "series-c", amount: 30_000_000, currency: "USD" }],
  ["based-in prefix", "Oxford-based Tidewell raises £2m", { company: "Tidewell", amount: 2_000_000, currency: "GBP" }],
  ["descriptor prefix", "Fintech startup Harrow Robotics raises $6m seed", { company: "Harrow Robotics", round: "seed", amount: 6_000_000, currency: "USD" }],
  ["lowercase headline", "pinecrest energy raises £3m seed", { company: "pinecrest energy", round: "seed", amount: 3_000_000, currency: "GBP" }],
  ["mn suffix", "Brindle Bio raises €7mn Series A", { company: "Brindle Bio", round: "series-a", amount: 7_000_000, currency: "EUR" }],
  ["trailing source name", "Quillfeather raises £4m seed - Example Daily", { company: "Quillfeather", round: "seed", amount: 4_000_000, currency: "GBP" }],
  ["investor leads, funding wording", "Sample Capital leads £12m funding round in Tidewell", { company: "Tidewell", amount: 12_000_000, currency: "GBP", leadInvestor: "Sample Capital" }],
  ["growth funding", "Kestrel Health secures £40m growth funding", { company: "Kestrel Health", round: "growth", amount: 40_000_000, currency: "GBP" }],
];

const negatives: [string, string][] = [
  ["raises prices", "Kestrel Health raises prices for the third time"],
  ["raises concerns", "Regulator raises concerns over Larkspur Labs"],
  ["raises awareness", "Mossgate Pay raises awareness of fraud with new campaign"],
  ["raises salaries by an amount", "Tidewell raises salaries by £5,000 for all staff"],
  ["raises a small sum", "Harrow Robotics raises £5 prices on lunch"],
  ["raises the bar", "Pinecrest Energy raises the bar for heat pumps"],
  ["raises seed prices", "Brindle Bio raises seed prices again"],
  ["acquisition", "Quillfeather acquires Tidewell for £20m"],
  ["acquisition of", "Kestrel Health completes £30m acquisition of Mossgate Pay"],
  ["layoffs", "Larkspur Labs lays off 40 staff after missing targets"],
  ["layoffs with amount", "Harrow Robotics cuts 200 jobs, saves £10m"],
  ["failed to raise", "Pinecrest Energy fails to raise £5m and enters administration"],
  ["seeks to raise", "Brindle Bio seeks to raise £10m"],
  ["plans to raise", "Quillfeather plans to raise $20m next year"],
  ["to raise (future)", "Kestrel Health to raise £5m seed"],
  ["will raise", "Larkspur Labs will raise $4m in the spring"],
  ["is raising (in progress)", "Mossgate Pay is raising £3m"],
  ["lands a contract", "Tidewell lands £5m NHS contract"],
  ["bags an order", "Harrow Robotics bags $3M order from distributor"],
  ["secures a contract", "Pinecrest Energy secures £2m council contract"],
  ["fined", "Brindle Bio fined £1m by regulator"],
  ["wins damages", "Quillfeather secures £250k damages in court case"],
  ["charity", "Kestrel Health raises £10k for local charity"],
  ["other dollar currency", "Larkspur Labs raises A$5m seed"],
  ["amount below plausible", "Mossgate Pay raises £4"],
  ["no verb", "Tidewell: the seed of a new idea"],
  ["revenue headline", "Harrow Robotics reports £5m revenue for the year"],
  ["loss headline", "Pinecrest Energy posts £3m loss"],
  ["empty", ""],
  ["whitespace only", "   "],
  ["investor leads without round", "Fernhill Partners leads the market in small cap funds"],
  ["leads with amount but no target", "Sample Capital leads £3m of new hires"],
  ["closes a deal", "Brindle Bio closes £2m deal with supplier"],
  ["closes the office", "Quillfeather closes London office, 20 jobs at risk"],
  ["gets a fine", "Kestrel Health gets £1m fine"],
  ["seed as a word elsewhere", "Larkspur Labs raises seed potatoes for charity sale"],
];

describe("parseFundingHeadline: funding headlines", () => {
  it.each(positives)("%s", (_name, headline, expected) => {
    expect(parseFundingHeadline(headline)).toStrictEqual(expected);
  });
});

describe("parseFundingHeadline: headlines that are not funding", () => {
  it.each(negatives)("%s", (_name, headline) => {
    expect(parseFundingHeadline(headline)).toBeNull();
  });
});

describe("parseFundingHeadline: summary", () => {
  it("fills a missing round and lead investor from the summary", () => {
    const got = parseFundingHeadline(
      "Tidewell raises £3m",
      "The Oxford company closed a seed round led by Example Ventures, with two angels joining.",
    );
    expect(got).toStrictEqual({ company: "Tidewell", round: "seed", amount: 3_000_000, currency: "GBP", leadInvestor: "Example Ventures" });
  });
  it("fills a missing amount from the summary when the headline names a round", () => {
    const got = parseFundingHeadline("Tidewell raises seed round", "Tidewell has raised £2.5m to hire engineers.");
    expect(got).toStrictEqual({ company: "Tidewell", round: "seed", amount: 2_500_000, currency: "GBP" });
  });
  it("never overrides what the headline says", () => {
    const got = parseFundingHeadline("Tidewell raises £3m seed", "It follows a $10m Series A round led by Sample Capital.");
    expect(got?.round).toBe("seed");
    expect(got?.amount).toBe(3_000_000);
    expect(got?.currency).toBe("GBP");
  });
  it("does not turn a non-funding headline into funding because the summary mentions money", () => {
    expect(parseFundingHeadline("Tidewell raises prices", "Investors put in £5m last year, a Series A round.")).toBeNull();
  });
});

describe("organisationFromHeadline", () => {
  it.each([
    ["Kestrel Health raises £4m seed", "Kestrel Health"],
    ["Larkspur Labs opens a new office in Leeds", "Larkspur Labs"],
    ["Mossgate Pay: now hiring in London", "Mossgate Pay"],
    ["Tidewell is hiring a data lead", "Tidewell"],
    ["Brindle Bio, based in Oxford, launches a trial", "Brindle Bio"],
    ["a quiet week in the markets", "a quiet week in the markets"],
  ])("%s", (headline, org) => {
    expect(organisationFromHeadline(headline)).toBe(org);
  });
});

function ctx(routes: Parameters<typeof fakeHttp>[0], now = "2026-12-09T08:00:00.000Z"): RunContext & { http: ReturnType<typeof fakeHttp> } {
  return { now: () => new Date(now), http: fakeHttp(routes), log: () => {} };
}

const FEED_URL = "https://news.funding.example/feed.xml";
const entries = [
  { id: "1", title: "Kestrel Health raises £4m seed led by Example Ventures", link: "https://news.funding.example/kestrel", summary: "<p>Digital clinics for <b>diabetes</b> care.</p>", published: "2026-12-08T09:00:00.000Z" },
  { id: "2", title: "Larkspur Labs raises $12M Series A", link: "https://news.funding.example/larkspur", summary: "Machine learning for logistics.", published: "2026-12-07T09:00:00.000Z" },
  { id: "3", title: "Tidewell raises prices", link: "https://news.funding.example/tidewell", summary: "", published: "2026-12-08T10:00:00.000Z" },
  { id: "4", title: "Mossgate Pay secures €2.5 million in pre-seed funding", link: "https://news.funding.example/mossgate", summary: "Payments for sole traders.", published: "2026-11-20T09:00:00.000Z" },
  { id: "5", title: "Harrow Robotics lands £800k", link: "https://news.funding.example/harrow", summary: "Warehouse robots." },
];
const body = renderFeed(entries, { title: "Funding news", link: "https://news.funding.example/" });

describe("fetchFundingSignals", () => {
  const since = new Date("2026-12-01T00:00:00.000Z");

  it("emits signals for funding headlines at or after since, none for the rest", async () => {
    const c = ctx({ [FEED_URL]: { body } });
    const r = await fetchFundingSignals(FEED_URL, { ctx: c, sourceId: "funding-demo", since, keywords: [] });
    expect(r.items).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.signals.map((s) => s.company)).toEqual(["Kestrel Health", "Larkspur Labs", "Harrow Robotics"]);
    const first = r.signals[0]!;
    expect(first).toMatchObject({
      kind: "funding",
      headline: "Kestrel Health raises £4m seed led by Example Ventures",
      url: "https://news.funding.example/kestrel",
      sourceId: "funding-demo",
      at: "2026-12-08T09:00:00.000Z",
      details: { round: "seed", amount: 4_000_000, currency: "GBP", leadInvestor: "Example Ventures" },
    });
  });

  it("keeps undated entries and stamps them with the run clock", async () => {
    const c = ctx({ [FEED_URL]: { body } });
    const r = await fetchFundingSignals(FEED_URL, { ctx: c, sourceId: "s", since, keywords: [] });
    expect(r.signals.find((s) => s.company === "Harrow Robotics")?.at).toBe("2026-12-09T08:00:00.000Z");
  });

  it("gives the same id for the same url on every run", async () => {
    const a = await fetchFundingSignals(FEED_URL, { ctx: ctx({ [FEED_URL]: { body } }), sourceId: "s", since, keywords: [] });
    const b = await fetchFundingSignals(FEED_URL, { ctx: ctx({ [FEED_URL]: { body } }, "2027-01-01T00:00:00.000Z"), sourceId: "other", since, keywords: [] });
    expect(a.signals.map((s) => s.id)).toEqual(b.signals.map((s) => s.id));
    expect(new Set(a.signals.map((s) => s.id)).size).toBe(a.signals.length);
    expect(a.signals[0]!.id).toMatch(/^funding-[0-9a-f]{16}$/);
  });

  it("filters by keyword on title and summary, case-insensitively and on word boundaries", async () => {
    const c = ctx({ [FEED_URL]: { body } });
    const byTitle = await fetchFundingSignals(FEED_URL, { ctx: c, sourceId: "s", since, keywords: ["KESTREL"] });
    expect(byTitle.signals.map((s) => s.company)).toEqual(["Kestrel Health"]);
    const bySummary = await fetchFundingSignals(FEED_URL, { ctx: c, sourceId: "s", since, keywords: ["machine learning", "robots"] });
    expect(bySummary.signals.map((s) => s.company)).toEqual(["Larkspur Labs", "Harrow Robotics"]);
    const partialWord = await fetchFundingSignals(FEED_URL, { ctx: c, sourceId: "s", since, keywords: ["diabet"] });
    expect(partialWord.signals).toEqual([]);
  });

  it("treats keywords as literal text, not patterns", async () => {
    const c = ctx({ [FEED_URL]: { body } });
    const r = await fetchFundingSignals(FEED_URL, { ctx: c, sourceId: "s", since, keywords: [".*", "(", "[a-z]+"] });
    expect(r.signals).toEqual([]);
    expect(r.warnings).toEqual([]);
  });

  it("warns instead of throwing on HTTP errors, bad XML and network failures", async () => {
    const notFound = await fetchFundingSignals(FEED_URL, { ctx: ctx({}), sourceId: "s", since, keywords: [] });
    expect(notFound.signals).toEqual([]);
    expect(notFound.warnings[0]).toContain("HTTP 404");
    const junk = await fetchFundingSignals(FEED_URL, { ctx: ctx({ [FEED_URL]: { body: "not xml" } }), sourceId: "s", since, keywords: [] });
    expect(junk.warnings[0]).toContain("not XML");
    const throwing: RunContext = {
      now: () => new Date(),
      log: () => {},
      http: { request: () => Promise.reject(new Error("socket hang up")) },
    };
    const down = await fetchFundingSignals(FEED_URL, { ctx: throwing, sourceId: "s", since, keywords: [] });
    expect(down.warnings[0]).toContain("socket hang up");
  });
});

describe("fetchFundingSignals in investors mode", () => {
  it("turns rounds with a named lead investor into investor leads and skips the rest", async () => {
    const { fakeHttp } = await import("../../src/http/index.ts");
    const { fetchFundingSignals } = await import("../../src/sources/rss/funding.ts");
    const body = [
      "<rss><channel>",
      "<item><title>Hollowbrook Ventures leads £2m seed in Fernhollow Health</title><link>https://n.example/a</link><description>Digital health.</description><pubDate>Tue, 08 Dec 2026 09:00:00 GMT</pubDate></item>",
      "<item><title>Larkspur Labs raises £1m pre-seed</title><link>https://n.example/b</link><pubDate>Tue, 08 Dec 2026 10:00:00 GMT</pubDate></item>",
      "</channel></rss>",
    ].join("");
    const ctx = { now: () => new Date("2026-12-09T08:00:00Z"), http: fakeHttp({ "https://n.example/feed": { body } }), log: () => {} };
    const r = await fetchFundingSignals("https://n.example/feed", { ctx, sourceId: "news", since: new Date("2026-12-01T00:00:00Z"), keywords: [], emit: "investors" });
    expect(r.signals).toEqual([]);
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ title: "Hollowbrook Ventures leads £2m seed in Fernhollow Health", company: "Hollowbrook Ventures", description: "Digital health." });
    expect(r.items[0]?.extra).toMatchObject({ startup: "Fernhollow Health", round: "seed" });
  });
});
