// What the run writes back. A run holds leads and the watchlist in memory from its start to its
// save, which can be minutes while it fetches; a person may move a lead or approve a company over
// the CLI or MCP in that window. These merges re-read the store at save time so those changes win
// over the run's older copy instead of being overwritten.
import type { Draft, Lead, WatchCompany } from "../types.ts";
import { companyKeys } from "../watchlist/sync.ts";

const lastStageAt = (lead: Lead): number => {
  const at = Date.parse(lead.stageHistory.at(-1)?.at ?? "");
  return Number.isNaN(at) ? -Infinity : at;
};

/** The run never changes a stage, so a longer or newer stored history means a person moved the lead. */
function stageMovedSince(run: Lead, stored: Lead): boolean {
  return stored.stageHistory.length > run.stageHistory.length || lastStageAt(stored) > lastStageAt(run);
}

const draftKey = (d: Draft): string => `${d.createdAt}|${d.kind}`;

const createdMs = (d: Draft): number => {
  const t = Date.parse(d.createdAt);
  return Number.isNaN(t) ? 0 : t;
};

/** Every draft either side holds, once, oldest first. The run never edits a draft, so a stored copy wins a tie. */
export function mergeDrafts(run: Draft[], stored: Draft[]): Draft[] {
  const byKey = new Map<string, Draft>();
  for (const d of [...run, ...stored]) byKey.set(draftKey(d), d);
  return [...byKey.values()].sort((a, b) => createdMs(a) - createdMs(b));
}

/**
 * The leads to save: the run's leads, with the stage, history and drafts a person recorded since the
 * run loaded them, plus leads that reached the store during the run. A lead the run loaded and then
 * folded into another is not brought back.
 */
export function mergeLeadsForSave(run: Lead[], loadedIds: ReadonlySet<string>, current: Lead[]): Lead[] {
  const stored = new Map(current.map((l) => [l.id, l]));
  const out = run.map((lead) => {
    const now = stored.get(lead.id);
    if (!now) return lead;
    const drafts = mergeDrafts(lead.drafts, now.drafts);
    if (!stageMovedSince(lead, now)) return { ...lead, drafts };
    return { ...lead, stage: now.stage, stageHistory: now.stageHistory, drafts };
  });
  const inRun = new Set(run.map((l) => l.id));
  for (const lead of current) {
    if (!inRun.has(lead.id) && !loadedIds.has(lead.id)) out.push(lead);
  }
  return out;
}

const sameCompany = (a: WatchCompany, b: WatchCompany): boolean => {
  const keys = new Set(companyKeys(a));
  return companyKeys(b).some((k) => keys.has(k));
};

/**
 * The watchlist to save: the run's companies, with any status a person changed since the run loaded
 * the list (an approve or reject), plus companies that reached the store during the run.
 */
export function mergeWatchlistForSave(run: WatchCompany[], loaded: WatchCompany[], current: WatchCompany[]): WatchCompany[] {
  const before = new Map(loaded.map((c) => [c.name, c]));
  const changed = current.filter((c) => {
    const was = before.get(c.name);
    return was !== undefined && was.status !== c.status;
  });
  const out = run.map((c) => {
    const human = changed.find((h) => sameCompany(h, c));
    return human ? { ...c, status: human.status } : c;
  });
  for (const c of current) {
    if (!before.has(c.name) && !out.some((r) => sameCompany(r, c))) out.push(c);
  }
  return out;
}
