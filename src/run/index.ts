// STUB owned by builder "run". The pipeline run: lookback, fetch, normalise, extract, verify, dedupe, score, draft, digest.
import type { LoadedPipeline } from "../config/load.ts";
import type { ModelClient, RunContext, RunState, RunSummary, Store } from "../types.ts";

/** Lookback start: the startedAt of the last completed run, else now minus first_run_days. */
export function computeSince(_state: RunState, _now: Date, _firstRunDays: number): Date {
  throw new Error("not implemented yet");
}

export async function runPipeline(
  _loaded: LoadedPipeline,
  _deps: { ctx: RunContext; store: Store; model?: ModelClient | null },
): Promise<RunSummary> {
  throw new Error("not implemented yet");
}
