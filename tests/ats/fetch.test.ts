import { describe, expect, it } from "vitest";
import { fetchAtsBoard, MAX_PAGES } from "../../src/sources/ats/index.ts";
import { renderAtsResponse } from "../../src/sources/ats/render.ts";
import { MAX_POSTINGS } from "../../src/sources/ats/shared.ts";
import { ATS_ENDPOINTS, BOARD_ATS } from "../../src/sources/ats/endpoints.ts";
import type { BoardAts } from "../../src/sources/ats/endpoints.ts";
import { fakeHttp } from "../../src/http/index.ts";
import type { RawItem } from "../../src/types.ts";
import { ctxWith, fixture, FETCHED_AT } from "./helpers.ts";

const CASES: Array<{ type: BoardAts; board: string; file: string; count: number }> = [
  { type: "ashby", board: "kestrelhealth-demo", file: "ashby.json", count: 2 },
  { type: "lever", board: "larkspurpay-demo", file: "lever.json", count: 2 },
  { type: "greenhouse", board: "orchardlabs-demo", file: "greenhouse.json", count: 2 },
  { type: "workable", board: "fernhill-demo", file: "workable.json", count: 2 },
  { type: "recruitee", board: "willowbrookcare-demo", file: "recruitee.json", count: 2 },
  { type: "personio", board: "birchfield-demo", file: "personio.xml", count: 2 },
  { type: "teamtailor", board: "harbourlight-demo", file: "teamtailor.xml", count: 2 },
];

it("covers every supported vendor", () => {
  expect(CASES.map((c) => c.type).sort()).toEqual([...BOARD_ATS].sort());
});

describe.each(CASES)("fetchAtsBoard $type", ({ type, board, file, count }) => {
  const url = ATS_ENDPOINTS[type].listUrl(board);
  const run = (route: { status?: number; body: string }) => {
    const http = fakeHttp({ [url]: route });
    return fetchAtsBoard(type, board, "Demo Co", { ctx: ctxWith(http), sourceId: "demo-src" }).then((r) => ({ r, http }));
  };

  it("returns items for a 200, with no signals or warnings", async () => {
    const { r, http } = await run({ body: fixture(file) });
    expect(r.items).toHaveLength(count);
    expect(r.signals).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.items.every((i) => i.company === "Demo Co" && i.sourceId === "demo-src" && i.sourceType === type)).toBe(true);
    expect(r.items.every((i) => i.fetchedAt === FETCHED_AT)).toBe(true);
    expect(http.calls.map((c) => c.url)).toEqual([url]);
  });
  it("warns about a missing board on 404", async () => {
    const { r } = await run({ status: 404, body: "" });
    expect(r.items).toEqual([]);
    expect(r.warnings).toEqual([`demo-src: board ${board} not found on ${type}`]);
  });
  it("warns with the status on a 500", async () => {
    const { r } = await run({ status: 500, body: "oops" });
    expect(r.items).toEqual([]);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain("HTTP 500");
  });
  it("warns instead of throwing on a malformed body", async () => {
    const { r } = await run({ body: "{ not json <unclosed" });
    expect(r.items).toEqual([]);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain("could not be read");
  });
});

describe("fetchAtsBoard failures", () => {
  it("returns a warning when the request itself fails", async () => {
    const http = {
      async request(): Promise<never> {
        throw new Error("socket hang up");
      },
    };
    const r = await fetchAtsBoard("lever", "x-demo", "X", { ctx: { http, now: () => new Date(FETCHED_AT), log: () => {} }, sourceId: "s" });
    expect(r.items).toEqual([]);
    expect(r.warnings[0]).toContain("socket hang up");
  });
  it("treats an HTML error page served with 200 as a malformed body", async () => {
    const url = ATS_ENDPOINTS.personio.listUrl("x-demo");
    const http = fakeHttp({ [url]: { body: "<html><body>Maintenance" } });
    const r = await fetchAtsBoard("personio", "x-demo", "X", { ctx: ctxWith(http), sourceId: "s" });
    expect(r.items).toEqual([]);
    expect(r.warnings).toHaveLength(1);
  });
  it("percent-encodes odd board ids in the request URL", async () => {
    const url = ATS_ENDPOINTS.ashby.listUrl("a b/c");
    expect(url).toContain("a%20b%2Fc");
    const http = fakeHttp({ [url]: { body: '{"jobs":[]}' } });
    const r = await fetchAtsBoard("ashby", "a b/c", "X", { ctx: ctxWith(http), sourceId: "s" });
    expect(r.warnings).toEqual([]);
  });
});

/** A minimal posting for building large boards. */
function posting(type: BoardAts, board: string, n: number): RawItem {
  return {
    sourceId: "s",
    sourceType: type,
    externalId: String(n),
    url: `https://jobs.example/${board}/${n}`,
    title: `Role ${n}`,
    company: "X",
    fetchedAt: FETCHED_AT,
  };
}

const postings = (type: BoardAts, board: string, from: number, count: number): RawItem[] =>
  Array.from({ length: count }, (_, i) => posting(type, board, from + i));

