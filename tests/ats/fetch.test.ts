import { describe, expect, it } from "vitest";
import { fetchAtsBoard } from "../../src/sources/ats/index.ts";
import { ATS_ENDPOINTS, BOARD_ATS } from "../../src/sources/ats/endpoints.ts";
import type { BoardAts } from "../../src/sources/ats/endpoints.ts";
import { fakeHttp } from "../../src/http/index.ts";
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
