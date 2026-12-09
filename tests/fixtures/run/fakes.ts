// Deterministic stand-ins for the run's collaborators, shared by the scenario evals and tests/run.
// Only src/run and src/dedupe run for real; everything else is scripted here.

import { parsePipeline, type LoadedPipeline } from "../../../src/config/load.ts";
import type { RunModules } from "../../../src/run/index.ts";
import type {
  Classification,
  Digest,
  Draft,
  Extraction,
  HttpClient,
  HttpRequest,
  Lead,
  RawItem,
  ReviewItem,
  RunState,
  SeenEntry,
  Signal,
  Store,
  WatchCompany,
} from "../../../src/types.ts";

/** In-memory Store. Values are copied in and out so a run cannot change saved state by reference. */
export function memoryStore(): Store & {
  digests: { path: string; digest: Digest; markdown: string }[];
  /** Drops every seen entry for a lead, as a person deleting its line from seen.md would. */
  forgetSeen(pipeline: string, leadId: string): void;
} {
  const leads = new Map<string, Lead[]>();
  const seen = new Map<string, SeenEntry[]>();
  const runs = new Map<string, RunState>();
  const watch = new Map<string, WatchCompany[]>();
  const digests: { path: string; digest: Digest; markdown: string }[] = [];
  const copy = <T>(v: T): T => structuredClone(v);
  return {
    digests,
    dir: (p) => `memory://${p}`,
    loadLeads: (p) => copy(leads.get(p) ?? []),
    saveLeads: (p, l) => void leads.set(p, copy(l)),
    loadSeen: (p) => copy(seen.get(p) ?? []),
    addSeen(p, entries) {
      const list = seen.get(p) ?? [];
      for (const e of entries) {
        if (!list.some((x) => x.leadId === e.leadId && x.outcome === e.outcome)) list.push(copy(e));
      }
      seen.set(p, list);
    },
    forgetSeen(p, leadId) {
      seen.set(p, (seen.get(p) ?? []).filter((e) => e.leadId !== leadId));
    },
    loadRunState: (p) => copy(runs.get(p) ?? { pipeline: p, runs: [] }),
    saveRunState: (p, s) => void runs.set(p, copy(s)),
    loadWatchlist: (p) => copy(watch.get(p) ?? []),
    saveWatchlist: (p, c) => void watch.set(p, copy(c)),
    writeDigest(p, digest, markdown) {
      const path = `memory://${p}/digests/${digest.date}.md`;
      digests.push({ path, digest: copy(digest), markdown });
      return path;
    },
  };
}

export type HttpRoute = { status?: number; body?: string; url?: string } | { error: string };

/** Exact URL routes. A route with error throws like a network failure; an unknown URL throws too, so no case passes by accident. */
export function scriptedHttp(routes: Record<string, HttpRoute>): HttpClient & { calls: HttpRequest[] } {
  const calls: HttpRequest[] = [];
  return {
    calls,
    async request(req) {
      calls.push(req);
      const r = routes[req.url];
      if (!r) throw new Error(`no scripted route for ${req.url}`);
      if ("error" in r) throw new Error(r.error);
      return { status: r.status ?? 200, headers: {}, body: r.body ?? "", url: r.url ?? req.url };
    },
  };
}

/** What one source returns in one run. Items are RawItems without the fields the fake fills in. */
export interface SourceScript {
  items?: (Omit<RawItem, "sourceId" | "sourceType" | "fetchedAt"> & { sourceType?: string })[];
  signals?: Signal[];
  warnings?: string[];
  /** The source read only part of its board (see SourceResult.partial). */
  partial?: boolean;
}

export interface RunScript {
  /** ISO time the run starts at. */
  at: string;
  /** Keyed by source id, or "<source id>/<company name>" for a watchlist company. A missing key returns nothing. */
  fetch?: Record<string, SourceScript>;
  /** Throw while building the digest, to simulate a run that crashes part way. */
  crash?: boolean;
}

function nullExtraction(): Extraction {
  const none = { value: null, evidence: null };
  return {
    payMin: none,
    payMax: none,
    payCurrency: none,
    payPeriod: none,
    equity: none,
    yearsExperience: none,
    workplace: none,
    officeDaysPerWeek: none,
    companyStage: none,
    headcount: none,
  };
}

function fakeDraft(kind: Draft["kind"], text: string, now: Date): Draft {
  return { kind, text, wordCount: text.split(/\s+/).length, checks: [], createdAt: now.toISOString() };
}

function review(l: Lead): ReviewItem {
  return {
    leadId: l.id,
    title: l.title,
    company: l.company,
    url: l.url,
    classification: l.score?.classification ?? "reject",
    score: l.score?.value ?? 0,
    summary: l.score?.summary ?? "",
  };
}

