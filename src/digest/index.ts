// STUB owned by builder "draft". The one ranked daily digest.
import type { Pipeline } from "../config/schema.ts";
import type { Digest, FollowUp, Lead, WatchCompany } from "../types.ts";

export function buildDigest(_input: {
  pipeline: Pipeline;
  runId: string;
  date: string;
  newLeads: Lead[];
  closedLeads: Lead[];
  followUps: FollowUp[];
  pendingWatchlist: WatchCompany[];
  counts: Record<string, number>;
}): Digest {
  throw new Error("not implemented yet");
}

export function renderDigestMarkdown(_digest: Digest): string {
  throw new Error("not implemented yet");
}
