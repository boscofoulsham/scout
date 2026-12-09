// Shared test harness for the CLI: captured output, an in-memory store and small builders.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main } from "../../src/cli.ts";
import type { CliDeps } from "../../src/commands/shared.ts";
import type { CliIo } from "../../src/cli.ts";
import type {
  Digest, HttpClient, Lead, RunRecord, RunState, RunSummary, SeenEntry, Store, WatchCompany,
} from "../../src/types.ts";

export const FIXTURE_PIPELINE = new URL("../fixtures/cli/minimal.yml", import.meta.url).pathname;
export const NOW = new Date("2026-12-09T08:00:00.000Z");

export function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "scout-cli-"));
}

export interface Harness {
  io: CliIo;
  stdout: () => string;
  stderr: () => string;
  run: (argv: string[], deps?: Partial<CliDeps>) => Promise<number>;
}

export function harness(opts: { cwd?: string; env?: Record<string, string | undefined> } = {}): Harness {
  let out = "";
  let err = "";
  const io: CliIo = {
    stdout: (t) => void (out += t),
    stderr: (t) => void (err += t),
    env: opts.env ?? {},
    cwd: opts.cwd ?? tempDir(),
  };
  return {
    io,
    stdout: () => out,
    stderr: () => err,
    run: (argv, deps = {}) => main(argv, io, { now: () => NOW, ...deps }),
  };
}

export interface MemoryStore extends Store {
  leads: Lead[];
  seen: SeenEntry[];
  watchlist: WatchCompany[];
  runState: RunState;
}

export function memoryStore(root: string, initial: { leads?: Lead[]; watchlist?: WatchCompany[] } = {}): MemoryStore {
  const store: MemoryStore = {
    leads: initial.leads ?? [],
    seen: [],
    watchlist: initial.watchlist ?? [],
    runState: { pipeline: "jobs", runs: [] },
    dir: (pipeline) => join(root, pipeline),
    loadLeads: () => store.leads,
    saveLeads: (_p, leads) => void (store.leads = leads),
    loadSeen: () => store.seen,
    addSeen: (_p, entries) => void store.seen.push(...entries),
    loadRunState: () => store.runState,
    saveRunState: (_p, s) => void (store.runState = s),
    loadWatchlist: () => store.watchlist,
    saveWatchlist: (_p, c) => void (store.watchlist = c),
    writeDigest: () => join(root, "digest.md"),
  };
  return store;
}

export function lead(overrides: Partial<Lead> = {}): Lead {
  return {
    id: "ashby:kestrel-health-demo:4411",
    pipeline: "jobs",
    kind: "role",
    title: "Product Analyst",
    company: "Kestrel Health",
    companyKey: "kestrel",
    url: "https://jobs.example/kestrel/4411",
    description: "Analyse product metrics.",
    firstSeenAt: "2026-12-01T08:00:00.000Z",
    lastSeenAt: "2026-12-08T08:00:00.000Z",
    status: "open",
    sources: [],
    stage: "found",
    stageHistory: [{ stage: "found", at: "2026-12-01T08:00:00.000Z" }],
    drafts: [],
    ...overrides,
  };
}

/** A stand-in for setStage that follows its documented contract. */
export const fakeSetStage: CliDeps["setStage"] = (l, stage, at, allowed, note) => {
  if (!allowed.includes(stage)) throw new Error(`stage "${stage}" is not in this pipeline's stages`);
  return { ...l, stage, stageHistory: [...l.stageHistory, { stage, at, ...(note ? { note } : {}) }] };
};

export function emptyDigest(overrides: Partial<Digest> = {}): Digest {
  return {
    pipeline: "jobs", date: "2026-12-09", runId: "run-1", newFits: [], newStretches: [], nearMisses: [],
    warmNoRole: [], closed: [], followUps: [], pendingWatchlist: [], counts: { fit: 1, stretch: 2 }, warnings: [],
    ...overrides,
  };
}

export function runSummary(overrides: Partial<RunSummary> = {}): RunSummary {
  const run: RunRecord = {
    runId: "run-1", pipeline: "jobs", startedAt: NOW.toISOString(), status: "completed", since: "2026-12-02T08:00:00.000Z",
  };
  return {
    run, digest: emptyDigest(), digestPath: "/state/jobs/digests/2026-12-09.md",
    newLeadIds: ["a", "b", "c"], closedLeadIds: ["d"], warnings: [], ...overrides,
  };
}

export const sentinelHttp = (name: string): HttpClient & { name: string } => ({
  name,
  async request(req) {
    return { status: 200, headers: {}, body: "", url: req.url };
  },
});

export const MODEL_PIPELINE = new URL("../fixtures/cli/with-model.yml", import.meta.url).pathname;
export const INVALID_PIPELINE = new URL("../fixtures/cli/invalid.yml", import.meta.url).pathname;
