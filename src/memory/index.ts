// State as commonplace-format markdown plus leads.json. One folder per pipeline:
//   leads.json, runs.json, watchlist.json, seen.json   machine state (sorted, stable key order)
//   seen.md, near-misses.md, pipeline.md, runs.md, watchlist.md   readable facts for people and agents
//   digests/YYYY-MM-DD.md
// seen.md is the authority for the seen list: a line a human adds or deletes there counts. seen.json
// only carries the extra detail markdown cannot (aliases, full timestamps).
import { join, resolve } from "node:path";
import type { Digest, Lead, RunState, SeenEntry, Store, WatchCompany } from "../types.ts";
import { assertPipelineName, readJsonIfExists, readTextIfExists, stableJson, writeFileAtomic, writeFileAtomicIfAbsent } from "./io.ts";
import {
  SEEN_DESCRIPTION,
  isoDay,
  isOutcome,
  nearMissesMarkdown,
  parseSeenMarkdown,
  pipelineMarkdown,
  renderDoc,
  runsMarkdown,
  safeId,
  seenLine,
  watchlistMarkdown,
} from "./markdown.ts";

export { fuzzyKeyForLead } from "./markdown.ts";

export interface FileStoreOptions {
  /** Folder for dated digests inside each pipeline folder (the pipeline's digest.dir). */
  digestDir?: string;
}

