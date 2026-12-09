// The pipeline run: lookback, watchlist, fetch, normalise, dedupe, seen list, verify, extract,
// score, draft, digest, save. Follows docs/DESIGN.md "Run, step by step".
import type { LoadedPipeline } from "../config/load.ts";
import type { Pipeline, SourceConfig } from "../config/schema.ts";
import {
  atsBoardKeyOfId,
  boardKey,
  companyKey,
  dedupe,
  leadAliases,
  normalise,
  SIGNAL_SOURCE_TYPE,
} from "../dedupe/index.ts";
import { buildDigest, renderDigestMarkdown } from "../digest/index.ts";
import { draftFor, followUpDraft } from "../draft/index.ts";
import { extract } from "../extract/index.ts";
import { fuzzyKeyForLead } from "../memory/index.ts";
import { dueFollowUps } from "../pipeline/index.ts";
import { scoreLead, scoreWithModel } from "../score/index.ts";
import { buildSource } from "../sources/index.ts";
import type {
  FollowUp,
  Lead,
  ModelClient,
  RawItem,
  RunContext,
  RunRecord,
  RunState,
  RunSummary,
  Score,
  SeenEntry,
  Signal,
  Source,
  SourceResult,
  Store,
  WatchCompany,
} from "../types.ts";
import { proposeFromSignals, syncWatchlist } from "../watchlist/index.ts";
import { mergeLeadsForSave, mergeWatchlistForSave } from "./save.ts";
import { verifyLeads } from "./verify.ts";

export { mergeDrafts, mergeLeadsForSave, mergeWatchlistForSave } from "./save.ts";
export { CLOSED_PHRASES, DEFAULT_MAX_HTTP_CHECKS, verifyLeads } from "./verify.ts";

const DAY_MS = 86_400_000;

/** Lookback start: the startedAt of the last completed run, else now minus first_run_days. */
export function computeSince(state: RunState, now: Date, firstRunDays: number): Date {
  const starts = [state.lastCompletedRunStartedAt, ...state.runs.filter((r) => r.status === "completed").map((r) => r.startedAt)]
    .map((s) => (s ? Date.parse(s) : NaN))
    // A start in the future (clock skew, hand-edited state) would skip items, so it is ignored.
    .filter((t) => Number.isFinite(t) && t <= now.getTime());
  if (starts.length > 0) return new Date(Math.max(...starts));
  return new Date(now.getTime() - firstRunDays * DAY_MS);
}

/** The collaborators runPipeline calls, injectable so the run can be tested with fakes. */
export interface RunModules {
  syncWatchlist: typeof syncWatchlist;
  proposeFromSignals: typeof proposeFromSignals;
  buildSource: typeof buildSource;
  extract: typeof extract;
  scoreLead: typeof scoreLead;
  scoreWithModel: typeof scoreWithModel;
  draftFor: typeof draftFor;
  dueFollowUps: typeof dueFollowUps;
  followUpDraft: typeof followUpDraft;
  buildDigest: typeof buildDigest;
  renderDigestMarkdown: typeof renderDigestMarkdown;
}

export const defaultModules: RunModules = {
  syncWatchlist,
  proposeFromSignals,
  buildSource,
  extract,
  scoreLead,
  scoreWithModel,
  draftFor,
  dueFollowUps,
  followUpDraft,
  buildDigest,
  renderDigestMarkdown,
};

export interface RunDeps {
  ctx: RunContext;
  store: Store;
  model?: ModelClient | null;
  /** Cap on posting-URL checks per run (default 50). */
  maxHttpChecks?: number;
}

export async function runPipeline(loaded: LoadedPipeline, deps: RunDeps): Promise<RunSummary> {
  return runPipelineWith(loaded, deps, defaultModules);
}