describe("fetchAtsBoard on boards too large to read in one go", () => {
  it("reads the first MAX_POSTINGS of an oversized board and marks the result partial with a warning", async () => {
    const url = ATS_ENDPOINTS.ashby.listUrl("big-demo");
    const http = fakeHttp({ [url]: { body: renderAtsResponse("ashby", "big-demo", postings("ashby", "big-demo", 1, MAX_POSTINGS + 1)) } });
    const r = await fetchAtsBoard("ashby", "big-demo", "X", { ctx: ctxWith(http), sourceId: "s" });
    expect(r.items).toHaveLength(MAX_POSTINGS);
    expect(r.partial).toBe(true);
    expect(r.warnings).toEqual([
      `s: ashby board big-demo lists more than ${MAX_POSTINGS} postings; read the first ${MAX_POSTINGS}; postings missing from it are not treated as closed this run`,
    ]);
  });

  it("is not partial at exactly MAX_POSTINGS", async () => {
    const url = ATS_ENDPOINTS.lever.listUrl("full-demo");
    const http = fakeHttp({ [url]: { body: renderAtsResponse("lever", "full-demo", postings("lever", "full-demo", 1, MAX_POSTINGS)) } });
    const r = await fetchAtsBoard("lever", "full-demo", "X", { ctx: ctxWith(http), sourceId: "s" });
    expect(r.items).toHaveLength(MAX_POSTINGS);
    expect(r.partial).toBeUndefined();
    expect(r.warnings).toEqual([]);
  });
});

describe("fetchAtsBoard paging through a Teamtailor feed", () => {
  const board = "pages-demo";
  const paging = ATS_ENDPOINTS.teamtailor.paging!;
  const pageUrl = (offset: number) => (offset === 0 ? ATS_ENDPOINTS.teamtailor.listUrl(board) : paging.pageUrl(board, offset));
  const page = (from: number, count: number) => ({ body: renderAtsResponse("teamtailor", board, postings("teamtailor", board, from, count)) });
  const fetch = (http: ReturnType<typeof fakeHttp>) => fetchAtsBoard("teamtailor", board, "X", { ctx: ctxWith(http), sourceId: "s" });

  it("follows offset until a short page and returns every posting", async () => {
    const http = fakeHttp({ [pageUrl(0)]: page(1, 100), [pageUrl(100)]: page(101, 100), [pageUrl(200)]: page(201, 7) });
    const r = await fetch(http);
    expect(http.calls.map((c) => c.url)).toEqual([pageUrl(0), pageUrl(100), pageUrl(200)]);
    expect(pageUrl(100)).toBe(`https://${board}.teamtailor.com/jobs.rss?per_page=100&offset=100`);
    expect(r.items).toHaveLength(207);
    expect(new Set(r.items.map((i) => i.externalId)).size).toBe(207);
    expect(r.warnings).toEqual([]);
    expect(r.partial).toBeUndefined();
  });

  it("stops after one request when the first page is short", async () => {
    const http = fakeHttp({ [pageUrl(0)]: page(1, 99) });
    const r = await fetch(http);
    expect(http.calls).toHaveLength(1);
    expect(r.items).toHaveLength(99);
    expect(r.partial).toBeUndefined();
  });

  it("asks for the next page after a full one, and an empty next page ends the board cleanly", async () => {
    const http = fakeHttp({ [pageUrl(0)]: page(1, 100), [pageUrl(100)]: page(1, 0) });
    const r = await fetch(http);
    expect(r.items).toHaveLength(100);
    expect(r.warnings).toEqual([]);
    expect(r.partial).toBeUndefined();
  });

  it("keeps what it read and marks the board partial when a later page fails", async () => {
    const http = fakeHttp({ [pageUrl(0)]: page(1, 100), [pageUrl(100)]: { status: 503, body: "busy" } });
    const r = await fetch(http);
    expect(r.items).toHaveLength(100);
    expect(r.partial).toBe(true);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain("the page at offset 100 failed (teamtailor board pages-demo returned HTTP 503)");
  });

  it("marks the board partial when the feed ignores the offset and repeats a full page", async () => {
    const same = page(1, 100);
    const http = fakeHttp({ [pageUrl(0)]: same, [pageUrl(100)]: same });
    const r = await fetch(http);
    expect(http.calls).toHaveLength(2);
    expect(r.items).toHaveLength(100);
    expect(r.partial).toBe(true);
    expect(r.warnings[0]).toContain("gave no new postings at offset 100");
  });

  it("stops at MAX_PAGES full pages and marks the board partial", async () => {
    const routes: Record<string, { body: string }> = {};
    for (let p = 0; p <= MAX_PAGES; p++) routes[pageUrl(p * 100)] = page(p * 100 + 1, 100);
    const http = fakeHttp(routes);
    const r = await fetch(http);
    expect(http.calls).toHaveLength(MAX_PAGES);
    expect(r.items).toHaveLength(MAX_PAGES * 100);
    expect(r.partial).toBe(true);
    expect(r.warnings[0]).toContain(`has more than ${MAX_PAGES} pages of 100`);
  });
});
