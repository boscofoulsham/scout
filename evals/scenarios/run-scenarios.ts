// Multi-run scenario evals for the run loop: lookback after skipped or failed runs, closed-role
// detection, and cross-source duplicates. Each JSON file in this folder holds one category of cases;
// each case is a timeline of runs driven through runPipelineWith with the fakes in fakes.ts.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { runPipelineWith } from "../../src/run/index.ts";
import type { Lead, RunRecord, RunSummary } from "../../src/types.ts";
import { createFakes, loadedPipeline, memoryStore, scriptedHttp } from "../../tests/fixtures/run/fakes.ts";

const iso = z.string().refine((s) => !Number.isNaN(Date.parse(s)), "an ISO 8601 time");

const ItemSchema = z
  .object({
    /** Name used by expectations to point at this item's lead. */
    ref: z.string().min(1),
    url: z.string(),
    title: z.string(),
    company: z.string(),
    externalId: z.string().optional(),
    companyDomain: z.string().optional(),
    location: z.string().optional(),
    description: z.string().optional(),
    postedAt: z.string().optional(),
    sourceType: z.string().optional(),
  })
  .strict();

const SourceScriptSchema = z
  .object({ items: z.array(ItemSchema).optional(), warnings: z.array(z.string()).optional() })
  .strict();

const RouteSchema = z.union([
  z.object({ status: z.number().int().optional(), body: z.string().optional(), url: z.string().optional() }).strict(),
  z.object({ error: z.string() }).strict(),
]);

const ExpectSchema = z
  .object({
    status: z.enum(["completed", "failed"]).optional(),
    /** The lookback start the run recorded and every source received. */
    since: iso.optional(),
    /** Refs whose leads this run closed, dated with the run time. */
    closed: z.array(z.string()).optional(),
    /** Refs whose leads must still be open after this run. */
    open: z.array(z.string()).optional(),
    /** Groups of refs that must each be exactly one lead. */
    sameLead: z.array(z.array(z.string()).min(1)).optional(),
    leadCount: z.number().int().optional(),
    /** Refs whose leads this run surfaced as new, and no others. */
    surfaced: z.array(z.string()).optional(),
    merged: z.number().int().optional(),
  })
  .strict();

const RunSchema = z
  .object({
    at: iso,
    crash: z.boolean().optional(),
    fetch: z.record(z.string(), SourceScriptSchema).optional(),
    http: z.record(z.string(), RouteSchema).optional(),
    expect: ExpectSchema,
  })
  .strict();

const CaseSchema = z
  .object({
    name: z.string().min(1),
    description: z.string(),
    /** Pipeline YAML fields (sources, watchlist, lookback); validated by the real schema. */
    pipeline: z.record(z.string(), z.unknown()),
    runs: z.array(RunSchema).min(1),
  })
  .strict();

const FileSchema = z
  .object({ category: z.enum(["lookback", "closedRole", "crossSourceDedupe"]), cases: z.array(CaseSchema).min(1) })
  .strict();

type Category = z.infer<typeof FileSchema>["category"];
type Case = z.infer<typeof CaseSchema>;

export interface ScenarioReport {
  lookback: { passed: number; total: number };
  closedRole: { passed: number; total: number; falseClosures: number };
  crossSourceDedupe: { passed: number; total: number };
  /** One line per failed expectation, "<case>: run <n>: <what went wrong>". */
  failures: string[];
}

interface CaseOutcome {
  failures: string[];
  falseClosures: number;
}

/** Finds the lead holding the item a ref names, by (sourceId, url). */
function leadForRef(leads: Lead[], ref: { sourceId: string; url: string }): Lead | undefined {
  return leads.find((l) => l.sources.some((s) => s.sourceId === ref.sourceId && s.url === ref.url));
}

