// STUB owned by builder "feeds". Turns funding-news headlines into Signals.
import type { RunContext, SourceResult } from "../../types.ts";

export interface FundingHeadline {
  company: string;
  round?: string;
  amount?: number;
  currency?: string;
  leadInvestor?: string;
}

/** Pure: "Acme raises £4m seed led by Example Ventures" -> { company: "Acme", round: "seed", amount: 4000000, currency: "GBP", leadInvestor: "Example Ventures" }. Null when it is not a funding headline. */
export function parseFundingHeadline(_title: string, _summary?: string): FundingHeadline | null {
  throw new Error("not implemented yet");
}

/** Fetches a news feed and returns funding Signals (no RawItems) published at or after since. */
export async function fetchFundingSignals(
  _url: string,
  _opts: { ctx: RunContext; sourceId: string; since: Date; keywords: string[] },
): Promise<SourceResult> {
  throw new Error("not implemented yet");
}
