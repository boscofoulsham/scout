import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { RawItem, RunContext } from "../../src/types.ts";
import { fakeHttp } from "../../src/http/index.ts";

export const FETCHED_AT = "2026-12-09T08:00:00.000Z";

export function fixture(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../fixtures/ats/${name}`, import.meta.url)), "utf8");
}

export function metaFor(board: string, company: string) {
  return { board, company, sourceId: `${board}-src`, fetchedAt: FETCHED_AT };
}

export function ctxWith(http: ReturnType<typeof fakeHttp>): RunContext {
  return { http, now: () => new Date(FETCHED_AT), log: () => {} };
}

/** The fields the brief promises survive parse(render(items)). */
export function roundTripFields(it: RawItem) {
  return {
    title: it.title,
    url: it.url,
    externalId: it.externalId,
    location: it.location,
    description: it.description,
    postedAt: it.postedAt,
  };
}