export interface Fakes {
  modules: RunModules;
  /** Sets the script for the next run. */
  setRun(script: RunScript): void;
  /** The since each source fetch received, keyed like RunScript.fetch, for the current run. */
  sinceBySource: Map<string, string>;
}

/**
 * Fake collaborators. classify decides each new lead's class (default: everything is a fit with 80).
 * Watchlist entries become active companies with their configured board; signals propose any company
 * not yet watched.
 */
export function createFakes(classify: (lead: Lead) => Classification = () => "fit"): Fakes {
  let script: RunScript = { at: "1970-01-01T00:00:00.000Z" };
  const sinceBySource = new Map<string, string>();

  const modules: RunModules = {
    async syncWatchlist(entries, cached) {
      const fromConfig: WatchCompany[] = entries.map((e) => ({
        name: e.name,
        ...(e.domain ? { domain: e.domain } : {}),
        ...(e.careers_url ? { careersUrl: e.careers_url } : {}),
        ...(e.ats ? { ats: e.ats } : {}),
        ...(e.board ? { boardId: e.board } : {}),
        origin: "config",
        status: "active",
      }));
      const names = new Set(fromConfig.map((c) => c.name));
      return { companies: [...fromConfig, ...cached.filter((c) => !names.has(c.name))], warnings: [] };
    },
    proposeFromSignals(signals, watched) {
      const names = new Set(watched.map((w) => w.name.toLowerCase()));
      const out: WatchCompany[] = [];
      for (const s of signals) {
        if (names.has(s.company.toLowerCase())) continue;
        names.add(s.company.toLowerCase());
        out.push({ name: s.company, ...(s.companyDomain ? { domain: s.companyDomain } : {}), origin: "signal", reason: s.headline, status: "pending-review" });
      }
      return out;
    },
    buildSource(cfg, deps) {
      return {
        id: cfg.id,
        type: cfg.type,
        async fetch({ since }) {
          const company = cfg.type === "watchlist" ? deps.watchlist()[0] : undefined;
          const key = company ? `${cfg.id}/${company.name}` : cfg.id;
          sinceBySource.set(key, since.toISOString());
          const s = script.fetch?.[key] ?? {};
          const sourceType = company?.ats ?? cfg.type;
          return {
            items: (s.items ?? []).map((i) => ({ sourceId: cfg.id, sourceType, fetchedAt: script.at, ...i })),
            signals: s.signals ?? [],
            warnings: s.warnings ?? [],
            ...(s.partial ? { partial: true } : {}),
          };
        },
      };
    },
    extract: () => nullExtraction(),
    scoreLead(lead) {
      const classification = classify(lead);
      const value = { fit: 80, stretch: 55, "near-miss": 35, reject: 10 }[classification];
      return { value, classification, summary: `${classification}: scripted`, rules: [], method: "rules" };
    },
    scoreWithModel: async (_lead, _criteria, rules) => ({ ...rules, method: "rules+model" }),
    draftFor: (lead, _p, kind, now) => fakeDraft(kind, `Note about ${lead.title}`, now),
    dueFollowUps: () => [],
    followUpDraft: (lead, _q, nudge, _p, now) => fakeDraft("follow-up", `Nudge ${nudge} for ${lead.title}`, now),
    buildDigest(input) {
      if (script.crash) throw new Error("simulated crash while building the digest");
      const by = (c: Classification) => input.newLeads.filter((l) => !l.signal && l.score?.classification === c).map(review);
      return {
        pipeline: input.pipeline.name,
        date: input.date,
        runId: input.runId,
        newFits: by("fit"),
        newStretches: by("stretch"),
        nearMisses: by("near-miss"),
        // Like the real digest: a warm company is listed whatever the role criteria made of it.
        warmNoRole: input.newLeads.filter((l) => l.signal).map(review),
        closed: input.closedLeads.map((l) => ({ leadId: l.id, title: l.title, company: l.company, closedAt: l.closedAt ?? "" })),
        followUps: input.followUps,
        pendingWatchlist: input.pendingWatchlist,
        counts: input.counts,
        warnings: input.warnings ?? [],
      };
    },
    renderDigestMarkdown: (d) => `# ${d.pipeline} ${d.date}\n`,
  };

  return {
    modules,
    sinceBySource,
    setRun(next) {
      script = next;
      sinceBySource.clear();
    },
  };
}

/** A LoadedPipeline from a plain object, validated by the real schema (JSON is valid YAML). */
export function loadedPipeline(config: Record<string, unknown>): LoadedPipeline {
  const pipeline = parsePipeline(JSON.stringify({ version: 1, name: "scenario", kind: "role", criteria: {}, ...config }));
  return { pipeline, file: "/scenario/pipeline.yml", dir: "/scenario" };
}
