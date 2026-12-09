#!/usr/bin/env node
// Builds the recorded HTTP fixtures that let every example pipeline run with --replay and no network.
// The postings come from the labelled fictional dataset (evals/data/<pipeline>/*.jsonl): each item is
// rendered back into the response format of the source it claims to come from (an Ashby board, an
// RSS feed and so on), so the replayed run exercises the real parsers, dedupe and scoring.
//
//   node scripts/make-demo-fixtures.ts            rewrite examples/*/fixtures
//   node scripts/make-demo-fixtures.ts --check    exit 1 if the fixtures on disk are out of date

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadPipeline } from "../src/config/load.ts";
import type { SourceConfig } from "../src/config/schema.ts";
import { fixtureKey, type Fixture } from "../src/http/index.ts";
import { ATS_ENDPOINTS, type BoardAts } from "../src/sources/ats/endpoints.ts";
import { renderAtsResponse } from "../src/sources/ats/render.ts";
import type { FeedEntry } from "../src/sources/rss/index.ts";
import { renderFeed } from "../src/sources/rss/render.ts";
import type { HttpResponse, RawItem } from "../src/types.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const DEMO_PIPELINES = ["jobs", "sales-prospects", "fundraising", "partnerships"] as const;
const RECORDED_AT = "2026-12-09T06:00:00.000Z";

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function readItems(name: string): RawItem[] {
  const items: RawItem[] = [];
  for (const split of ["dev", "test"]) {
    const file = join(root, "evals", "data", name, `${split}.jsonl`);
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split("\n")) {
      if (line.trim()) items.push((JSON.parse(line) as { item: RawItem }).item);
    }
  }
  return items;
}

function respond(url: string, body: string, contentType: string): Fixture {
  const response: HttpResponse = { status: 200, headers: { "content-type": contentType }, body, url };
  return { request: { method: "GET", url }, response, recordedAt: RECORDED_AT };
}

function postingPage(item: RawItem): Fixture {
  const body = `<!doctype html><html><head><title>${esc(item.title)}</title></head><body><h1>${esc(item.title)}</h1><p>${esc(item.company)}</p><p>${esc(item.description ?? "")}</p></body></html>`;
  return respond(item.url, body, "text/html; charset=utf-8");
}

function feedEntries(items: RawItem[], kind: "role" | "company" | "funding", fixedCompany?: string): FeedEntry[] {
  return items.map((i) => ({
    id: i.externalId ?? i.url,
    // Role feeds usually name the company in the title; scout parses it back out.
    title: kind === "role" && !fixedCompany ? `${i.title} at ${i.company}` : i.title,
    link: i.url,
    summary: i.description ?? "",
    ...(i.postedAt ? { published: i.postedAt } : {}),
  }));
}

export function buildFixtures(name: string): Fixture[] {
  const { pipeline } = loadPipeline(join(root, "examples", name, "pipeline.yml"));
  const items = readItems(name);
  const fixtures: Fixture[] = [];
  const bySource = new Map<string, RawItem[]>();
  for (const i of items) bySource.set(i.sourceId, [...(bySource.get(i.sourceId) ?? []), i]);

  for (const src of pipeline.sources as SourceConfig[]) {
    const mine = bySource.get(src.id) ?? [];
    switch (src.type) {
      case "watchlist":
        for (const w of pipeline.watchlist) {
          if (!w.ats || w.ats === "careers-page" || !w.board) continue;
          const ats = w.ats as BoardAts;
          const posts = mine.filter((i) => i.company === w.name);
          const url = ATS_ENDPOINTS[ats].listUrl(w.board);
          fixtures.push(respond(url, renderAtsResponse(ats, w.board, posts), ATS_ENDPOINTS[ats].format === "json" ? "application/json" : "application/xml"));
        }
        break;
      case "ashby":
      case "lever":
      case "greenhouse":
      case "workable":
      case "teamtailor":
      case "recruitee":
      case "personio": {
        const url = ATS_ENDPOINTS[src.type].listUrl(src.board);
        fixtures.push(respond(url, renderAtsResponse(src.type, src.board, mine), ATS_ENDPOINTS[src.type].format === "json" ? "application/json" : "application/xml"));
        break;
      }
      case "rss":
      case "funding-rss": {
        const kind = src.type === "funding-rss" ? "funding" : src.item_kind;
        const xml = renderFeed(feedEntries(mine, kind, src.type === "rss" ? src.company : undefined), { title: src.id, link: src.url });
        fixtures.push(respond(src.url, xml, "application/rss+xml"));
        for (const i of mine) fixtures.push(postingPage(i));
        break;
      }
      case "csv":
      case "json":
      case "careers-page":
        // Import files live next to the pipeline; careers pages are not used by the examples.
        for (const i of mine) fixtures.push(postingPage(i));
        break;
    }
  }
  return fixtures;
}

function serialise(f: Fixture): string {
  return JSON.stringify(f, null, 2) + "\n";
}

function main(): number {
  const check = process.argv.includes("--check");
  let stale = 0;
  for (const name of DEMO_PIPELINES) {
    const dir = join(root, "examples", name, "fixtures");
    const wanted = new Map(buildFixtures(name).map((f) => [`${fixtureKey(f.request as { url: string })}.json`, serialise(f)]));
    if (check) {
      const have = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")) : [];
      const same = have.length === wanted.size && have.every((f) => wanted.get(f) === readFileSync(join(dir, f), "utf8"));
      if (!same) {
        console.log(`${name}: fixtures are out of date; run node scripts/make-demo-fixtures.ts`);
        stale++;
      }
      continue;
    }
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    for (const [file, text] of wanted) writeFileSync(join(dir, file), text);
    console.log(`${name}: ${wanted.size} fixtures`);
  }
  return stale ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main();
