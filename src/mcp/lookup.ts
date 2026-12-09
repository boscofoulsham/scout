// Finding pipelines and leads for tool calls. Failures are values, so handlers can turn them into
// isError results without exceptions crossing the protocol boundary.

import type { LoadedPipeline } from "../config/load.ts";
import type { Lead, Store } from "../types.ts";
import { shortId } from "../util/id.ts";
import { singleLine } from "../util/text.ts";

export type Found<T> = { ok: true; value: T } | { ok: false; message: string };

export const ok = <T>(value: T): Found<T> => ({ ok: true, value });
export const fail = <T>(message: string): Found<T> => ({ ok: false, message });

export function findPipeline(pipelines: LoadedPipeline[], name: string | undefined): Found<LoadedPipeline> {
  const names = pipelines.map((p) => p.pipeline.name);
  if (name === undefined) {
    const only = pipelines[0];
    if (pipelines.length === 1 && only) return ok(only);
    return fail(pipelines.length === 0 ? "No pipelines are configured." : `Which pipeline? Pass "pipeline" as one of: ${names.join(", ")}.`);
  }
  const found = pipelines.find((p) => p.pipeline.name === name);
  return found ? ok(found) : fail(`Unknown pipeline "${name}". Known pipelines: ${names.join(", ") || "none"}.`);
}

/** The pipeline named, or every pipeline when none is named. */
export function selectPipelines(pipelines: LoadedPipeline[], name: string | undefined): Found<LoadedPipeline[]> {
  if (name === undefined) return ok(pipelines);
  const one = findPipeline(pipelines, name);
  return one.ok ? ok([one.value]) : one;
}

export interface LeadMatch {
  loaded: LoadedPipeline;
  lead: Lead;
}

/** Finds one lead by exact id, then by the 7-character handle the digest prints, then by unique id prefix. */
export function findLead(store: Store, pipelines: LoadedPipeline[], id: string): Found<LeadMatch> {
  const all: LeadMatch[] = pipelines.flatMap((loaded) => store.loadLeads(loaded.pipeline.name).map((lead) => ({ loaded, lead })));
  const exact = all.filter((m) => m.lead.id === id);
  const byHandle = exact.length > 0 ? [] : all.filter((m) => shortId(m.lead.id) === id.toLowerCase());
  const matches = exact.length > 0 ? exact : byHandle.length > 0 ? byHandle : all.filter((m) => m.lead.id.startsWith(id));
  const [first] = matches;
  if (!first) return fail(`No lead matches "${singleLine(id)}". Use scout_search to find ids.`);
  if (matches.length > 1) {
    const shown = matches.slice(0, 5).map((m) => singleLine(`${m.loaded.pipeline.name}:${m.lead.id}`));
    const more = matches.length > 5 ? ` and ${matches.length - 5} more` : "";
    return fail(`"${singleLine(id)}" is ambiguous: it matches ${shown.join(", ")}${more}. Give a longer id${pipelines.length > 1 ? " or pass pipeline" : ""}.`);
  }
  return ok(first);
}
