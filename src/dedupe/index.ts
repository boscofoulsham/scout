// STUB owned by builder "run". Normalisation, canonical ids and cross-source dedupe.
import type { Lead, LeadKind, RawItem } from "../types.ts";

/** "Acme Ltd." / "ACME Limited" / domain acme.io -> "acme". */
export function companyKey(_name: string, _domain?: string): string {
  throw new Error("not implemented yet");
}

/** Canonical id from the ATS id or the normalised URL, e.g. "ashby:acme:9f1c..." or "url:3b2e...". */
export function canonicalId(_raw: RawItem): string {
  throw new Error("not implemented yet");
}

/** RawItem -> Lead (stage "found", status "open"). */
export function normalise(_raw: RawItem, _pipeline: string, _kind: LeadKind): Lead {
  throw new Error("not implemented yet");
}

/** Merges incoming leads into existing ones: exact canonical id first, then fuzzy company + title + location. */
export function dedupe(_incoming: Lead[], _existing: Lead[]): { leads: Lead[]; newIds: string[]; mergedCount: number } {
  throw new Error("not implemented yet");
}