const DIGEST_DIR_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** File-backed store rooted at rootDir; one sub-folder per pipeline. */
export function fileStore(rootDir: string, now: () => Date = () => new Date(), options: FileStoreOptions = {}): Store {
  const root = resolve(rootDir);
  const digestDir = options.digestDir ?? "digests";
  if (!DIGEST_DIR_NAME.test(digestDir) || digestDir.includes("..")) {
    throw new Error(`Invalid digest folder "${digestDir.slice(0, 40)}": use a single plain folder name.`);
  }

  const dir = (pipeline: string): string => {
    assertPipelineName(pipeline);
    return join(root, pipeline);
  };
  const file = (pipeline: string, name: string): string => join(dir(pipeline), name);
  const today = (): string => now().toISOString().slice(0, 10);

  function readArray(pipeline: string, name: string): unknown[] {
    const path = file(pipeline, name);
    const data = readJsonIfExists(path);
    if (data === null) return [];
    if (!Array.isArray(data)) throw new Error(`State file ${path} should hold a JSON array. Fix or remove it; scout will not overwrite it.`);
    return data;
  }

  function loadLeads(pipeline: string): Lead[] {
    const path = file(pipeline, "leads.json");
    const items = readArray(pipeline, "leads.json");
    for (const item of items) {
      if (item === null || typeof item !== "object" || typeof (item as { id?: unknown }).id !== "string") {
        throw new Error(`State file ${path} has an entry that is not a lead (no string id). Fix or remove it; scout will not overwrite it.`);
      }
    }
    return items as Lead[];
  }

  function loadSeenCache(pipeline: string): SeenEntry[] {
    const path = file(pipeline, "seen.json");
    const items = readArray(pipeline, "seen.json");
    for (const item of items) {
      const e = item as Partial<SeenEntry> | null;
      if (!e || typeof e.leadId !== "string" || !isOutcome(e.outcome) || !Array.isArray(e.aliases) || typeof e.at !== "string") {
        throw new Error(`State file ${path} has an entry that is not a seen entry. Fix or remove it; scout will not overwrite it.`);
      }
    }
    return items as SeenEntry[];
  }

  const keyOf = (e: Pick<SeenEntry, "leadId" | "outcome">): string => `${safeId(e.leadId)}|${e.outcome}`;

  function loadSeen(pipeline: string): SeenEntry[] {
    const cache = loadSeenCache(pipeline);
    const text = readTextIfExists(file(pipeline, "seen.md"));
    // Without a markdown file (first run, or a state folder from before it existed) the cache stands in.
    if (text === null) return cache;
    const cached = new Map(cache.map((e) => [keyOf(e), e]));
    const merged = new Map<string, SeenEntry>();
    for (const line of parseSeenMarkdown(text, today())) {
      const key = keyOf(line);
      if (merged.has(key)) continue;
      const known = cached.get(key);
      if (!known) {
        merged.set(key, line);
        continue;
      }
      const entry: SeenEntry = { ...line, aliases: [...new Set([...known.aliases, ...line.aliases])], at: known.at };
      const reason = known.reason ?? line.reason;
      if (reason !== undefined) entry.reason = reason;
      merged.set(key, entry);
    }
    return [...merged.values()];
  }

  function addSeen(pipeline: string, entries: SeenEntry[]): void {
    if (entries.length === 0) return;
    const existing = loadSeen(pipeline);
    const taken = new Set<string>();
    const have = (e: SeenEntry): boolean => existing.some((x) => x.outcome === e.outcome && sameThing(x, e)) || taken.has(keyOf(e));
    const added: SeenEntry[] = [];
    for (const e of entries) {
      if (have(e)) continue;
      taken.add(keyOf(e));
      added.push(e);
    }
    if (added.length === 0) return;

    const labels = new Map(loadLeads(pipeline).map((l) => [l.id, l]));
    const lines = added.map((e) => seenLine(e, labelFor(e, labels.get(e.leadId)), isoDay(e.at, today())));
    const mdPath = file(pipeline, "seen.md");
    const current = readTextIfExists(mdPath) ?? renderDoc(pipeline, "seen", SEEN_DESCRIPTION, []);
    writeFileAtomic(mdPath, `${current.endsWith("\n") ? current : `${current}\n`}${lines.join("\n")}\n`);
    // The cache keeps full detail for every entry markdown knows about, including hand-written ones.
    const detail = new Map(existing.map((e) => [keyOf(e), e]));
    for (const e of added) detail.set(keyOf(e), e);
    writeFileAtomic(file(pipeline, "seen.json"), stableJson([...detail.values()]));
  }

  function writeDigest(pipeline: string, digest: Digest, markdown: string): string {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(digest.date)) throw new Error(`Digest date "${String(digest.date).slice(0, 20)}" is not YYYY-MM-DD.`);
    const folder = join(dir(pipeline), digestDir);
    const text = markdown.endsWith("\n") ? markdown : `${markdown}\n`;
    for (let n = 1; n < 1000; n += 1) {
      const path = join(folder, n === 1 ? `${digest.date}.md` : `${digest.date}-${n}.md`);
      if (writeFileAtomicIfAbsent(path, text)) return path;
    }
    throw new Error(`Too many digests for ${digest.date} in ${folder}.`);
  }

  return {
    dir,
    loadLeads,
    saveLeads(pipeline, leads) {
      const sorted = [...leads].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      writeFileAtomic(file(pipeline, "leads.json"), stableJson(sorted));
      writeFileAtomic(file(pipeline, "pipeline.md"), pipelineMarkdown(pipeline, sorted, today()));
      writeFileAtomic(file(pipeline, "near-misses.md"), nearMissesMarkdown(pipeline, sorted, today()));
    },
    loadSeen,
    addSeen,
    loadRunState(pipeline) {
      const path = file(pipeline, "runs.json");
      const data = readJsonIfExists(path);
      if (data === null) return { pipeline, runs: [] };
      const state = data as Partial<RunState>;
      if (typeof data !== "object" || Array.isArray(data) || !Array.isArray(state.runs)) {
        throw new Error(`State file ${path} should hold a run state object with a "runs" array. Fix or remove it; scout will not overwrite it.`);
      }
      return data as RunState;
    },
    saveRunState(pipeline, state) {
      writeFileAtomic(file(pipeline, "runs.json"), stableJson(state));
      writeFileAtomic(file(pipeline, "runs.md"), runsMarkdown(pipeline, state.runs, today()));
    },
    loadWatchlist(pipeline) {
      const path = file(pipeline, "watchlist.json");
      const items = readArray(pipeline, "watchlist.json");
      for (const item of items) {
        if (item === null || typeof item !== "object" || typeof (item as { name?: unknown }).name !== "string") {
          throw new Error(`State file ${path} has an entry that is not a company (no string name). Fix or remove it; scout will not overwrite it.`);
        }
      }
      return items as WatchCompany[];
    },
    saveWatchlist(pipeline, companies) {
      const sorted = [...companies].sort((a, b) => a.name.localeCompare(b.name, "en"));
      writeFileAtomic(file(pipeline, "watchlist.json"), stableJson(sorted));
      writeFileAtomic(file(pipeline, "watchlist.md"), watchlistMarkdown(pipeline, sorted, today()));
    },
    writeDigest,
  };
}

/** Two entries are the same thing when either one's id or aliases mention the other's. */
function sameThing(a: SeenEntry, b: SeenEntry): boolean {
  const keysA = [a.leadId, ...a.aliases];
  const keysB = new Set([b.leadId, ...b.aliases]);
  return keysA.some((k) => keysB.has(k));
}

/** Title and company for a seen line: from the lead when saved, else recovered from the fuzzy alias. */
function labelFor(entry: SeenEntry, lead: Lead | undefined): { title: string; company: string } | undefined {
  if (lead) return { title: lead.title, company: lead.company };
  if (entry.title && entry.company) return { title: entry.title, company: entry.company };
  for (const key of [entry.leadId, ...entry.aliases]) {
    const m = /^fuzzy:(.+)\|(.+)$/.exec(key);
    if (m?.[1] && m[2]) return { title: m[2], company: m[1] };
  }
  return undefined;
}
