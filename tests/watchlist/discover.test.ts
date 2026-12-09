import { describe, expect, it } from "vitest";
import { discoverBoard, slugGuesses } from "../../src/watchlist/index.ts";
import { board, fixture, html, listUrl, makeCtx } from "./helpers.ts";

const ENTRY = { name: "Kestrel Health", domain: "kestrelhealth.example" };

describe("discoverBoard from evidence", () => {
  it("detects from careersUrl without fetching the page, then verifies the board", async () => {
    const ctx = makeCtx(board("lever", "kestrel-demo"));
    const r = await discoverBoard({ ...ENTRY, careersUrl: "https://jobs.lever.co/kestrel-demo" }, ctx);
    expect(r).toMatchObject({ ats: "lever", board: "kestrel-demo" });
    expect(r?.tried).toEqual([listUrl("lever", "kestrel-demo")]);
  });

  it("fetches careersUrl when the URL itself says nothing", async () => {
    const url = "https://kestrelhealth.example/work-with-us";
    const ctx = makeCtx({ ...html(url, fixture("careers-greenhouse-embed.html")), ...board("greenhouse", "kestrel-demo") });
    const r = await discoverBoard({ ...ENTRY, careersUrl: url }, ctx);
    expect(r).toMatchObject({ ats: "greenhouse", board: "kestrel-demo" });
    expect(r?.tried).toEqual([url, listUrl("greenhouse", "kestrel-demo")]);
  });

  it("tries the domain pages in the documented order and stops at the first hit", async () => {
    const ctx = makeCtx({
      ...html("https://careers.kestrelhealth.example/", fixture("careers-ashby-iframe.html")),
      ...board("ashby", "kestrel-demo"),
    });
    const r = await discoverBoard(ENTRY, ctx);
    expect(r).toMatchObject({ ats: "ashby", board: "kestrel-demo" });
    expect(r?.tried).toEqual([
      "https://kestrelhealth.example/careers",
      "https://kestrelhealth.example/jobs",
      "https://careers.kestrelhealth.example/",
      listUrl("ashby", "kestrel-demo"),
    ]);
  });

  it("detects a board from the final URL after a redirect", async () => {
    const ctx = makeCtx({
      "https://kestrelhealth.example/careers": { body: "<html></html>", url: "https://jobs.lever.co/kestrel-demo" },
      ...board("lever", "kestrel-demo"),
    });
    expect(await discoverBoard(ENTRY, ctx)).toMatchObject({ ats: "lever", board: "kestrel-demo" });
  });

  it("keeps looking when a linked board is stale (404), and uses the next one on the page", async () => {
    const page = '<a href="https://jobs.lever.co/old-demo">old</a><a href="https://jobs.ashbyhq.com/new-demo">new</a>';
    const ctx = makeCtx({ ...html("https://kestrelhealth.example/careers", page), ...board("ashby", "new-demo") });
    const r = await discoverBoard(ENTRY, ctx);
    expect(r).toMatchObject({ ats: "ashby", board: "new-demo" });
    expect(r?.tried).toContain(listUrl("lever", "old-demo"));
  });

  it("moves on to later pages when the only linked board is stale", async () => {
    const ctx = makeCtx({
      ...html("https://kestrelhealth.example/careers", '<a href="https://jobs.lever.co/old-demo">old</a>'),
      ...html("https://kestrelhealth.example/jobs", fixture("careers-ashby-iframe.html")),
      ...board("ashby", "kestrel-demo"),
    });
    expect(await discoverBoard(ENTRY, ctx)).toMatchObject({ ats: "ashby", board: "kestrel-demo" });
  });

  it("does not test the same board twice", async () => {
    const page = '<a href="https://jobs.lever.co/old-demo">a</a>';
    const ctx = makeCtx({
      ...html("https://kestrelhealth.example/careers", page),
      ...html("https://kestrelhealth.example/jobs", page),
    });
    await discoverBoard({ name: "Kestrel", domain: "kestrelhealth.example" }, ctx);
    expect(ctx.http.calls.filter((c) => c.url === listUrl("lever", "old-demo"))).toHaveLength(1);
  });

  it("swallows network errors per candidate", async () => {
    const ctx = makeCtx({ ...html("https://kestrelhealth.example/jobs", fixture("careers-lever-link.html")), ...board("lever", "kestrel-demo") });
    const http = ctx.http;
    ctx.http = {
      ...http,
      request: async (req) => {
        if (req.url === "https://kestrelhealth.example/careers") throw new Error("ECONNRESET");
        return http.request(req);
      },
    } as typeof ctx.http;
    expect(await discoverBoard(ENTRY, ctx)).toMatchObject({ ats: "lever", board: "kestrel-demo" });
  });
});

