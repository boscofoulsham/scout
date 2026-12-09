// Tests for the template adapter. Copy this next to your adapter and keep the same four groups:
// parsing, hostile input, a render round trip, and a fetch that never throws.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { fakeHttp } from "../../src/http/index.ts";
import type { HttpClient, RawItem, RunContext } from "../../src/types.ts";
import { fetchPlankboard, parsePlankboard, plankboardUrl, renderPlankboard } from "./plankboard.ts";

const FETCHED_AT = "2026-12-09T08:00:00.000Z";
const BOARD = "ledgerlark-demo";
const meta = { board: BOARD, company: "Ledgerlark", sourceId: "ledgerlark-src", fetchedAt: FETCHED_AT };

const fixture = readFileSync(fileURLToPath(new URL("./fixtures/plankboard.json", import.meta.url)), "utf8");

function ctxWith(http: HttpClient): RunContext {
  return { http, now: () => new Date(FETCHED_AT), log: () => {} };
}

describe("parsePlankboard", () => {
  const { items, listed } = parsePlankboard(fixture, meta);

  it("keeps postings that have a title and a web link, and nothing else", () => {
    expect(items.map((i) => i.externalId)).toEqual(["pb-1001", "pb-1002"]);
  });

  it("reports how many postings the response listed, including the ones it left out", () => {
    expect(listed).toBe(4);
  });

  it("maps the core fields", () => {
    expect(items[0]).toMatchObject({
      sourceId: "ledgerlark-src",
      sourceType: "plankboard",
      url: "https://plankboard.example/ledgerlark-demo/pb-1001",
      title: "Operations Associate",
      company: "Ledgerlark",
      location: "London, United Kingdom",
      postedAt: "2026-11-18T09:30:00.000Z",
      fetchedAt: FETCHED_AT,
    });
  });

  it("turns the HTML description into plain text", () => {
    expect(items[0]?.description).toBe(
      "Run the weekly performance pack for a team of 12.\n\n- Own the metrics calendar\n- Chase owners & unblock them",
    );
  });

  it("collects team, remote and pay as source-specific extras", () => {
    expect(items[0]?.extra).toEqual({ team: "Operations", remote: false, compensation: "GBP 50,000-60,000 per year" });
    expect(items[1]?.extra).toEqual({ remote: true });
  });

  it("reads an empty board as no postings", () => {
    expect(parsePlankboard('{"roles":[]}', meta)).toEqual({ items: [], listed: 0 });
  });
});

describe("hostile input", () => {
  it("drops script content from descriptions", () => {
    const text = parsePlankboard(fixture, meta).items[1]?.description ?? "";
    expect(text).toBe("Work with the founders on hiring and pricing.");
  });

  it("refuses a link that is not http or https", () => {
    expect(parsePlankboard(fixture, meta).items.some((i) => i.url.startsWith("javascript:"))).toBe(false);
  });

  it("caps the number of postings read from one response", () => {
    const roles = Array.from({ length: 6000 }, (_, i) => ({ ref: `r${i}`, name: `Role ${i}`, link: `https://plankboard.example/x/${i}` }));
    const board = parsePlankboard(JSON.stringify({ roles }), meta);
    expect(board.items).toHaveLength(5000);
    expect(board.listed).toBe(6000);
  });

  it("throws on a body that is not the expected shape, so the caller can warn", () => {
    expect(() => parsePlankboard("<html>maintenance</html>", meta)).toThrow();
    expect(() => parsePlankboard('{"error":"nope"}', meta)).toThrow("roles array");
  });
});

describe("renderPlankboard", () => {
  it("round-trips the fields the pipeline relies on", () => {
    const { items } = parsePlankboard(fixture, meta);
    const again = parsePlankboard(renderPlankboard(items), meta).items;
    const key = (it: RawItem) => ({
      externalId: it.externalId,
      url: it.url,
      title: it.title,
      location: it.location,
      description: it.description,
      postedAt: it.postedAt,
      extra: it.extra,
    });
    expect(again.map(key)).toEqual(items.map(key));
  });
});

describe("fetchPlankboard", () => {
  const url = plankboardUrl(BOARD);
  const run = (route?: { status?: number; body: string }) =>
    fetchPlankboard(BOARD, "Ledgerlark", { ctx: ctxWith(fakeHttp(route ? { [url]: route } : {})), sourceId: "ledgerlark-src" });

  it("returns items and no warnings for a good board", async () => {
    const r = await run({ body: fixture });
    expect(r.items).toHaveLength(2);
    expect(r.warnings).toEqual([]);
  });

  it("warns, and does not throw, for a missing board", async () => {
    const r = await run();
    expect(r.items).toEqual([]);
    expect(r.warnings).toEqual([`ledgerlark-src: board ${BOARD} not found on plankboard`]);
  });

  it("warns for a server error", async () => {
    expect((await run({ status: 503, body: "" })).warnings[0]).toContain("HTTP 503");
  });

  it("warns for a body it cannot read", async () => {
    expect((await run({ body: "not json" })).warnings[0]).toContain("could not be read");
  });

  it("warns when the request itself fails", async () => {
    const http: HttpClient = { request: () => Promise.reject(new Error("socket hang up")) };
    const r = await fetchPlankboard(BOARD, "Ledgerlark", { ctx: ctxWith(http), sourceId: "s" });
    expect(r.warnings[0]).toContain("socket hang up");
  });
});