async function runCase(c: Case): Promise<CaseOutcome> {
  const loaded = loadedPipeline(c.pipeline);
  const name = loaded.pipeline.name;
  const store = memoryStore();
  const fakes = createFakes();
  const refs = new Map<string, { sourceId: string; url: string }>();
  const failures: string[] = [];
  let falseClosures = 0;

  for (const [n, run] of c.runs.entries()) {
    const fail = (msg: string): void => void failures.push(`${c.name}: run ${n + 1}: ${msg}`);
    for (const [key, script] of Object.entries(run.fetch ?? {})) {
      const sourceId = key.split("/")[0] ?? key;
      for (const item of script.items ?? []) if (!refs.has(item.ref)) refs.set(item.ref, { sourceId, url: item.url });
    }
    fakes.setRun({
      at: run.at,
      crash: run.crash,
      fetch: Object.fromEntries(
        Object.entries(run.fetch ?? {}).map(([k, s]) => [k, { ...s, items: (s.items ?? []).map(({ ref: _ref, ...item }) => item) }]),
      ),
    });
    const ctx = { now: () => new Date(run.at), http: scriptedHttp(run.http ?? {}), log: () => {} };
    let summary: RunSummary | undefined;
    try {
      summary = await runPipelineWith(loaded, { ctx, store }, fakes.modules);
    } catch {
      summary = undefined;
    }
    const record: RunRecord | undefined = store.loadRunState(name).runs.at(-1);
    const leads = store.loadLeads(name);
    const lead = (ref: string): Lead | undefined => {
      const at = refs.get(ref);
      return at ? leadForRef(leads, at) : undefined;
    };
    const e = run.expect;

    if (e.status && record?.status !== e.status) fail(`status ${record?.status ?? "none"}, expected ${e.status}`);
    if (e.since) {
      const want = new Date(e.since).toISOString();
      if (record?.since !== want) fail(`recorded since ${record?.since ?? "none"}, expected ${want}`);
      for (const [src, got] of fakes.sinceBySource) if (got !== want) fail(`${src} fetched since ${got}, expected ${want}`);
    }
    const expectedClosed = new Set<string>();
    for (const ref of e.closed ?? []) {
      const l = lead(ref);
      const at = new Date(run.at).toISOString();
      if (!l) fail(`no lead for ${ref}`);
      else {
        expectedClosed.add(l.id);
        if (l.status !== "closed" || l.closedAt !== at || !summary?.closedLeadIds.includes(l.id)) {
          fail(`${ref} is ${l.status} (closedAt ${l.closedAt ?? "none"}), expected closed at ${at}`);
        }
      }
    }
    // A closure nobody asked for is a false closure, whether or not the case named the lead as open.
    const wronglyClosed = new Set((summary?.closedLeadIds ?? []).filter((id) => !expectedClosed.has(id)));
    for (const ref of e.open ?? []) {
      const l = lead(ref);
      if (!l) fail(`no lead for ${ref}`);
      else if (l.status !== "open") {
        fail(`${ref} is ${l.status}, expected open`);
        if (l.status === "closed") wronglyClosed.add(l.id);
      }
    }
    for (const id of wronglyClosed) if (!(e.open ?? []).some((r) => lead(r)?.id === id)) fail(`${id} was closed unexpectedly`);
    falseClosures += wronglyClosed.size;
    for (const group of e.sameLead ?? []) {
      const ids = new Set(group.map((r) => lead(r)?.id));
      const holder = lead(group[0] ?? "");
      const extra = holder ? [...refs].filter(([r, at]) => !group.includes(r) && holder.sources.some((s) => s.sourceId === at.sourceId && s.url === at.url)) : [];
      if (ids.size !== 1 || ids.has(undefined)) fail(`${group.join(", ")} should be one lead, found ${ids.size}`);
      else if (extra.length > 0) fail(`${group.join(", ")} also holds ${extra.map(([r]) => r).join(", ")}`);
    }
    if (e.leadCount !== undefined && leads.length !== e.leadCount) fail(`${leads.length} leads, expected ${e.leadCount}`);
    if (e.merged !== undefined && summary?.digest.counts.merged !== e.merged) {
      fail(`merged count ${summary?.digest.counts.merged ?? "none"}, expected ${e.merged}`);
    }
    if (e.surfaced) {
      const want = new Set(e.surfaced.map((r) => lead(r)?.id ?? `missing:${r}`));
      const got = new Set(summary?.newLeadIds ?? []);
      if (want.size !== got.size || [...want].some((id) => !got.has(id))) {
        fail(`surfaced ${[...got].join(", ") || "nothing"}, expected ${[...want].join(", ") || "nothing"}`);
      }
    }
  }
  return { failures, falseClosures };
}

/** Loads every scenario file in dir; throws with the file name when one does not match the schema. */
export function loadScenarioFiles(dir: string = import.meta.dirname): { category: Category; cases: Case[] }[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => {
      const parsed = FileSchema.safeParse(JSON.parse(readFileSync(join(dir, f), "utf8")));
      if (!parsed.success) throw new Error(`${f}: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
      return parsed.data;
    });
}

export async function runScenarios(dir?: string): Promise<ScenarioReport> {
  const report: ScenarioReport = {
    lookback: { passed: 0, total: 0 },
    closedRole: { passed: 0, total: 0, falseClosures: 0 },
    crossSourceDedupe: { passed: 0, total: 0 },
    failures: [],
  };
  for (const file of loadScenarioFiles(dir)) {
    for (const c of file.cases) {
      const outcome = await runCase(c);
      const bucket = report[file.category];
      bucket.total++;
      if (outcome.failures.length === 0) bucket.passed++;
      report.failures.push(...outcome.failures);
      if (file.category === "closedRole") report.closedRole.falseClosures += outcome.falseClosures;
    }
  }
  return report;
}
