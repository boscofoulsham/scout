import { readFileSync } from "node:fs";
import { fakeHttp } from "../../src/http/index.ts";
import type { RunContext } from "../../src/types.ts";
import { ATS_ENDPOINTS } from "../../src/sources/ats/endpoints.ts";
import type { BoardAts } from "../../src/sources/ats/endpoints.ts";

export const NOW = new Date("2026-12-09T09:00:00.000Z");

export function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/watchlist/${name}`, import.meta.url), "utf8");
}

/** Minimal valid body for each vendor's list endpoint. */
export const VALID_BODY: Record<BoardAts, string> = {
  ashby: JSON.stringify({ apiVersion: "1", jobs: [] }),
  greenhouse: JSON.stringify({ jobs: [{ id: 1, title: "Analyst" }], meta: { total: 1 } }),
  workable: JSON.stringify({ name: "Demo", jobs: [] }),
  recruitee: JSON.stringify({ offers: [] }),
  lever: JSON.stringify([{ id: "a1", text: "Analyst" }]),
  personio: `<?xml version="1.0" encoding="UTF-8"?><workzag-jobs><position><id>1</id></position></workzag-jobs>`,
  teamtailor: `<?xml version="1.0"?><rss version="2.0"><channel><title>Jobs</title></channel></rss>`,
};

export function listUrl(ats: BoardAts, board: string): string {
  return ATS_ENDPOINTS[ats].listUrl(board);
}

/** A valid board route for the fake client. */
export function board(ats: BoardAts, id: string): Record<string, { body: string }> {
  return { [listUrl(ats, id)]: { body: VALID_BODY[ats] } };
}

export function html(url: string, body: string): Record<string, { body: string; headers: Record<string, string> }> {
  return { [url]: { body, headers: { "content-type": "text/html" } } };
}

export function makeCtx(routes: Parameters<typeof fakeHttp>[0] = {}): RunContext & { http: ReturnType<typeof fakeHttp>; logs: string[] } {
  const logs: string[] = [];
  return { now: () => NOW, http: fakeHttp(routes), log: (l) => logs.push(l), logs };
}