function newRunId(state: RunState, startedAt: string): string {
  const base = `run-${startedAt.replace(/[-:.]/g, "")}`;
  const taken = new Set(state.runs.map((r) => r.runId));
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

function withRecord(state: RunState, record: RunRecord): RunState {
  const runs = state.runs.filter((r) => r.runId !== record.runId);
  return { ...state, runs: [...runs, record] };
}

/**
 * Runs one pipeline. The run is recorded as "running" before anything else and set to
 * "completed" only after every step and save has succeeded; on any error it is recorded as
 * "failed" and the error is rethrown, so the next run's lookback still starts at the last good run.
 */
export async function runPipelineWith(loaded: LoadedPipeline, deps: RunDeps, modules: RunModules): Promise<RunSummary> {
  const { ctx, store } = deps;
  const name = loaded.pipeline.name;
  const startedAt = ctx.now().toISOString();
  const state: RunState = { ...store.loadRunState(name), pipeline: name };
  const since = computeSince(state, new Date(startedAt), loaded.pipeline.lookback.first_run_days);
  const running: RunRecord = {
    runId: newRunId(state, startedAt),
    pipeline: name,
    startedAt,
    status: "running",
    since: since.toISOString(),
  };
  store.saveRunState(name, withRecord(state, running));
  ctx.log(`${name}: run ${running.runId} fetching since ${running.since}`);

  try {
    const out = await runSteps(loaded, deps, modules, running, since);
    const completed: RunRecord = { ...running, status: "completed", finishedAt: ctx.now().toISOString(), counts: out.digest.counts };
    store.saveRunState(name, { ...withRecord(state, completed), lastCompletedRunStartedAt: startedAt });
    return { ...out, run: completed };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const failed: RunRecord = { ...running, status: "failed", finishedAt: ctx.now().toISOString(), error: message };
    try {
      store.saveRunState(name, withRecord(state, failed));
    } catch (saveErr) {
      ctx.log(`${name}: could not record the failed run: ${(saveErr as Error).message}`);
    }
    throw err;
  }
}

interface Fetched {
  items: RawItem[];
  signals: Signal[];
  warnings: string[];
  /** Boards read in full, without warnings, that listed at least one posting: they can close leads. */
  fetchedBoards: Set<string>;
  /** Boards that failed, warned or were read only in part: their missing postings prove nothing. */
  failedBoards: Set<string>;
}

/**
 * Whether one board's result is complete enough to close leads that are missing from it. A partial
 * board (cut at a size cap, a page failed) or any warning rules it out; so does an empty list, since
 * an outage can look like a board with no roles.
 */
export function boardAuthority(r: SourceResult): "authoritative" | "failed" | "empty" {
  if (r.partial || r.warnings.length > 0) return "failed";
  return r.items.length > 0 ? "authoritative" : "empty";
}

async function fetchSource(source: Source, since: Date, ctx: RunContext): Promise<SourceResult> {
  try {
    return await source.fetch({ since, ctx });
  } catch (err) {
    // Sources should never throw; if one does, it counts as a failed fetch, not a failed run.
    return { items: [], signals: [], warnings: [`${source.id}: ${(err as Error).message}`] };
  }
}

/**
 * Fetches every source. Watchlist companies are fetched one at a time so each board's success
 * or failure is known: only a board that answered cleanly can close a lead by omission. An empty
 * board is not trusted for that (an outage can look like an empty list); its leads get a URL check.
 */
async function fetchAll(
  loaded: LoadedPipeline,
  companies: WatchCompany[],
  since: Date,
  ctx: RunContext,
  m: RunModules,
): Promise<Fetched> {
  const out: Fetched = { items: [], signals: [], warnings: [], fetchedBoards: new Set(), failedBoards: new Set() };
  const take = (r: SourceResult, board: string | undefined): void => {
    out.items.push(...r.items);
    out.signals.push(...r.signals);
    out.warnings.push(...r.warnings);
    if (!board) return;
    const authority = boardAuthority(r);
    if (authority === "failed") out.failedBoards.add(board);
    else if (authority === "authoritative") out.fetchedBoards.add(board);
  };
  const sourceDeps = (watch: WatchCompany[]) => ({ pipelineDir: loaded.dir, watchlist: () => watch });

  for (const cfg of loaded.pipeline.sources) {
    if (cfg.type === "watchlist") {
      for (const c of companies) {
        if (c.status !== "active" || !c.ats) continue;
        const board = c.ats !== "careers-page" && c.boardId ? boardKey(c.ats, c.boardId) : undefined;
        take(await fetchSource(m.buildSource(cfg, sourceDeps([c])), since, ctx), board);
        c.lastPolledAt = ctx.now().toISOString();
      }
      continue;
    }
    take(await fetchSource(m.buildSource(cfg, sourceDeps(companies)), since, ctx), configBoard(cfg));
  }
  return out;
}

function configBoard(cfg: SourceConfig): string | undefined {
  return "board" in cfg ? boardKey(cfg.type, cfg.board) : undefined;
}

/** The text extraction reads for a lead: the title (it often carries seniority or location), then the description. */
export function extractionText(lead: Pick<Lead, "title" | "description">): string {
  return `${lead.title}\n${lead.description}`;
}

/** "Warm, no role yet": one company lead per newly proposed signal company with no open role. */
function warmLeads(proposals: WatchCompany[], signals: Signal[], leads: Lead[], pipeline: Pipeline, nowIso: string): Lead[] {
  const withOpenRole = new Set(leads.filter((l) => l.status === "open" && !l.signal).map((l) => l.companyKey));
  const kind = pipeline.kind === "role" ? "company" : pipeline.kind;
  const out = new Map<string, Lead>();
  for (const p of proposals) {
    const key = companyKey(p.name, p.domain);
    if (!key || withOpenRole.has(key) || out.has(key)) continue;
    const signal = signals.find((s) => companyKey(s.company, s.companyDomain) === key);
    if (!signal) continue;
    // The lead is the company; the headline already names it, so it is the description, not the title.
    const raw: RawItem = {
      sourceId: signal.sourceId,
      sourceType: SIGNAL_SOURCE_TYPE,
      url: signal.url,
      title: signal.company,
      company: signal.company,
      ...(signal.companyDomain ? { companyDomain: signal.companyDomain } : {}),
      description: signal.headline,
      postedAt: signal.at,
      fetchedAt: nowIso,
    };
    out.set(key, { ...normalise(raw, pipeline.name, kind), signal });
  }
  return [...out.values()];
}

function seenOutcome(lead: Lead): Pick<SeenEntry, "outcome" | "reason"> {
  // A warm company is shown in the digest whatever the role criteria made of it.
  if (lead.signal) return { outcome: "surfaced" };
  const score = lead.score;
  switch (score?.classification) {
    case "fit":
    case "stretch":
      return { outcome: "surfaced" };
    case "near-miss":
      return { outcome: "near-miss", reason: score.summary };
    default:
      return { outcome: "logged", ...(score ? { reason: score.summary } : {}) };
  }
}

async function scoreOne(lead: Lead, pipeline: Pipeline, model: ModelClient | null | undefined, m: RunModules, warnings: string[]): Promise<Score> {
  const rules = m.scoreLead(lead, pipeline.criteria);
  if (!pipeline.criteria.model?.enabled || !model) return rules;
  try {
    return await m.scoreWithModel(lead, pipeline.criteria, rules, model);
  } catch (err) {
    warnings.push(`model scoring failed for ${lead.id} (${(err as Error).message}); kept the rules score`);
    return rules;
  }
}

function wantsDraft(lead: Lead, pipeline: Pipeline): boolean {
  if (!pipeline.drafts.enabled) return false;
  const wanted = pipeline.drafts.for as readonly string[];
  // Role criteria say nothing about a company with no role yet, so its class does not gate the draft.
  if (lead.signal) return wanted.includes("warm");
  const cls = lead.score?.classification;
  return (cls === "fit" || cls === "stretch") && wanted.includes(cls);
}

/** Any stage beyond "found" in the history was a human move, even if the lead was later put back. */
function humanDecided(lead: Lead): boolean {
  return lead.stage !== "found" || lead.stageHistory.some((e) => e.stage !== "found");
}

/** Stages at which nobody wants the posting checked: the human is done with it. */
const SETTLED_STAGES: ReadonlySet<Lead["stage"]> = new Set(["rejected", "withdrawn"]);

/**
 * The run's counts. Every fetched item lands in exactly one of new, merged, known, duplicatesSkipped
 * (on the seen list) and skipped (no URL or title), so they add up to fetched. Warm company leads come
 * from signals, not items, and are counted only as warmNoRole; resurfaced leads are counted apart too.
 * The class counts cover the role leads surfaced this run. known relies on dedupe's contract: an item
 * that matches no lead always becomes a new one, so the items left over matched without a new source.
 */
function runCounts(r: {
  fetched: number;
  /** Items with a URL and a title, the ones dedupe saw. */
  usable: number;
  /** Leads the items created (dedupe's newIds for items). */
  roleNew: number;
  /** Items that added a new source to a lead already known. */
  merged: number;
  /** New leads from items or signals that are not on the seen list. */
  freshNew: Lead[];
  /** Everything surfaced: freshNew plus resurfaced leads. */
  fresh: Lead[];
  resurfaced: number;
  closed: number;
  warnings: number;
}): Record<string, number> {
  const newFromItems = r.freshNew.filter((l) => !l.signal).length;
  const classes = r.fresh.filter((l) => !l.signal).map((l) => l.score?.classification);
  return {
    fetched: r.fetched,
    new: newFromItems,
    merged: r.merged,
    known: r.usable - r.roleNew - r.merged,
    duplicatesSkipped: r.roleNew - newFromItems,
    skipped: r.fetched - r.usable,
    resurfaced: r.resurfaced,
    closed: r.closed,
    fit: classes.filter((c) => c === "fit").length,
    stretch: classes.filter((c) => c === "stretch").length,
    nearMiss: classes.filter((c) => c === "near-miss").length,
    reject: classes.filter((c) => c === "reject").length,
    warmNoRole: r.fresh.filter((l) => l.signal).length,
    warnings: r.warnings,
  };
}

async function runSteps(
  loaded: LoadedPipeline,
  deps: RunDeps,
  m: RunModules,
  run: RunRecord,
  since: Date,
): Promise<Omit<RunSummary, "run">> {
  const { ctx, store, model } = deps;
  const { pipeline } = loaded;
  const name = pipeline.name;
  const now = new Date(run.startedAt);
  const nowIso = run.startedAt;

  // 2. Watchlist sync.
  const loadedWatchlist = store.loadWatchlist(name);
  const synced = await m.syncWatchlist(pipeline.watchlist, structuredClone(loadedWatchlist), ctx);
  let companies = synced.companies;
  const warnings = [...synced.warnings];

  // 3. Fetch.
  const fetched = await fetchAll(loaded, companies, since, ctx, m);
  warnings.push(...fetched.warnings);

  // 4. Normalise.
  const incoming: Lead[] = [];
  for (const raw of fetched.items) {
    if (!raw.url?.trim() || !raw.title?.trim()) {
      warnings.push(`${raw.sourceId}: skipped an item with no ${raw.url?.trim() ? "title" : "URL"}`);
      continue;
    }
    incoming.push(normalise(raw, name, pipeline.kind));
  }
  const presentKeys = new Set(incoming.flatMap(leadAliases));

  // 5. Dedupe, then signals: proposals for the watchlist and warm company leads.
  const stored = store.loadLeads(name);
  const knownIds = new Set(stored.map((l) => l.id));
  const roles = dedupe(incoming, stored);
  let leads = roles.leads;
  const newIds = [...roles.newIds];
  if (fetched.signals.length > 0 && (pipeline.signals.auto_add || pipeline.signals.warm_leads)) {
    const proposals = m.proposeFromSignals(fetched.signals, companies, pipeline.signals.match, now);
    if (pipeline.signals.auto_add) companies = [...companies, ...proposals];
    if (pipeline.signals.warm_leads) {
      const warm = dedupe(warmLeads(proposals, fetched.signals, leads, pipeline, nowIso), leads);
      leads = warm.leads;
      newIds.push(...warm.newIds);
    }
  }
  const byId = new Map(leads.map((l) => [l.id, l]));

  // A closed posting that its board lists again has been reopened.
  for (const lead of leads) {
    if (lead.status !== "closed") continue;
    if (!leadAliases(lead).some((a) => atsBoardKeyOfId(a) && presentKeys.has(a))) continue;
    lead.status = "open";
    delete lead.closedAt;
    ctx.log(`${lead.id}: listed again, reopened`);
  }

  // 6. Seen list, as loadSeen reads it from seen.md (the authority: a line deleted or added there counts).
  const seen = store.loadSeen(name);
  const seenKeys = new Set(seen.flatMap((e) => [e.leadId, ...e.aliases]));
  // A line written by hand without an id has the fuzzy key of its title and company as its leadId, so
  // the lead's fuzzy key is looked up among leadIds only. Lines with an id carry the same key as an
  // alias; matching on that would hide a different posting with the same title at the same company.
  const seenIds = new Set(seen.map((e) => e.leadId));
  const onSeenList = (l: Lead): boolean => leadAliases(l).some((a) => seenKeys.has(a)) || seenIds.has(fuzzyKeyForLead(l));
  const newLeads = newIds.map((id) => byId.get(id)).filter((l): l is Lead => l !== undefined);
  const freshNew = newLeads.filter((l) => !onSeenList(l));

  // 7. Re-verify open leads, except those the human has rejected or withdrawn from.
  const results = await verifyLeads(
    leads.filter((l) => l.status === "open" && !SETTLED_STAGES.has(l.stage)),
    { fetchedBoards: fetched.fetchedBoards, failedBoards: fetched.failedBoards, seenExternalKeys: presentKeys, ctx, maxHttpChecks: deps.maxHttpChecks },
  );
  const closed: Lead[] = [];
  for (const r of results) {
    const lead = byId.get(r.leadId);
    if (!lead) continue;
    lead.lastVerifiedAt = r.checkedAt;
    if (r.status === "closed" && lead.status !== "closed") {
      lead.status = "closed";
      lead.closedAt = r.checkedAt;
      closed.push(lead);
      ctx.log(`${lead.id}: closed (${r.detail})`);
    }
  }

  // A known lead nobody has decided on, still open, whose seen line was deleted by hand surfaces again.
  // Checked after verification so a posting that just closed is not surfaced.
  const resurfaced = leads.filter((l) => knownIds.has(l.id) && l.status === "open" && !humanDecided(l) && !onSeenList(l));
  for (const lead of resurfaced) ctx.log(`${lead.id}: not on the seen list, surfaced again`);
  const fresh = [...freshNew, ...resurfaced];

  // 8 and 9. Extract and score new leads, and resurfaced ones that never got a score; others keep theirs.
  if (pipeline.criteria.model?.enabled && !model) ctx.log(`${name}: model scoring is enabled but no model is configured; skipped`);
  for (const lead of [...newLeads, ...resurfaced.filter((l) => !l.score)]) {
    lead.extraction = m.extract(extractionText(lead), { title: lead.title, location: lead.location });
    lead.score = await scoreOne(lead, pipeline, model, m, warnings);
  }

  // 10. Drafts for fresh leads (a resurfaced lead keeps the draft it already has), and follow-up
  // nudges for leads gone quiet.
  for (const lead of fresh) {
    if (!wantsDraft(lead, pipeline) || lead.drafts.some((d) => d.kind !== "follow-up")) continue;
    const kind = lead.signal || pipeline.kind !== "role" ? "outreach" : "application-note";
    lead.drafts.push(m.draftFor(lead, pipeline, kind, now));
  }
  const followUps: FollowUp[] = [];
  for (const due of m.dueFollowUps(leads, pipeline.follow_up, now)) {
    const lead = byId.get(due.lead.id);
    if (!lead) continue;
    const draft = m.followUpDraft(lead, due.quietDays, due.nudge, pipeline, now);
    lead.drafts.push(draft);
    followUps.push({ leadId: lead.id, title: lead.title, company: lead.company, stage: lead.stage, quietDays: due.quietDays, draft: draft.text });
  }

  // 11. Digest.
  const counts = runCounts({
    fetched: fetched.items.length,
    usable: incoming.length,
    roleNew: roles.newIds.length,
    merged: roles.mergedCount,
    freshNew,
    fresh,
    resurfaced: resurfaced.length,
    closed: closed.length,
    warnings: warnings.length,
  });
  // Warnings are returned in the summary and carried by the digest; the caller prints them, once.
  const digest = m.buildDigest({
    pipeline,
    runId: run.runId,
    date: nowIso.slice(0, 10),
    newLeads: fresh,
    closedLeads: closed,
    followUps,
    pendingWatchlist: companies.filter((c) => c.status === "pending-review"),
    counts,
    warnings,
  });
  const digestPath = store.writeDigest(name, digest, m.renderDigestMarkdown(digest));

  // 12. Save. The seen list goes first: if a later save fails, nothing is surfaced twice. addSeen
  // re-reads seen.md before it appends, and leads and the watchlist are re-read and merged, so a stage
  // change or approval made while the run was fetching is kept, not overwritten.
  store.addSeen(
    name,
    fresh.map((l) => ({
      leadId: l.id,
      aliases: leadAliases(l).filter((a) => a !== l.id),
      ...seenOutcome(l),
      at: nowIso,
      title: l.title,
      company: l.company,
    })),
  );
  store.saveWatchlist(name, mergeWatchlistForSave(companies, loadedWatchlist, store.loadWatchlist(name)));
  const toSave = mergeLeadsForSave(leads, knownIds, store.loadLeads(name));
  store.saveLeads(name, toSave.sort((a, b) => a.id.localeCompare(b.id)));

  return { digest, digestPath, newLeadIds: fresh.map((l) => l.id), closedLeadIds: closed.map((l) => l.id), warnings };
}
