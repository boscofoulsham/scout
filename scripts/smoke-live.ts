#!/usr/bin/env node
// Live smoke test of the ATS adapters against each vendor's own public careers board.
// Recorded fixtures prove the parsers match the documented shapes; this proves they still match
// what the vendors serve today. It reads only the vendors' own boards (no third-party company),
// makes one request per vendor, and runs weekly in CI (.github/workflows/smoke.yml).
//
// Outcome per vendor:
//   ok           HTTP 200 and the body parsed (the count can be 0: a board can be empty)
//   adapter-bug  HTTP 200 but the body did not parse: the vendor changed shape or the parser is wrong
//   no-board     HTTP 404: the vendor moved its own board; inconclusive about the adapter
//   unreachable  any other status or a network error; inconclusive
// Exit code 1 only for adapter-bug, so a vendor renaming its own careers page never fails CI.

import { liveHttp } from "../src/http/index.ts";
import { ATS_ENDPOINTS, type BoardAts } from "../src/sources/ats/endpoints.ts";
import { parseAtsResponse } from "../src/sources/ats/index.ts";

/** Each vendor's own careers or demo board on its own product, tried in order until one answers 200. */
export const VENDOR_BOARDS: Record<BoardAts, string[]> = {
  ashby: ["ashby"],
  lever: ["leverdemo", "lever"],
  greenhouse: ["greenhouse"],
  workable: ["careers", "workable"],
  teamtailor: ["career"],
  recruitee: ["recruitee", "careers", "demo"],
  personio: ["personio"],
};

export type Outcome = "ok" | "adapter-bug" | "no-board" | "unreachable";

export async function smoke(): Promise<{ ats: BoardAts; outcome: Outcome; status: number | null; postings: number; detail: string }[]> {
  const http = liveHttp({ timeoutMs: 30_000 });
  const results = [];
  for (const [ats, boards] of Object.entries(VENDOR_BOARDS) as [BoardAts, string[]][]) {
    let board = boards[0] ?? ats;
    let url = ATS_ENDPOINTS[ats].listUrl(board);
    try {
      let res = await http.request({ url });
      for (const next of boards.slice(1)) {
        if (res.status !== 404) break;
        board = next;
        url = ATS_ENDPOINTS[ats].listUrl(board);
        res = await http.request({ url });
      }
      if (res.status === 404) {
        results.push({ ats, outcome: "no-board" as const, status: 404, postings: 0, detail: url });
        continue;
      }
      if (res.status !== 200) {
        results.push({ ats, outcome: "unreachable" as const, status: res.status, postings: 0, detail: url });
        continue;
      }
      try {
        const items = parseAtsResponse(ats, res.body, { board, company: ats, sourceId: "smoke", fetchedAt: new Date().toISOString() });
        const withDates = items.filter((i) => i.postedAt).length;
        results.push({ ats, outcome: "ok" as const, status: 200, postings: items.length, detail: `board ${board}, ${withDates} with a posted date` });
      } catch (err) {
        results.push({ ats, outcome: "adapter-bug" as const, status: 200, postings: 0, detail: (err as Error).message.slice(0, 200) });
      }
    } catch (err) {
      results.push({ ats, outcome: "unreachable" as const, status: null, postings: 0, detail: (err as Error).message.slice(0, 200) });
    }
  }
  return results;
}

async function main(): Promise<number> {
  const results = await smoke();
  const annotate = process.env.GITHUB_ACTIONS === "true";
  for (const r of results) {
    const line = `${r.ats.padEnd(11)} ${r.outcome.padEnd(12)} status ${String(r.status ?? "-").padEnd(4)} postings ${String(r.postings).padStart(4)}  ${r.detail}`;
    // In CI each line also becomes an annotation, so results are readable without opening the log.
    console.log(annotate ? `::${r.outcome === "adapter-bug" ? "error" : "notice"} title=${r.ats}::${line}` : line);
  }
  return results.some((r) => r.outcome === "adapter-bug") ? 1 : 0;
}

if (process.argv[1]?.endsWith("smoke-live.ts")) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (err: unknown) => {
      console.error(err);
      process.exitCode = 2;
    },
  );
}