describe("discoverBoard guesses", () => {
  it("derives slugs from the name and domain, most specific first", () => {
    expect(slugGuesses("Kestrel Health", "kestrelhealth.example")).toEqual(["kestrelhealth", "kestrel-health", "kestrel"]);
    expect(slugGuesses("Kestrel Health Ltd.", undefined)).toEqual(["kestrelhealth", "kestrel-health", "kestrel"]);
    expect(slugGuesses("Io", "io.example")).toEqual([]);
    // Brand words stay in a guess; only the legal form goes.
    expect(slugGuesses("Heron Labs B.V.", undefined)).toEqual(["heronlabs", "heron-labs", "heron"]);
  });

  it("accepts a guess only when the endpoint returns 200 and a valid board", async () => {
    const ctx = makeCtx(board("recruitee", "kestrel-health"));
    const r = await discoverBoard(ENTRY, ctx);
    expect(r).toMatchObject({ ats: "recruitee", board: "kestrel-health" });
    // Own site pages come first, guesses after.
    expect(r!.tried.slice(0, 5)).toEqual([
      "https://kestrelhealth.example/careers",
      "https://kestrelhealth.example/jobs",
      "https://careers.kestrelhealth.example/",
      "https://jobs.kestrelhealth.example/",
      "https://kestrelhealth.example/",
    ]);
    expect(r!.tried[5]).toBe(listUrl("ashby", "kestrelhealth"));
  });

  it("rejects a guess that 404s", async () => {
    expect(await discoverBoard(ENTRY, makeCtx())).toBeNull();
  });

  it("rejects a guess that returns 200 with an HTML error page", async () => {
    const ctx = makeCtx({
      [listUrl("ashby", "kestrelhealth")]: { body: fixture("error-page.html") },
      [listUrl("lever", "kestrelhealth")]: { body: fixture("error-page.html") },
      [listUrl("personio", "kestrelhealth")]: { body: fixture("error-page.html") },
      [listUrl("teamtailor", "kestrelhealth")]: { body: fixture("error-page.html") },
    });
    expect(await discoverBoard(ENTRY, ctx)).toBeNull();
  });

  it("rejects 200 JSON that is not that vendor's shape (Lever error object, wrong key)", async () => {
    const ctx = makeCtx({
      [listUrl("lever", "kestrelhealth")]: { body: '{"ok":false,"error":"Document not found"}' },
      [listUrl("ashby", "kestrelhealth")]: { body: '{"offers":[]}' },
      [listUrl("recruitee", "kestrelhealth")]: { body: '{"jobs":[]}' },
    });
    expect(await discoverBoard(ENTRY, ctx)).toBeNull();
  });

  it("rejects a non-200 status even when the body looks valid", async () => {
    const ctx = makeCtx({ [listUrl("lever", "kestrelhealth")]: { status: 202, body: "[]" } });
    expect(await discoverBoard(ENTRY, ctx)).toBeNull();
  });
});

describe("discoverBoard careers-page fallback", () => {
  it("returns careers-page when the page has schema.org JobPosting JSON-LD", async () => {
    const ctx = makeCtx(html("https://kestrelhealth.example/careers", fixture("careers-jsonld.html")));
    const r = await discoverBoard(ENTRY, ctx);
    expect(r).toMatchObject({ ats: "careers-page", careersUrl: "https://kestrelhealth.example/careers" });
    expect(r?.board).toBeUndefined();
  });

  it("returns careers-page when the page has several job links", async () => {
    const ctx = makeCtx(html("https://kestrelhealth.example/jobs", fixture("careers-joblinks.html")));
    expect(await discoverBoard(ENTRY, ctx)).toMatchObject({ ats: "careers-page", careersUrl: "https://kestrelhealth.example/jobs" });
  });

  it("uses the given careersUrl for the fallback", async () => {
    const url = "https://kestrelhealth.example/work";
    const ctx = makeCtx(html(url, fixture("careers-jsonld.html")));
    expect(await discoverBoard({ name: "Kestrel Health", careersUrl: url }, ctx)).toMatchObject({ ats: "careers-page", careersUrl: url });
  });

  it("prefers a verified board over the fallback, and tries guesses before falling back", async () => {
    const ctx = makeCtx({
      ...html("https://kestrelhealth.example/careers", fixture("careers-jsonld.html")),
      ...board("workable", "kestrelhealth"),
    });
    expect(await discoverBoard(ENTRY, ctx)).toMatchObject({ ats: "workable", board: "kestrelhealth" });
  });

  it("ignores pages with too few job links and returns null", async () => {
    const ctx = makeCtx(html("https://kestrelhealth.example/careers", fixture("careers-plain.html")));
    expect(await discoverBoard(ENTRY, ctx)).toBeNull();
  });

  it("returns null with nothing to go on but a name", async () => {
    const ctx = makeCtx();
    expect(await discoverBoard({ name: "Kestrel Health" }, ctx)).toBeNull();
    expect(ctx.http.calls.every((c) => c.url.includes("kestrel"))).toBe(true);
  });
});

describe("discoverBoard request cap", () => {
  it("stops at the default of 20 requests and records every URL tried", async () => {
    const ctx = makeCtx();
    const r = await discoverBoard(ENTRY, ctx);
    expect(r).toBeNull();
    expect(ctx.http.calls).toHaveLength(20);
  });

  it("honours a custom cap and never goes over it, even mid-candidate", async () => {
    const ctx = makeCtx(html("https://kestrelhealth.example/careers", fixture("careers-lever-link.html")));
    const r = await discoverBoard(ENTRY, ctx, { maxRequests: 2 });
    expect(r).toBeNull();
    expect(ctx.http.calls.map((c) => c.url)).toEqual([
      "https://kestrelhealth.example/careers",
      listUrl("lever", "kestrel-demo"),
    ]);
  });

  it("reports the URLs tried in order", async () => {
    const ctx = makeCtx(board("personio", "kestrelhealth"));
    const r = await discoverBoard(ENTRY, ctx);
    expect(r?.tried[r.tried.length - 1]).toBe(listUrl("personio", "kestrelhealth"));
    expect(r?.tried).toEqual(ctx.http.calls.map((c) => c.url));
  });
});

describe("discoverBoard input hygiene", () => {
  it("skips an implausible domain instead of building URLs from it", async () => {
    const ctx = makeCtx();
    await discoverBoard({ name: "Kestrel Health", domain: "evil.example/path?x=1 #" }, ctx);
    expect(ctx.http.calls.every((c) => !c.url.includes("evil.example"))).toBe(true);
  });
});
